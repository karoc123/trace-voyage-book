import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt in index.html');

// Die Druck-Route (`/print/…`) lädt nur Buchseiten, Schriften und Druck-CSS – kein Editor-CSS.
const load: Promise<ComponentType> = window.location.pathname.startsWith('/print/')
  ? import('./print/PrintApp.tsx').then((m) => m.PrintApp)
  : import('./App.tsx').then((m) => m.App);

void load.then((Component) =>
  createRoot(root).render(
    <StrictMode>
      <Component />
    </StrictMode>,
  ),
);
