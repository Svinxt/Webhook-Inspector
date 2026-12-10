import '@fontsource-variable/schibsted-grotesk/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Inspector } from './components/Inspector.js';
import { Landing } from './components/Landing.js';

// Two pages and full page loads between them, so a router would be dead weight.
const inspectKey = /^\/i\/([^/]+)$/.exec(location.pathname)?.[1];

createRoot(document.getElementById('root')!).render(
  <StrictMode>{inspectKey ? <Inspector inspectKey={inspectKey} /> : <Landing />}</StrictMode>,
);
