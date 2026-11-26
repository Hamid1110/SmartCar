import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider, BrandProvider } from './lib/auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import 'leaflet/dist/leaflet.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <BrandProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrandProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
