import { describe, expect, it } from 'vitest';
import { BookSchema, BookSchemaError, createBook, migrateBook, type Book } from './book.ts';
import { createId, isValidId } from './ids.ts';

const trip = {
  id: 'testreise',
  title: 'Testreise',
  travelers: ['Erika Muster'],
  entries: [{ id: '2025-01-01-a' }, { id: '2025-01-02-b' }],
  dataHash: 'abc',
};

describe('createId', () => {
  it('liefert gültige, unterschiedliche IDs', () => {
    const ids = new Set(Array.from({ length: 200 }, () => createId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(isValidId(id)).toBe(true);
  });

  it('weist Pfadbestandteile zurück', () => {
    expect(isValidId('../etc')).toBe(false);
    expect(isValidId('abc/def')).toBe(false);
    expect(isValidId('')).toBe(false);
  });
});

describe('createBook', () => {
  it('erzeugt ein gültiges Buch mit Standardwerten', () => {
    const book = createBook({ id: createId(), trip, now: new Date('2026-01-01T00:00:00Z') });
    expect(BookSchema.parse(book)).toEqual(book);
    expect(book).toMatchObject({
      schemaVersion: 1,
      tripId: 'testreise',
      formatId: 'epubli-quadrat-205',
      paper: '170g',
      title: 'Testreise',
      travelers: [{ name: 'Erika Muster' }],
      pages: [],
      generated: { at: '2026-01-01T00:00:00.000Z', dataHash: 'abc' },
    });
    expect(book.options.travelersPage).toBe(true);
    expect(Object.keys(book.entries)).toEqual(['2025-01-01-a', '2025-01-02-b']);
    expect(book.entries['2025-01-01-a']).toEqual({
      included: true,
      reviewed: false,
      weight: 'normal',
      excludedMedia: [],
    });
  });

  it('nimmt Format, Papier und Akzentfarbe an', () => {
    const book = createBook({ id: createId(), trip, formatId: 'epubli-bildband-300x294', accent: '#112233' });
    expect(book.paper).toBe('250g');
    expect(book.theme.accent).toBe('#112233');
  });
});

describe('migrateBook', () => {
  const book: Book = createBook({ id: createId(), trip });

  it('liest ein gültiges Buch der aktuellen Version', () => {
    expect(migrateBook(JSON.parse(JSON.stringify(book)))).toEqual(book);
  });

  it('weist fehlende oder zu neue Versionen ab', () => {
    expect(() => migrateBook({ ...book, schemaVersion: undefined })).toThrow(BookSchemaError);
    expect(() => migrateBook({ ...book, schemaVersion: 99 })).toThrow(/neuer/);
    expect(() => migrateBook(null)).toThrow(BookSchemaError);
  });

  it('weist ungültige Inhalte ab', () => {
    expect(() => migrateBook({ ...book, theme: { accent: 'rgba(0,0,0,0.5)' } })).toThrow(BookSchemaError);
    expect(() =>
      migrateBook({
        ...book,
        pages: [{ id: 'p1', kind: 'entry', layoutId: 'x', manual: false, slots: { a: { type: 'video' } } }],
      }),
    ).toThrow(BookSchemaError);
  });

  it('akzeptiert alle Slot-Typen', () => {
    const withPages = {
      ...book,
      pages: [
        {
          id: 'p1',
          kind: 'entry',
          entryId: '2025-01-01-a',
          layoutId: 'text-top-2',
          manual: false,
          slots: {
            head: { type: 'entryHeader' },
            text: { type: 'text', part: 0 },
            a: { type: 'image', media: '2025-01-01-a/img.jpg', zoom: 1, offset: { x: 0, y: 0 } },
            m: { type: 'map', asset: 'map-1.png' },
            e: { type: 'empty' },
          },
        },
      ],
    };
    expect(migrateBook(withPages).pages).toHaveLength(1);
  });
});
