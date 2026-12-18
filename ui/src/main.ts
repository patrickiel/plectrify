import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { playSplash } from './lib/splash';
import { installPointerDragShim, needsPointerDragShim } from './lib/dnd/pointerDragShim';

// WebKitGTK inside JUCE cannot complete a native drop; see pointerDragShim.ts.
if (needsPointerDragShim(navigator.userAgent)) installPointerDragShim();

// The start-up splash plays before the app mounts: mounting holds the main
// thread long enough to make the animation stutter (see splash.ts).
void playSplash().then(() => mount(App, { target: document.getElementById('app')! }));
