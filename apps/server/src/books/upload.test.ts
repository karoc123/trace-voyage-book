import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { prepareAvatar, slugName, UploadError } from './upload.ts';

// Synthetische Testbilder (Farbflächen), keine echten Fotos.
const image = (w: number, h: number, format: 'png' | 'jpeg' | 'webp', alpha = false) =>
  sharp({
    create: { width: w, height: h, channels: alpha ? 4 : 3, background: alpha ? { r: 200, g: 40, b: 40, alpha: 0.4 } : '#3c6e8a' },
  })
    .toFormat(format)
    .toBuffer();

describe('Profilbild-Upload', () => {
  it('macht aus PNG mit Alpha ein quadratisches, deckendes JPEG ohne Metadaten', async () => {
    const { file, jpeg } = await prepareAvatar(await image(900, 600, 'png', true), 'image/png', 'Erika Müßig');
    expect(file).toMatch(/^reisende-erika-mussig-[0-9a-f]{8}\.jpg$/);
    const meta = await sharp(jpeg).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 800, height: 800, hasAlpha: false, channels: 3 });
    expect(meta.exif).toBeUndefined();
  });

  it('nimmt JPEG und WebP an', async () => {
    await expect(prepareAvatar(await image(300, 400, 'jpeg'), 'image/jpeg', 'A')).resolves.toBeDefined();
    await expect(prepareAvatar(await image(300, 400, 'webp'), 'image/webp; q=1', 'A')).resolves.toBeDefined();
  });

  it('lehnt falsche Typen, falsche Inhalte, kaputte und zu kleine Bilder ab', async () => {
    const png = await image(300, 300, 'png');
    const reject = (data: Buffer, type: string | undefined) =>
      prepareAvatar(data, type, 'A').then(
        () => null,
        (err: unknown) => (err instanceof UploadError ? err.status : -1),
      );
    expect(await reject(png, 'image/svg+xml')).toBe(415);
    expect(await reject(png, undefined)).toBe(415);
    expect(await reject(png, 'image/jpeg')).toBe(415);
    expect(await reject(Buffer.from('kein Bild'), 'image/png')).toBe(400);
    expect(await reject(Buffer.alloc(0), 'image/png')).toBe(400);
    expect(await reject(await image(40, 300, 'png'), 'image/png')).toBe(400);
  });

  it('bildet sichere Dateinamen', () => {
    expect(slugName('../../etc/passwd')).toBe('etc-passwd');
    expect(slugName('Zoë & Jürgen')).toBe('zoe-jurgen');
    expect(slugName('???')).toBe('person');
  });
});
