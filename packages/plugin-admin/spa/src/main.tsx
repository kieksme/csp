import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

// No StrictMode: the OIDC callback must be processed exactly once.
createRoot(document.getElementById('root')!).render(<App />);
