// The friends' viewer's entry (trips, trails and calendar shares: docs/sharing.md "The viewer", vite.pub.config.ts): the app's fonts (fonts-viewer.css: no 700 kanji) and tokens, the
// viewport's and the focus ring's helpers, then the page. No service worker, ever.
import '#lib/styles/fredoka.css';
import '#lib/styles/fonts-viewer.css';
import '#lib/styles/tokens.css';
import '#lib/styles/theme.css';
import { mount } from 'svelte';
import { startViewport } from '#lib/ui-state/viewport.ts';
import { startModality } from '#lib/components/ui/modality.ts';
import App from './App.svelte';

startViewport();
startModality();
mount(App, { target: document.getElementById('app')! });
