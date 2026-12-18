#pragma once

#include <JuceHeader.h>

#include <array>
#include <atomic>
#include <cmath>
#include <complex>
#include <vector>

/**
    What the rack's live background reacts to (issue #92): the level and a
    32-band spectrum of what leaves the rig, measured at the very end of the
    chain (`OutputLevelProcessor`), after master gain and the mute ramp — so a
    muted rig shows a still background, as it should.

    Two halves with nothing shared but a ring of atomics:

    - **Audio thread** (`push`): while armed, sums the first two channels to
      mono into the ring. Disarmed it returns before touching a sample, so the
      cost to a rig nobody is watching is one relaxed load per block. No locks,
      no allocation.
    - **Message thread** (`analyse`): copies the newest `fftSize` samples,
      windows them, runs one FFT and folds the bins into log-spaced bands. At
      the engine's push rate that is a 2048-point FFT 30 times a second, which
      is nothing.

    The copy can overlap a block being written, so a window may straddle two
    blocks. For a picture drawn behind the rack that is irrelevant, and it is
    what keeps the audio side free of any handshake.

    The FFT is a plain radix-2 here rather than juce::dsp::FFT, which would pull
    the whole juce_dsp module into both builds for one transform.
*/
class SpectrumTap
{
public:
    static constexpr int numBands = 32;
    static constexpr int fftOrder = 11;
    static constexpr int fftSize = 1 << fftOrder;
    /** The bands run log-spaced across a guitar rig's useful range: below the
        low E's fundamental to the top of a cab's response. */
    static constexpr float lowestHz = 50.0f;
    static constexpr float highestHz = 12000.0f;
    /** A band's magnitude, relative to a full-scale sine, mapped onto 0..1
        between these. */
    static constexpr float floorDb = -78.0f;
    static constexpr float ceilingDb = -12.0f;
    /** The overall level (RMS of the window) mapped the same way. */
    static constexpr float levelFloorDb = -60.0f;

    SpectrumTap()
    {
        for (auto& sample : ring)
            sample.store (0.0f, std::memory_order_relaxed);
    }

    /** Message thread. The page arms this while a live background is showing. */
    void setArmed (bool shouldArm) noexcept
    {
        // Arming starts from silence, not from whatever was playing when it
        // was last disarmed.
        if (shouldArm && ! armed.load (std::memory_order_relaxed))
            for (auto& sample : ring)
                sample.store (0.0f, std::memory_order_relaxed);
        armed.store (shouldArm, std::memory_order_relaxed);
    }
    bool isArmed() const noexcept { return armed.load (std::memory_order_relaxed); }

    /** Any thread; called from prepareToPlay. */
    void prepare (double rate) noexcept { sampleRate.store (rate > 0.0 ? rate : 48000.0); }

    /** Audio thread. */
    void push (const juce::AudioBuffer<float>& buffer, int numSamples) noexcept
    {
        if (! armed.load (std::memory_order_relaxed))
            return;
        const int channels = juce::jmin (2, buffer.getNumChannels());
        if (channels == 0)
            return;
        const float* left = buffer.getReadPointer (0);
        const float* right = buffer.getReadPointer (channels - 1);
        int w = writePos.load (std::memory_order_relaxed);
        for (int i = 0; i < numSamples; ++i)
        {
            ring[(size_t) w].store (0.5f * (left[i] + right[i]), std::memory_order_relaxed);
            w = (w + 1) & (ringSize - 1);
        }
        writePos.store (w, std::memory_order_release);
        blocksPushed.fetch_add (1, std::memory_order_release);
    }

    struct Bands
    {
        std::array<float, numBands> levels {};
        float level = 0.0f;
    };

