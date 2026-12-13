// Schriften lokal einbinden (keine CDN-Abrufe, PLAN.md 2.3): Figtree von Fontsource (OFL-1.1),
// Vite legt die woff2-Dateien in den Build. Emoji kommen nicht als Schrift, sondern als deckende
// Bilder vom Server (`/api/emoji/…`), siehe BookPage und PLAN.md 12 (Notizen aus Phase 2).

import '@fontsource/figtree/400.css';
import '@fontsource/figtree/400-italic.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import '@fontsource/figtree/700-italic.css';
import '@fontsource/figtree/800.css';
