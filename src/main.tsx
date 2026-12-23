import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import '@fontsource-variable/plus-jakarta-sans';
import './styles/global.css';
import { Capacitor } from '@capacitor/core';
import { RidePermissions } from './services/ridePermissions';

// Android draws the app behind the status and navigation bars: pad the layout by their size.
if (Capacitor.getPlatform() === 'android') {
  const applyInsets = () =>
    RidePermissions.getSystemInsets().then(({ top, bottom }) => {
      document.documentElement.style.setProperty('--native-top', `${top}px`);
      document.documentElement.style.setProperty('--native-bottom', `${bottom}px`);
    }).catch(() => {});
  // The first measurement can land just after start-up, so ask again shortly after
  [0, 400, 1500].forEach((ms) => setTimeout(applyInsets, ms));
  window.addEventListener('resize', applyInsets);
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
