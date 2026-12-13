// Editor-Befehle als immer-Rezepte (PLAN.md 6). Jeder Befehl ist rein: gleiches Buch, gleicher
// Trip, gleiche Layout-Optionen → gleiches Ergebnis. Befehle, die den Satz eines Eintrags
// betreffen (Gewicht, Hauptbild, Ausschluss, Text, ein/aus), rechnen dessen Seiten mit
// `relayoutEntry` im Browser neu – mit derselben Schriftmetrik wie der Server (layout-context).

import { castDraft, current, type Draft } from 'immer';
import {
  applyAlternative,
  applyBookOptions,
  insertPage,
  movePage,
  pullImageToPage,
  relayoutEntry,
  removeImageFromPage,
  removePage,
  type Book,
  type BookOptions,
  type Cover,
  type CoverDims,
  type EntryState,
  type EntryWeight,
  type FewerImagesOption,
  type FocalPoint,
  type InsertKind,
  type LayoutOptions,
  type PageAlternative,
  type TripDetail,
} from '@tvb/core';
import type { Recipe } from './history.ts';

export type EditorContext = { trip: TripDetail; layout: LayoutOptions };

export type Command = {
  label: string;
  recipe: Recipe;
  group?: string;
  /**
   * Eintrag, dessen Seiten der Befehl neu setzt (`relayoutEntry`). Sind davon Seiten von Hand
   * angepasst, fragt der Store vor dem Ausführen nach (`EditorState.pending`).
   */
  relayoutEntry?: string;
};

const snapshot = (draft: Draft<Book>) => current(draft) as Book;

/** Ersetzt die Seiten durch ein neu berechnetes Ergebnis (ein Patch für die Seitenliste). */
function takePages(draft: Draft<Book>, next: Book) {
  draft.pages = castDraft(next.pages);
}

function relayout(ctx: EditorContext, entryId: string, label: string, mutate: (s: EntryState) => void): Command {
  return {
    label,
    relayoutEntry: entryId,
    recipe: (draft) => {
      const state = draft.entries[entryId];
      if (!state) return;
      mutate(state);
      takePages(draft, relayoutEntry(snapshot(draft), ctx.trip, entryId, ctx.layout));
    },
  };
}

export function setReviewed(entryId: string, reviewed: boolean): Command {
  return {
    label: reviewed ? 'Als geprüft markiert' : 'Prüfung zurückgenommen',
    recipe: (draft) => {
      const s = draft.entries[entryId];
      if (s) s.reviewed = reviewed;
    },
  };
}

export function setIncluded(ctx: EditorContext, entryId: string, included: boolean): Command {
  return relayout(ctx, entryId, included ? 'Eintrag aufgenommen' : 'Eintrag ausgeblendet', (s) => {
    s.included = included;
  });
}

export const WEIGHT_LABELS: Record<EntryWeight, string> = {
  compact: 'Kompakt',
  normal: 'Normal',
  generous: 'Großzügig',
};

export function setWeight(ctx: EditorContext, entryId: string, weight: EntryWeight): Command {
  return relayout(ctx, entryId, `Gewicht „${WEIGHT_LABELS[weight]}“`, (s) => {
    s.weight = weight;
  });
}

export function setHero(ctx: EditorContext, entryId: string, media: string): Command {
  return relayout(ctx, entryId, 'Hauptbild gesetzt', (s) => {
    s.heroMedia = media;
  });
}

/** Schließt ein Bild aus dem Eintrag aus (Schlüssel `<entryId>/<name>`) und setzt neu. */
export function excludeMedia(ctx: EditorContext, entryId: string, media: string): Command {
  return relayout(ctx, entryId, 'Bild entfernt', (s) => {
    if (!s.excludedMedia.includes(media)) s.excludedMedia.push(media);
    if (s.heroMedia === media) delete s.heroMedia;
  });
}

export function includeMedia(ctx: EditorContext, entryId: string, media: string): Command {
  const name = media.slice(media.indexOf('/') + 1);
  return relayout(ctx, entryId, 'Bild wiederhergestellt', (s) => {
    s.excludedMedia = s.excludedMedia.filter((m) => m !== media && m !== name);
  });
}

export function setTitleOverride(entryId: string, title: string | undefined): Command {
  return {
    label: 'Titel geändert',
    recipe: (draft) => {
      const s = draft.entries[entryId];
      if (!s) return;
      const value = title?.trim();
      if (value) s.titleOverride = value;
      else delete s.titleOverride;
    },
  };
}

export function setTextOverride(ctx: EditorContext, entryId: string, md: string | undefined): Command {
  return relayout(ctx, entryId, md === undefined ? 'Originaltext wiederhergestellt' : 'Text geändert', (s) => {
    if (md === undefined) delete s.textOverrideMd;
    else s.textOverrideMd = md;
  });
}

