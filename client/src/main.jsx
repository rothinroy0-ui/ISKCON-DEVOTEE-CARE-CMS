import React from 'react';
import ReactDOM from 'react-dom/client';
import { SpeedInsights } from '@vercel/speed-insights/react';
import App from './App';
import PWAReloadPrompt from './components/PWAReloadPrompt';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    {__IS_VERCEL__ && <SpeedInsights />}
    <PWAReloadPrompt />
  </React.StrictMode>
);
