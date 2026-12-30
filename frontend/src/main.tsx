import React from 'react';
import ReactDOM from 'react-dom/client';
// Order matters: tokens and shared primitives first, then component styles (pulled in by App).
import './styles/tokens.css';
import './styles/primitives.css';
import './styles/shell.css';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
