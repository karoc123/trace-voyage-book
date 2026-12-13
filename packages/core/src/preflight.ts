// Export-Preflight (PLAN.md 6.6, Phase 7): alle Befunde vor dem Export in einer Liste.
//
// Rein und ohne DOM: Seitenzahl, Bildauflösung je Slot, fehlende Bilder, zerrissene Doppelseiten
// (Karte, Panorama), Umschlagmaße (Schätzung, passt nicht mehr zu Seitenzahl/Papier), Titelbild,
// Barcode-Zone (Geometrie), ungeprüfte Einträge und geänderte Reisedaten. Textüberlauf misst der
// Browser (gleiche Komponente wie im Druck) und reicht die Seitennummern herein.
//
// `error` sperrt den Export des betroffenen Teils (Innenteil oder Umschlag); `confirm` sperrt, bis
// es einmal bestätigt wurde (z. B. Bild unter `dpiBad`, PLAN.md 6.6); `warn` sperrt nie.

import type { Book } from './book.ts';
import { coverGeometry, effectiveCoverDims, intersects, resolveCover } from './cover.ts';
import { getFormat, pageCountIssues, pageSide } from './formats.ts';
import { imagePlacements } from './placements.ts';
import type { TripDetail } from './trip.ts';

export type PreflightLevel = 'error' | 'confirm' | 'warn';
export type PreflightPart = 'interior' | 'cover';

export type PreflightTarget =
  { kind: 'page'; pageIndex: number; slotId?: string } | { kind: 'cover' } | { kind: 'backups' } | { kind: 'overview' };

export type PreflightItem = {
  /** Stabiler Schlüssel (für Bestätigungen und Tests). */
  id: string;
  code:
    | 'page-count'
    | 'dpi-bad'
    | 'dpi-warn'
    | 'media-missing'
    | 'layout-unknown'
    | 'text-overflow'
    | 'spread-split'
    | 'cover-estimated'
    | 'cover-mismatch'
    | 'cover-unknown-pages'
    | 'cover-dpi-bad'
    | 'cover-dpi-warn'
    | 'cover-no-image'
    | 'barcode-zone'
    | 'unreviewed'
    | 'data-changed'
    | 'map-legend';
  level: PreflightLevel;
  part: PreflightPart;
  message: string;
  target?: PreflightTarget;
};

export type PreflightInput = {
  book: Book;
  trip: TripDetail;
  /** Seitennummern (1-basiert) mit überlaufendem Text, gemessen im Browser; fehlt: nicht gemessen. */
  textOverflowPages?: readonly number[];
  /**
   * Zeilen, die nicht mehr in die Legende der Übersichtskarte passten (vom Server beim Zeichnen
   * ermittelt, `AutoBookAssets.map.legendHidden`); fehlt oder 0: alles passt.
   */
  mapLegendHidden?: number;
};

const ORDER: Record<PreflightLevel, number> = { error: 0, confirm: 1, warn: 2 };

/** Sperrt ein Befund den Export seines Teils (bestätigte `confirm`-Befunde nicht mehr)? */
export function isBlocking(item: PreflightItem, confirmed: ReadonlySet<string> = new Set()): boolean {
  return item.level === 'error' || (item.level === 'confirm' && !confirmed.has(item.id));
}

export function blocks(items: readonly PreflightItem[], part: PreflightPart, confirmed?: ReadonlySet<string>) {
  return items.some((i) => i.part === part && isBlocking(i, confirmed));
}

const pageNo = (i: number) => `S. ${i + 1}`;