    /** Message thread. Nothing pushed since the last call reads as silence:
        when the host stops calling the audio callback (transport stopped,
        device closed, graph suspended) the ring still holds the last sound,
        and re-analysing it would keep the background moving. */
    Bands analyse()
    {
        const auto pushed = blocksPushed.load (std::memory_order_acquire);
        if (pushed == lastAnalysedBlocks)
            return {};
        lastAnalysedBlocks = pushed;

        work.resize ((size_t) fftSize);
        const int end = writePos.load (std::memory_order_acquire);
        double sumSquares = 0.0;
        for (int i = 0; i < fftSize; ++i)
        {
            const float s = ring[(size_t) ((end - fftSize + i) & (ringSize - 1))].load (std::memory_order_relaxed);
            sumSquares += (double) s * s;
            work[(size_t) i] = { s * window()[(size_t) i], 0.0f };
        }
        transform (work);

        Bands out;
        const double rate = sampleRate.load();
        const double binHz = rate / fftSize;
        // A full-scale sine under a Hann window peaks at fftSize / 4.
        const float reference = fftSize / 4.0f;
        for (int b = 0; b < numBands; ++b)
        {
            const auto [lo, hi] = bandEdgesHz (b);
            const int first = juce::jlimit (1, fftSize / 2 - 1, (int) std::floor (lo / binHz));
            const int last = juce::jlimit (first, fftSize / 2 - 1, (int) std::floor (hi / binHz));
            float peak = 0.0f;
            for (int k = first; k <= last; ++k)
                peak = juce::jmax (peak, std::abs (work[(size_t) k]));
            out.levels[(size_t) b] = normalise (juce::Decibels::gainToDecibels (peak / reference, -200.0f),
                                                floorDb, ceilingDb);
        }
        const auto rms = (float) std::sqrt (sumSquares / fftSize);
        out.level = normalise (juce::Decibels::gainToDecibels (rms, -200.0f), levelFloorDb, 0.0f);
        return out;
    }

    // --- Pure rules, pinned by Plectrify.SpectrumTap -------------------------

    /** The frequency range band `b` covers, log-spaced. */
    static std::pair<float, float> bandEdgesHz (int band) noexcept
    {
        const auto ratio = highestHz / lowestHz;
        return { lowestHz * std::pow (ratio, (float) band / numBands),
                 lowestHz * std::pow (ratio, (float) (band + 1) / numBands) };
    }

    /** `db` placed on 0..1 between the two bounds, clamped. */
    static float normalise (float db, float floor, float ceiling) noexcept
    {
        return juce::jlimit (0.0f, 1.0f, (db - floor) / (ceiling - floor));
    }

    /** In-place radix-2 FFT; `data.size()` must be a power of two. */
    static void transform (std::vector<std::complex<float>>& data)
    {
        const size_t n = data.size();
        for (size_t i = 1, j = 0; i < n; ++i)
        {
            size_t bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1)
                j ^= bit;
            j ^= bit;
            if (i < j)
                std::swap (data[i], data[j]);
        }
        for (size_t len = 2; len <= n; len <<= 1)
        {
            const double angle = -2.0 * juce::MathConstants<double>::pi / (double) len;
            const std::complex<float> step ((float) std::cos (angle), (float) std::sin (angle));
            for (size_t i = 0; i < n; i += len)
            {
                std::complex<float> w (1.0f, 0.0f);
                for (size_t k = 0; k < len / 2; ++k)
                {
                    const auto u = data[i + k];
                    const auto v = data[i + k + len / 2] * w;
                    data[i + k] = u + v;
                    data[i + k + len / 2] = u - v;
                    w *= step;
                }
            }
        }
    }

private:
    /** The Hann window, computed once. */
    static const std::array<float, fftSize>& window() noexcept
    {
        static const auto table = []
        {
            std::array<float, fftSize> w {};
            for (int i = 0; i < fftSize; ++i)
                w[(size_t) i] = 0.5f - 0.5f * std::cos (2.0f * juce::MathConstants<float>::pi * (float) i / (float) (fftSize - 1));
            return w;
        }();
        return table;
    }

    static constexpr int ringSize = fftSize * 2;
    std::array<std::atomic<float>, ringSize> ring;
    std::atomic<int> writePos { 0 };
    std::atomic<juce::uint32> blocksPushed { 0 };
    juce::uint32 lastAnalysedBlocks = 0;      // message thread only
    std::atomic<bool> armed { false };
    std::atomic<double> sampleRate { 48000.0 };
    std::vector<std::complex<float>> work;   // message thread only

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SpectrumTap)
};
