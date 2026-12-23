import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import 'highlight.js/styles/github-dark.css';
import './styles.css';
import './polish.css';

const savedTheme = localStorage.getItem('hackbot-theme');
document.documentElement.dataset.theme = savedTheme === 'dark' ? 'dark' : 'light';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('Offline support could not be enabled.', error);
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
