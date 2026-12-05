import React from 'react';
import { createRoot } from 'react-dom/client';
import { applyInitialCachedTheme } from '@ucs/design-system';
import '@ucs/design-system/styles.css';
import './styles/app.css';
import { App } from './App.js';

// Synchronously apply cached theme before first React paint (CSP-safe, zero startup flash)
applyInitialCachedTheme();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
