import { parse } from 'smol-toml';

export type FrontMatter = {
  meta: Record<string, unknown>;
  body: string;
  /** true, wenn ein `+++`-Block vorhanden war, aber kein gültiges TOML enthielt. */
  invalid: boolean;
};

const FRONTMATTER_RE = /^\uFEFF?\+\+\+[ \t]*\r?\n([\s\S]*?)\r?\n\+\+\+[ \t]*(?:\r?\n|$)([\s\S]*)$/;

/** Trennt TOML-Frontmatter (`+++ … +++`, wie TraceVoyage es schreibt) vom Markdown-Text. */
export function splitFrontMatter(text: string): FrontMatter {
  const m = FRONTMATTER_RE.exec(text);
  if (!m) return { meta: {}, body: text.replace(/^\uFEFF/, '').trim(), invalid: false };
  const body = (m[2] ?? '').trim();
  try {
    return { meta: parse(m[1] ?? '') as Record<string, unknown>, body, invalid: false };
  } catch {
    return { meta: {}, body, invalid: true };
  }
}

// --- Werte aus TOML robust lesen -------------------------------------------------------------

export function asString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/** ISO-Datum `YYYY-MM-DD` aus einem TOML-Datum oder einer Zeichenkette. */
export function asDate(value: unknown): string | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string') {
    const m = /^\s*(\d{4}-\d{2}-\d{2})/.exec(value);
    return m?.[1];
  }
  return undefined;
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['true', 'yes', 'ja', '1', 'on'].includes(value.trim().toLowerCase());
  return false;
}

export function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(asString).filter((s): s is string => s !== undefined);
  const s = asString(value);
  return s
    ? s
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
}