/** Doppelseiten, die zusammengehören, aber nicht (mehr) nebeneinander links/rechts liegen. */
function splitSpreads(book: Book): PreflightItem[] {
  const out: PreflightItem[] = [];
  const pages = book.pages;
  const mapPart = (i: number): 'left' | 'right' | undefined => {
    const p = pages[i];
    if (!p || p.layoutId !== 'auto-map') return undefined;
    const slot = p.slots.map;
    const asset = slot?.type === 'map' ? slot.asset : '';
    if (/links/.test(asset)) return 'left';
    if (/rechts/.test(asset)) return 'right';
    return undefined;
  };
  const panoPart = (i: number): { side: 'left' | 'right'; media?: string } | undefined => {
    const p = pages[i];
    if (!p || (p.layoutId !== 'panorama-left' && p.layoutId !== 'panorama-right')) return undefined;
    const slot = p.slots.img1;
    return {
      side: p.layoutId === 'panorama-left' ? 'left' : 'right',
      ...(slot?.type === 'image' ? { media: slot.media } : {}),
    };
  };
  for (let i = 0; i < pages.length; i++) {
    const m = mapPart(i);
    if (m === 'left') {
      const ok = pageSide(i) === 'left' && mapPart(i + 1) === 'right';
      if (!ok)
        out.push({
          id: `spread-map-${pages[i]!.id}`,
          code: 'spread-split',
          level: 'error',
          part: 'interior',
          message: `Übersichtskarte zerrissen: ${pageNo(i)} muss links liegen, direkt gefolgt von der rechten Kartenhälfte.`,
          target: { kind: 'page', pageIndex: i },
        });
    } else if (m === 'right' && !(pageSide(i) === 'right' && mapPart(i - 1) === 'left')) {
      out.push({
        id: `spread-map-${pages[i]!.id}`,
        code: 'spread-split',
        level: 'error',
        part: 'interior',
        message: `Übersichtskarte zerrissen: rechte Hälfte auf ${pageNo(i)} steht nicht neben der linken.`,
        target: { kind: 'page', pageIndex: i },
      });
    }
    const p = panoPart(i);
    if (p?.side === 'left') {
      const next = panoPart(i + 1);
      if (!(pageSide(i) === 'left' && next?.side === 'right' && next.media === p.media))
        out.push({
          id: `spread-pano-${pages[i]!.id}`,
          code: 'spread-split',
          level: 'error',
          part: 'interior',
          message: `Panorama zerrissen: ${pageNo(i)} muss links liegen, rechts daneben die zweite Hälfte desselben Bildes.`,
          target: { kind: 'page', pageIndex: i },
        });
    } else if (p?.side === 'right') {
      const prev = panoPart(i - 1);
      if (!(pageSide(i) === 'right' && prev?.side === 'left' && prev.media === p.media))
        out.push({
          id: `spread-pano-${pages[i]!.id}`,
          code: 'spread-split',
          level: 'error',
          part: 'interior',
          message: `Panorama zerrissen: rechte Hälfte auf ${pageNo(i)} steht nicht neben der linken.`,
          target: { kind: 'page', pageIndex: i },
        });
    }
  }
  return out;
}