export function chooseAlternative(pageId: string, alt: PageAlternative, name?: string): Command {
  return {
    label: name ? `Layout „${name}“ angewendet` : 'Layout angewendet',
    recipe: (draft) => {
      const next = applyAlternative(snapshot(draft), pageId, alt);
      const i = next.pages.findIndex((p) => p.id === pageId);
      if (i >= 0) draft.pages[i] = castDraft(next.pages[i]!);
    },
  };
}

/**
 * „Ein Bild weniger“ (Reiter „Layout“): die Seite übernimmt die gewählte Aufteilung des Rests, das
 * verdrängte Bild wandert auf die nächste Bildseite des Eintrags oder eine neue Seite danach.
 */
export function dropImage(
  ctx: EditorContext,
  pageId: string,
  option: Pick<FewerImagesOption, 'media' | 'target'>,
  alt: PageAlternative,
  name?: string,
): Command {
  const where =
    option.target.kind === 'page'
      ? ' – Bild auf die nächste Seite verschoben'
      : option.target.kind === 'new'
        ? ' – Bild auf neue Seite verschoben'
        : '';
  return {
    label: `${name ? `Layout „${name}“` : 'Ein Bild weniger'}${where}`,
    recipe: (draft) =>
      takePages(draft, removeImageFromPage(snapshot(draft), ctx.trip, pageId, option, alt, ctx.layout)),
  };
}

/**
 * „Auf diese Seite holen“ (Reiter „Bilder“): ein Bild des Eintrags kommt auf diese Seite, seine
 * bisherige Seite wird neu aufgeteilt (leer: entfällt). Ein ausgeschlossenes Bild wird wieder
 * aufgenommen, ohne den Eintrag neu zu setzen.
 */
export function pullImage(ctx: EditorContext, pageId: string, media: string): Command {
  return {
    label: 'Bild auf diese Seite geholt',
    recipe: (draft) => {
      const book = snapshot(draft);
      const next = pullImageToPage(book, ctx.trip, pageId, media, ctx.layout);
      if (next === book) return;
      if (next.entries !== book.entries) draft.entries = castDraft(next.entries);
      takePages(draft, next);
    },
  };
}

/**
 * Legt ein Bild in einen Bild-Slot. Liegt das Bild schon in einem anderen Slot (auch auf einer
 * anderen Seite), tauschen die beiden Plätze. Ausschnitt beider Plätze wird zurückgesetzt.
 */
export function placeImage(pageId: string, slotId: string, media: string): Command {
  return {
    label: 'Bild getauscht',
    recipe: (draft) => {
      const page = draft.pages.find((p) => p.id === pageId);
      const target = page?.slots[slotId];
      if (!page || target?.type !== 'image' || target.media === media) return;
      const previous = target.media;
      for (const other of draft.pages) {
        for (const [id, slot] of Object.entries(other.slots)) {
          if (slot.type !== 'image' || slot.media !== media || (other === page && id === slotId)) continue;
          slot.media = previous;
          slot.zoom = 1;
          slot.offset = { x: 0, y: 0 };
          other.manual = true;
        }
      }
      target.media = media;
      target.zoom = 1;
      target.offset = { x: 0, y: 0 };
      page.manual = true;
    },
  };
}

/** Ausschnitt eines Platzes; Gesten auf demselben Platz werden ein Undo-Schritt. */
export function setCrop(pageId: string, slotId: string, zoom: number, offset: { x: number; y: number }): Command {
  return {
    label: 'Ausschnitt geändert',
    group: `crop:${pageId}:${slotId}`,
    recipe: (draft) => {
      const page = draft.pages.find((p) => p.id === pageId);
      const slot = page?.slots[slotId];
      if (!page || slot?.type !== 'image') return;
      const round = (v: number) => Math.round(v * 10000) / 10000;
      slot.zoom = round(Math.max(1, zoom));
      slot.offset = { x: round(offset.x), y: round(offset.y) };
    },
  };
}

/**
 * „Fokus hier setzen“: der Fokuspunkt des Bildes (gilt für alle seine Plätze) wandert an die
 * aktuelle Bildmitte des Platzes; dessen Verschiebung wird null.
 */
export function setFocal(media: string, focal: FocalPoint, place?: { pageId: string; slotId: string }): Command {
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
  return {
    label: 'Fokus gesetzt',
    recipe: (draft) => {
      const state = (draft.media[media] ??= {});
      state.focal = { x: clamp(focal.x), y: clamp(focal.y) };
      if (!place) return;
      const slot = draft.pages.find((p) => p.id === place.pageId)?.slots[place.slotId];
      if (slot?.type === 'image') slot.offset = { x: 0, y: 0 };
    },
  };
}

export function setCaption(media: string, caption: string): Command {
  return {
    label: 'Bildunterschrift geändert',
    recipe: (draft) => {
      const value = caption.trim();
      if (value) (draft.media[media] ??= {}).caption = value;
      else if (draft.media[media]) delete draft.media[media].caption;
    },
  };
}

