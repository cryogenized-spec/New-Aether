import {createRoot} from 'react-dom/client';
import MotherBaseCockpit from './screens/MotherBaseCockpit';
import './index.css';

const root = createRoot(document.getElementById('root')!);
if (location.hostname === 'appassets.androidplatform.net') {
  root.render(<MotherBaseCockpit />);
} else {
  void import('./App.tsx').then(({default:App}) => root.render(<App />));
}

// Native APK assets are already offline; browser service workers cannot reliably fetch this virtual origin.
if (import.meta.env.PROD && location.hostname !== 'appassets.androidplatform.net' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(console.warn); });
}
