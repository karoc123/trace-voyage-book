import { customAlphabet } from 'nanoid';

// Ohne HTTPS gibt es kein crypto.randomUUID() (PLAN.md 2.3). nanoid nutzt crypto.getRandomValues,
// das auch außerhalb eines secure context verfügbar ist.
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const generate = customAlphabet(ALPHABET, 12);

/** Kurze, URL- und dateisystemtaugliche ID (12 Zeichen a–z0–9, ca. 62 Bit). */
export function createId(): string {
  return generate();
}

/** Muster für IDs aus {@link createId}; schützt u. a. Pfade unter `books/` vor Traversal. */
export const ID_PATTERN = /^[0-9a-z]{6,32}$/;

export function isValidId(value: string): boolean {
  return ID_PATTERN.test(value);
}
