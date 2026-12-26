import {createRoot} from 'react-dom/client';
import App from './App';
import './index.css';

const root = createRoot(document.getElementById('root')!);
root.render(<App />);

// Native APK assets are already offline; browser service workers cannot reliably fetch this virtual origin.
if (import.meta.env.PROD && location.hostname !== 'appassets.androidplatform.net' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(console.warn); });
}
