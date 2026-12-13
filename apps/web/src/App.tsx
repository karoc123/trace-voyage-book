import { BOOK_CSS, COVER_CSS, DEFAULT_ACCENT, tokensToCss } from '@tvb/render';
import '@tvb/render/fonts';
import { EditorShell } from './editor/Shell.tsx';
import { NewBookView, StartView } from './editor/StartView.tsx';
import { TripView } from './editor/TripView.tsx';
import './editor/editor.css';
import { useRoute } from './router.tsx';

// Design-Tokens der Buchgestaltung (Schrift, Farben) als CSS-Variablen auch für die Editor-UI,
// dazu dieselben Seiten-Styles wie im Druck.
const TOKENS_CSS = tokensToCss(undefined, DEFAULT_ACCENT) + BOOK_CSS + COVER_CSS;

export function App() {
  const route = useRoute();
  let view;
  switch (route.name) {
    case 'new':
      view = <NewBookView tripId={route.tripId} />;
      break;
    case 'trip':
      view = <TripView tripId={route.tripId} />;
      break;
    case 'book':
    case 'page':
    case 'export':
    case 'cover':
    case 'backups':
    case 'options':
      view = <EditorShell route={route} />;
      break;
    default:
      view = <StartView />;
  }
  return (
    <>
      <style>{TOKENS_CSS}</style>
      {view}
    </>
  );
}
