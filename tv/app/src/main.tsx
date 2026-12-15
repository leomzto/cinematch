import React from 'react';
import ReactDOM from 'react-dom/client';
import './tv.css';
import { initNativeTvAdapters } from './native-tv-adapters';
import { AuthProvider } from './tv-auth-shim';
import ClaquetTvPage from '../../../apps/frontend/src/app/tv/page';

initNativeTvAdapters();

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <AuthProvider>
        <ClaquetTvPage />
      </AuthProvider>
    </React.StrictMode>,
  );
}