export function addPage(ctx: EditorContext, afterPageId: string, kind: InsertKind): Command {
  return {
    label: kind === 'image' ? 'Bildseite eingefügt' : 'Leerseite eingefügt',
    recipe: (draft) => takePages(draft, insertPage(snapshot(draft), ctx.trip, afterPageId, kind)),
  };
}

export function deletePage(pageId: string): Command {
  return { label: 'Seite gelöscht', recipe: (draft) => takePages(draft, removePage(snapshot(draft), pageId)) };
}

export function shiftPage(pageId: string, delta: number): Command {
  return {
    label: delta < 0 ? 'Seite nach vorn verschoben' : 'Seite nach hinten verschoben',
    recipe: (draft) => takePages(draft, movePage(snapshot(draft), pageId, delta)),
  };
}

/**
 * Buchoptionen (Karte, Ortsmarken, Zahlen, Kapitel, Kopfzeile, Reisende, Seitenzahlen, Kartenstil).
 * Setzt Vorspann und Kapitelseiten neu; Eintragsseiten samt Anpassungen bleiben (`applyBookOptions`).
 */
export function setOptions(ctx: EditorContext, patch: Partial<BookOptions>, label: string): Command {
  return {
    label,
    recipe: (draft) => {
      const book = snapshot(draft);
      const next = applyBookOptions(book, ctx.trip, { ...book.options, ...patch }, ctx.layout);
      draft.options = castDraft(next.options);
      if (next.pages !== book.pages) takePages(draft, next);
      // beiseitegelegte Titel-/Schlussseite (Optionen `titlePage`, `closingPage`)
      if (next.parked !== book.parked) {
        if (next.parked) draft.parked = castDraft(next.parked);
        else delete draft.parked;
      }
    },
  };
}

/** Profilbild einer reisenden Person setzen (Dateiname unter assets/) oder entfernen. */
export function setAvatar(name: string, file: string | undefined): Command {
  return {
    label: file ? `Profilbild für ${name} gesetzt` : `Profilbild für ${name} entfernt`,
    recipe: (draft) => {
      const t = draft.travelers.find((x) => x.name === name);
      if (!t) return;
      if (file) t.avatarAsset = file;
      else delete t.avatarAsset;
    },
  };
}

// ------------------------------------------------------------------------------------- Umschlag

/** Buchtitel (gilt für Umschlag und Titelseite); ein Rückentext gleich dem alten Titel zieht mit. */
export function setBookTitle(title: string): Command {
  return {
    label: 'Titel geändert',
    recipe: (draft) => {
      const next = title.trim();
      if (!next || next === draft.title) return;
      if (draft.cover.spineText === draft.title) draft.cover.spineText = next;
      draft.title = next;
    },
  };
}

export function setBookSubtitle(subtitle: string): Command {
  return {
    label: 'Untertitel geändert',
    recipe: (draft) => {
      draft.subtitle = subtitle.trim();
    },
  };
}

type CoverPatch = Partial<Omit<Cover, 'back'>> & { back?: Partial<Cover['back']> };

/** Einstellungen des Umschlags (Titelbild, Rücken, Rückseite, Bildstreifen). */
export function setCover(patch: CoverPatch, label: string): Command {
  return {
    label,
    recipe: (draft) => {
      const { back, ...rest } = patch;
      for (const [k, v] of Object.entries(rest) as [keyof Cover, unknown][]) {
        if (v === undefined) delete draft.cover[k];
        else (draft.cover as Record<string, unknown>)[k] = v;
      }
      if (back) {
        for (const [k, v] of Object.entries(back) as [keyof Cover['back'], unknown][]) {
          if (v === undefined) delete draft.cover.back[k];
          else (draft.cover.back as Record<string, unknown>)[k] = v;
        }
      }
    },
  };
}

/** Titelbild wählen; der Ausschnitt beginnt neu. */
export function setFrontMedia(media: string): Command {
  return {
    label: 'Titelbild gewählt',
    recipe: (draft) => {
      draft.cover.frontMedia = media;
      delete draft.cover.frontCrop;
    },
  };
}

/** Ausschnitt des Titelbilds; Gesten werden ein Undo-Schritt. */
export function setFrontCrop(zoom: number, offset: { x: number; y: number }): Command {
  return {
    label: 'Ausschnitt geändert',
    group: 'crop:cover',
    recipe: (draft) => {
      const round = (v: number) => Math.round(v * 10000) / 10000;
      draft.cover.frontCrop = { zoom: round(Math.max(1, zoom)), offset: { x: round(offset.x), y: round(offset.y) } };
    },
  };
}

/** Maße aus dem Coverrechner setzen (oder entfernen: Schätzung, Export gesperrt). */
export function setCoverDims(dims: CoverDims | undefined): Command {
  return {
    label: dims ? 'Umschlagmaße übernommen' : 'Umschlagmaße entfernt',
    recipe: (draft) => {
      if (dims) draft.cover.dims = { ...dims };
      else delete draft.cover.dims;
    },
  };
}
