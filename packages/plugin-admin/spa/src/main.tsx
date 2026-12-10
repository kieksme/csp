import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

// Identifies the admin SPA in a build; `pnpm test:bundle` looks for it.
const root = document.getElementById('root')!;
root.dataset.app = 'csp-admin-spa';
// No StrictMode: the OIDC callback must be processed exactly once.
createRoot(root).render(<App />);
