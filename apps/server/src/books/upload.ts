// Hochgeladene Profilbilder der Reisenden (`POST /api/books/:id/assets`). Der Upload wird nie
// so gespeichert, wie er ankommt: sharp dekodiert ihn (Größen- und Pixelgrenze), dreht nach EXIF,
// schneidet quadratisch zu und schreibt ein deckendes JPEG ohne Metadaten.

import { createHash } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';

export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const UPLOAD_MAX_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const MIN_SIDE = 64;
const AVATAR_PX = 800;

export class UploadError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Kleinbuchstaben, Ziffern und Bindestriche (für Dateinamen). */
export function slugName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'person'
  );
}

/**
 * Prüft einen Upload und liefert das Profilbild als quadratisches, deckendes JPEG samt
 * Dateinamen `reisende-<name>-<hash>.jpg` (Hash: neuer Name je Bild, kein veralteter Cache).
 */
export async function prepareAvatar(
  data: Buffer,
  contentType: string | undefined,
  traveler: string,
): Promise<{ file: string; jpeg: Buffer }> {
  const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!(UPLOAD_TYPES as readonly string[]).includes(type)) {
    throw new UploadError('Nur JPEG, PNG oder WebP', 415);
  }
  if (data.length === 0) throw new UploadError('Leere Datei');
  if (data.length > UPLOAD_MAX_BYTES) throw new UploadError('Datei zu groß (höchstens 15 MB)', 413);
  let meta: Metadata;
  try {
    meta = await sharp(data, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new UploadError('Kein lesbares Bild');
  }
  const format = meta.format === 'jpeg' ? 'image/jpeg' : meta.format === 'png' ? 'image/png' : `image/${meta.format}`;
  if (format !== type) throw new UploadError('Dateiinhalt passt nicht zum angegebenen Typ', 415);
  if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_SIDE) {
    throw new UploadError(`Bild zu klein (mindestens ${MIN_SIDE} px)`);
  }
  let jpeg: Buffer;
  try {
    jpeg = await sharp(data, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(AVATAR_PX, AVATAR_PX, { fit: 'cover', position: 'attention' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new UploadError('Kein lesbares Bild');
  }
  const hash = createHash('sha256').update(jpeg).digest('hex').slice(0, 8);
  return { file: `reisende-${slugName(traveler)}-${hash}.jpg`, jpeg };
}
