// Datenmodell `books/<bookId>/book.json` (PLAN.md Abschnitt 4) als zod-Schema.

import { z } from 'zod';
import { DEFAULT_PAPER, FormatIdSchema, type FormatId } from './formats.ts';
import { ID_PATTERN } from './ids.ts';

export const BOOK_SCHEMA_VERSION = 1;

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'deckende Hex-Farbe #rrggbb');
const UnitSchema = z.number().min(0).max(1);

export const EntryWeightSchema = z.enum(['compact', 'normal', 'generous']);
export type EntryWeight = z.infer<typeof EntryWeightSchema>;

export const EntryStateSchema = z.object({
  included: z.boolean(),
  reviewed: z.boolean(),
  weight: EntryWeightSchema,
  heroMedia: z.string().optional(),
  excludedMedia: z.array(z.string()),
  titleOverride: z.string().optional(),
  textOverrideMd: z.string().optional(),
});
export type EntryState = z.infer<typeof EntryStateSchema>;

export const MediaStateSchema = z.object({
  focal: z.object({ x: UnitSchema, y: UnitSchema }).optional(),
  caption: z.string().optional(),
});
export type MediaState = z.infer<typeof MediaStateSchema>;

export const SlotSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('image'),
    media: z.string(),
    zoom: z.number().positive(),
    offset: z.object({ x: z.number(), y: z.number() }),
  }),
  z.object({
    type: z.literal('entryHeader'),
    /** Optionale Ortsmarke (Länderumriss mit Stationen) aus `books/<id>/assets/`. */
    locator: z.string().optional(),
  }),
  z.object({
    type: z.literal('text'),
    part: z.number().int().min(0),
    /** Zeichenbudgets der Abschnitte (siehe `splitTextParts`); fehlt: `ENTRY_TEXT_BUDGETS`. */
    budgets: z.array(z.number().positive()).optional(),
  }),
  z.object({ type: z.literal('map'), asset: z.string() }),
  z.object({ type: z.literal('empty') }),
]);
export type Slot = z.infer<typeof SlotSchema>;

export const PageKindSchema = z.enum(['title', 'travelers', 'map', 'stats', 'chapter', 'entry', 'blank', 'closing']);
export type PageKind = z.infer<typeof PageKindSchema>;

/**
 * Frei berechneter Rahmen eines Slots in mm, Seitenkoordinaten inklusive Beschnitt (Ursprung oben
 * links). Das Auto-Layout (Mosaik-Engine) legt Seiten so ab statt auf dem festen 12×12-Raster.
 */
export const FrameSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  /** Nur Text: Spaltenzahl. */
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
});
export type Frame = z.infer<typeof FrameSchema>;

export const PageSchema = z.object({
  id: z.string().min(1),
  kind: PageKindSchema,
  entryId: z.string().optional(),
  layoutId: z.string(),
  slots: z.record(z.string(), SlotSchema),
  /** Rahmen je Slot-ID; gesetzt bei frei berechneten Layouts (`auto-*`), sonst Raster-Layout. */
  frames: z.record(z.string(), FrameSchema).optional(),
  manual: z.boolean(),
  /** Kapitelseiten: Schlüssel des Kapitels (siehe `chapters.ts`), Nummer und Titel kommen von dort. */
  chapter: z.string().optional(),
});
export type Page = z.infer<typeof PageSchema>;

