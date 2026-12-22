import React from 'react';
import ReactDOM from 'react-dom/client';
// The library does not import the maplibre-gl and react-maplibre-draw CSS (the app does)
import 'maplibre-gl/dist/maplibre-gl.css';
import '@kazamap/react-maplibre-draw/style.css';
// Same as an app's import '@kazamap/grid/styles.css'
import '../styles/index.css';
import { setWorkerUrl } from 'maplibre-gl';
// maplibre-gl 6 loads its worker from a sibling file (maplibre-gl-worker.mjs), which is missing after bundling, so the
// file is emitted as it is and its URL is passed in. Not `?worker&url`: bundling the worker again breaks it (seen with
// maplibre-gl 6.23.1 and Vite 6)
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { App } from './App';
import { PerfDemo } from './PerfDemo';
import { kzPerf } from './perf';

setWorkerUrl(mapWorkerUrl);
// Rendering benchmarks (window.kzPerf.scroll() etc. from the console; `?perf` opens only the benchmark grid)
window.kzPerf = kzPerf;
const isPerf = new URLSearchParams(location.search).has('perf');

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{isPerf ? <PerfDemo /> : <App />}</React.StrictMode>);