export function preflight({ book, trip, textOverflowPages, mapLegendHidden }: PreflightInput): PreflightItem[] {
  const format = getFormat(book.formatId);
  const items: PreflightItem[] = [];
  const n = book.pages.length;

  // Seitenzahl
  const count = pageCountIssues(format, n, book.paper);
  if (count.length > 0) {
    const paper = format.papers.find((p) => p.id === book.paper);
    const parts: string[] = [];
    if (count.includes('too-few')) parts.push(`mindestens ${format.minPages}`);
    if (count.includes('not-multiple')) parts.push(`ein Vielfaches von ${format.pageMultiple}`);
    if (count.includes('too-many')) parts.push(`höchstens ${paper?.maxPages ?? '?'} bei ${paper?.label ?? book.paper}`);
    items.push({
      id: 'page-count',
      code: 'page-count',
      level: 'error',
      part: 'interior',
      message: `${n} Seiten – nötig sind ${parts.join(', ')}.`,
      target: { kind: 'overview' },
    });
  }

  // Bilder: Auflösung und fehlende Dateien
  const { placements, problems } = imagePlacements(book, trip);
  const flagged = placements.filter((p) => p.level !== 'ok');
  const perPage = new Map<number, number>();
  for (const p of flagged) perPage.set(p.pageIndex, (perPage.get(p.pageIndex) ?? 0) + 1);
  const seen = new Map<number, number>();
  for (const p of flagged) {
    const dpi = Math.round(p.dpi);
    // Mehrere Befunde auf einer Seite auseinanderhalten (sonst stünden gleichlautende Zeilen untereinander).
    const k = (seen.get(p.pageIndex) ?? 0) + 1;
    seen.set(p.pageIndex, k);
    const where =
      (perPage.get(p.pageIndex) ?? 0) > 1 ? `${pageNo(p.pageIndex)}, Bild ${k}:` : `${pageNo(p.pageIndex)}: Bild`;
    items.push({
      id: `dpi-${book.pages[p.pageIndex]!.id}-${p.slotId}-${p.media}`,
      code: p.level === 'bad' ? 'dpi-bad' : 'dpi-warn',
      level: p.level === 'bad' ? 'confirm' : 'warn',
      part: 'interior',
      message:
        p.level === 'bad'
          ? `${where} nur ${dpi} dpi (unter ${format.dpiBad}) – wirkt im Druck unscharf.`
          : `${where} ${dpi} dpi (empfohlen ab ${format.dpiWarn}).`,
      target: { kind: 'page', pageIndex: p.pageIndex, slotId: p.slotId },
    });
  }
  for (const p of problems) {
    items.push({
      id: `${p.problem}-${book.pages[p.pageIndex]!.id}-${p.slotId}`,
      code: p.problem,
      level: 'error',
      part: 'interior',
      message:
        p.problem === 'media-missing'
          ? `${pageNo(p.pageIndex)}: Bild fehlt in den Reisedaten.`
          : `${pageNo(p.pageIndex)}: Layout unbekannt.`,
      target: { kind: 'page', pageIndex: p.pageIndex, ...(p.slotId ? { slotId: p.slotId } : {}) },
    });
  }

  // Textüberlauf (im Browser gemessen)
  for (const no of textOverflowPages ?? []) {
    const i = no - 1;
    if (!book.pages[i]) continue;
    items.push({
      id: `text-overflow-${book.pages[i].id}`,
      code: 'text-overflow',
      level: 'confirm',
      part: 'interior',
      message: `${pageNo(i)}: Text passt nicht in seinen Rahmen und würde abgeschnitten.`,
      target: { kind: 'page', pageIndex: i },
    });
  }

  items.push(...splitSpreads(book));

  // Legende der Übersichtskarte zu lang (nur Hinweis: „… und N weitere“ steht auf der Karte)
  const mapAt = book.pages.findIndex((p) => p.kind === 'map');
  if (mapLegendHidden && mapLegendHidden > 0 && mapAt >= 0) {
    items.push({
      id: `map-legend-${mapLegendHidden}`,
      code: 'map-legend',
      level: 'warn',
      part: 'interior',
      message: `Übersichtskarte: Die Legende ist auch zusammengefasst zu lang – am Ende steht „… und ${mapLegendHidden} weitere“.`,
      target: { kind: 'page', pageIndex: mapAt },
    });
  }

  // Umschlag
  const { dims, estimated } = effectiveCoverDims(book);
  if (estimated) {
    items.push({
      id: 'cover-estimated',
      code: 'cover-estimated',
      level: 'error',
      part: 'cover',
      message: 'Umschlagmaße sind nur geschätzt – Werte aus dem epubli-Coverrechner eintragen.',
      target: { kind: 'cover' },
    });
  } else if (book.cover.dims?.pages === undefined) {
    items.push({
      id: 'cover-unknown-pages',
      code: 'cover-unknown-pages',
      level: 'warn',
      part: 'cover',
      message: `Unbekannt, für welche Seitenzahl die Umschlagmaße eingetragen wurden – im Coverrechner mit ${n} Seiten prüfen und neu übernehmen.`,
      target: { kind: 'cover' },
    });
  } else if (book.cover.dims.pages !== n || (book.cover.dims.paper && book.cover.dims.paper !== book.paper)) {
    const d = book.cover.dims;
    const was = [d.pages !== n ? `${d.pages} Seiten` : '', d.paper && d.paper !== book.paper ? d.paper : '']
      .filter(Boolean)
      .join(', ');
    items.push({
      id: 'cover-mismatch',
      code: 'cover-mismatch',
      level: 'error',
      part: 'cover',
      message: `Umschlagmaße gelten für ${was}, das Buch hat jetzt ${n} Seiten (${book.paper}) – Rückenbreite im Coverrechner neu holen.`,
      target: { kind: 'cover' },
    });
  }
  const plan = resolveCover(book, trip);
  if (!plan.front.media) {
    items.push({
      id: 'cover-no-image',
      code: 'cover-no-image',
      level: 'warn',
      part: 'cover',
      message: 'Kein Titelbild gewählt.',
      target: { kind: 'cover' },
    });
  } else if (plan.front.dpiLevel === 'bad' || plan.front.dpiLevel === 'warn') {
    const dpi = Math.round(plan.front.dpi ?? 0);
    const bad = plan.front.dpiLevel === 'bad';
    items.push({
      id: `cover-dpi-${plan.front.media}`,
      code: bad ? 'cover-dpi-bad' : 'cover-dpi-warn',
      level: bad ? 'confirm' : 'warn',
      part: 'cover',
      message: bad
        ? `Titelbild nur ${dpi} dpi (unter ${format.dpiBad}) – ein anderes Bild wählen oder weniger zoomen.`
        : `Titelbild ${dpi} dpi (empfohlen ab ${format.dpiWarn}).`,
      target: { kind: 'cover' },
    });
  }
  // Barcode-Zone: geometrisch (Rahmen des Umschlags); die gedruckte Seite prüft der Export im DOM.
  const g = coverGeometry(dims, format);
  const zoneInSafe =
    g.barcode.x >= g.safeBack.x - 0.01 &&
    g.barcode.y >= g.safeBack.y - 0.01 &&
    g.barcode.x + g.barcode.w <= g.safeBack.x + g.safeBack.w + 0.01 &&
    g.barcode.y + g.barcode.h <= g.safeBack.y + g.safeBack.h + 0.01;
  const backFrame = plan.back.frame;
  if (!zoneInSafe || (backFrame.h > 0 && intersects(backFrame, g.barcode)) || intersects(g.barcode, plan.back.column)) {
    items.push({
      id: 'barcode-zone',
      code: 'barcode-zone',
      level: 'error',
      part: 'cover',
      message: 'Barcode-Zone auf der Rückseite ist nicht frei.',
      target: { kind: 'cover' },
    });
  }

  // Ungeprüfte Einträge (nur Hinweis)
  const included = trip.entries.filter((e) => book.entries[e.id]?.included ?? true);
  const open = included.filter((e) => !book.entries[e.id]?.reviewed);
  if (open.length > 0) {
    const first = open[0]!;
    const at = book.pages.findIndex((p) => p.entryId === first.id);
    items.push({
      id: 'unreviewed',
      code: 'unreviewed',
      level: 'warn',
      part: 'interior',
      message: `${open.length} von ${included.length} Einträgen noch nicht als geprüft markiert (zuerst „${book.entries[first.id]?.titleOverride ?? first.title}“).`,
      target: at >= 0 ? { kind: 'page', pageIndex: at } : { kind: 'overview' },
    });
  }

  // Reisedaten seit dem Generieren geändert
  if (book.generated.dataHash !== trip.dataHash) {
    items.push({
      id: `data-changed-${trip.dataHash}`,
      code: 'data-changed',
      level: 'warn',
      part: 'interior',
      message:
        'Die Reisedaten haben sich seit dem Generieren geändert (neue oder geänderte Einträge, Bilder, Texte) – prüfen oder neu generieren.',
      target: { kind: 'backups' },
    });
  }

  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => ORDER[a.item.level] - ORDER[b.item.level] || a.i - b.i)
    .map(({ item }) => item);
}