export const CoverSchema = z.object({
  /** Titelbild (Bildschlüssel); fehlt: Vorschlag (`suggestFrontMedia`). */
  frontMedia: z.string().optional(),
  /** Ausschnitt des Titelbilds wie bei Bild-Slots (Zoom ≥ 1, Verschiebung in Bildanteilen). */
  frontCrop: z.object({ zoom: z.number().min(1), offset: z.object({ x: z.number(), y: z.number() }) }).optional(),
  thumbStrip: z.boolean(),
  /** Rückentext; leer = Buchtitel. */
  spineText: z.string(),
  /** Rückentext erst ab dieser Rückenbreite in mm (Standard `SPINE_TEXT_MIN_MM`). */
  spineMinMm: z.number().min(0).optional(),
  back: z.object({
    kind: z.enum(['map', 'image', 'plain']),
    media: z.string().optional(),
    /** Klappentext; leer = Anfang der Reisebeschreibung. */
    text: z.string(),
  }),
  /**
   * Maße aus dem epubli-Coverrechner (Gesamtbreite/-höhe inklusive Beschnitt bzw. Einschlag, Rücken,
   * Beschnitt/Einschlag je Seite). Fehlt: Vorschau mit Schätzung, Cover-Export gesperrt.
   */
  dims: z
    .object({
      totalWmm: z.number().positive(),
      totalHmm: z.number().positive(),
      spineMm: z.number().min(0),
      bleedMm: z.number().min(0),
      /** Seitenzahl und Papier, für die die Maße im Coverrechner geholt wurden (Preflight vergleicht). */
      pages: z.number().int().positive().optional(),
      paper: z.string().optional(),
    })
    .optional(),
});
export type Cover = z.infer<typeof CoverSchema>;

export const BookOptionsSchema = z.object({
  overviewMap: z.boolean(),
  entryLocator: z.boolean(),
  statsPage: z.boolean(),
  chapters: z.enum(['none', 'country', 'week']),
  entryHeader: z.object({ date: z.boolean(), place: z.boolean(), weather: z.boolean() }),
  travelersPage: z.boolean(),
  pageNumbers: z.boolean(),
  /** Karten: Natural-Earth-Schummerung (`relief`) oder flache Flächen (`flat`). */
  mapStyle: z.enum(['relief', 'flat']).default('relief'),
  /** Runde Fotomarken an den Etappenorten der Übersichtskarte. */
  mapPhotos: z.boolean().default(true),
  /** Titelseite am Buchanfang; aus: das Buch beginnt mit dem nächsten Vorspannteil. */
  titlePage: z.boolean().default(true),
  /** Gestaltete Schlussseite; aus: die letzte Seite bleibt bis auf die Barcode-Zone leer. */
  closingPage: z.boolean().default(true),
});
export type BookOptions = z.infer<typeof BookOptionsSchema>;

export const BookSchema = z.object({
  schemaVersion: z.literal(BOOK_SCHEMA_VERSION),
  id: z.string().regex(ID_PATTERN),
  tripId: z.string().min(1),
  formatId: FormatIdSchema,
  paper: z.string().min(1),
  title: z.string(),
  subtitle: z.string(),
  theme: z.object({ accent: HexColorSchema }),
  options: BookOptionsSchema,
  travelers: z.array(z.object({ name: z.string(), avatarAsset: z.string().optional() })),
  entries: z.record(z.string(), EntryStateSchema),
  /** Schlüssel `<entryId>/<name>`. */
  media: z.record(z.string(), MediaStateSchema),
  /** Reihenfolge = Buchreihenfolge, Index 0 = Seite 1 (rechts). */
  pages: z.array(PageSchema),
  cover: CoverSchema,
  /**
   * Seiten ausgeschalteter Optionen (Titelseite, gestaltete Schlussseite), damit sie beim
   * Wiedereinschalten samt Bildwahl zurückkommen.
   */
  parked: z.object({ title: PageSchema.optional(), closing: PageSchema.optional() }).optional(),
  generated: z.object({ at: z.string(), dataHash: z.string() }),
});
export type Book = z.infer<typeof BookSchema>;

/** Kurzinfo für die Buchliste (`GET /api/books`). */
export const BookSummarySchema = z.object({
  id: z.string(),
  tripId: z.string(),
  title: z.string(),
  formatId: FormatIdSchema,
  pageCount: z.number().int(),
  updatedAt: z.string(),
});
export type BookSummary = z.infer<typeof BookSummarySchema>;

/** Eintrag unter „Zuletzt gelöscht“ (`GET /api/trash`); `trashId` ist der Ordnername in `books/.trash/`. */
export const TrashEntrySchema = z.object({
  trashId: z.string(),
  id: z.string(),
  tripId: z.string(),
  title: z.string(),
  pageCount: z.number().int(),
  deletedAt: z.string(),
});
export type TrashEntry = z.infer<typeof TrashEntrySchema>;

/** Anfrage für `POST /api/books`. */
export const CreateBookRequestSchema = z.object({
  tripId: z.string().min(1),
  formatId: FormatIdSchema.optional(),
  paper: z.string().min(1).optional(),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  accent: HexColorSchema.optional(),
});
export type CreateBookRequest = z.infer<typeof CreateBookRequestSchema>;

export const BackupInfoSchema = z.object({ file: z.string(), createdAt: z.string(), size: z.number().int() });
export type BackupInfo = z.infer<typeof BackupInfoSchema>;

export class BookSchemaError extends Error {
  constructor(
    message: string,
    readonly issues: unknown = undefined,
  ) {
    super(message);
    this.name = 'BookSchemaError';
  }
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migrationen von Version n auf n + 1. Index 0 hebt Version 1 auf 2 usw.
 * Noch leer: Es gibt nur Schema-Version 1.
 */
const MIGRATIONS: Migration[] = [];

/** Liest ein gespeichertes Buch, hebt es auf die aktuelle Schema-Version und validiert es. */
export function migrateBook(raw: unknown): Book {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BookSchemaError('book.json ist kein Objekt');
  }
  let doc = raw as Record<string, unknown>;
  let version = doc.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new BookSchemaError(`Ungültige schemaVersion: ${String(version)}`);
  }
  if (version > BOOK_SCHEMA_VERSION) {
    throw new BookSchemaError(`schemaVersion ${version} ist neuer als diese App (${BOOK_SCHEMA_VERSION})`);
  }
  while (version < BOOK_SCHEMA_VERSION) {
    const step = MIGRATIONS[version - 1];
    if (!step) throw new BookSchemaError(`Keine Migration für schemaVersion ${version}`);
    doc = { ...step(doc), schemaVersion: version + 1 };
    version++;
  }
  const result = BookSchema.safeParse(doc);
  if (!result.success) throw new BookSchemaError('book.json entspricht nicht dem Schema', result.error.issues);
  return result.data;
}

export const DEFAULT_ACCENT = '#2f6f8f';

export type NewBookInput = {
  id: string;
  trip: { id: string; title: string; travelers: string[]; entries: { id: string }[]; dataHash: string };
  formatId?: FormatId;
  paper?: string;
  title?: string;
  subtitle?: string;
  accent?: string;
  now?: Date;
};

/**
 * Neues Buch mit Standardwerten: alle Einträge eingeschlossen, Gewicht „normal“, noch ohne Seiten.
 * Die Seiten erzeugt das Auto-Layout (Phase 3).
 */
export function createBook(input: NewBookInput): Book {
  const formatId = input.formatId ?? 'epubli-quadrat-205';
  const title = input.title ?? input.trip.title;
  const entries: Book['entries'] = {};
  for (const entry of input.trip.entries) {
    entries[entry.id] = { included: true, reviewed: false, weight: 'normal', excludedMedia: [] };
  }
  return BookSchema.parse({
    schemaVersion: BOOK_SCHEMA_VERSION,
    id: input.id,
    tripId: input.trip.id,
    formatId,
    paper: input.paper ?? DEFAULT_PAPER[formatId],
    title,
    subtitle: input.subtitle ?? '',
    theme: { accent: input.accent ?? DEFAULT_ACCENT },
    options: {
      overviewMap: true,
      entryLocator: true,
      statsPage: true,
      chapters: 'none',
      entryHeader: { date: true, place: true, weather: true },
      travelersPage: input.trip.travelers.length > 0,
      pageNumbers: true,
      mapStyle: 'relief',
      mapPhotos: true,
      titlePage: true,
      closingPage: true,
    },
    travelers: input.trip.travelers.map((name) => ({ name })),
    entries,
    media: {},
    pages: [],
    cover: { thumbStrip: true, spineText: title, back: { kind: 'map', text: '' } },
    generated: { at: (input.now ?? new Date()).toISOString(), dataHash: input.trip.dataHash },
  } satisfies Book);
}
