// Kennzahlen für „Die Reise in Zahlen“ und Kapitelseiten (PLAN.md 7.3 Nr. 4): Kilometer und
// Wetter je Reisetag, Anteile der Verkehrsmittel, Tage je Land, Temperaturverlauf. Reine
// Funktionen über `TripDetail`, damit Server, Druck und Editor dasselbe rechnen.

import { entrySpan, tripDateRange, tripDayCount } from './tripFacts.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const DAY_MS = 86_400_000;

/** Verkehrsmittel mit eigener Farbe und Linienart (Tokens `transport-*`). */
export const TRANSPORT_MODES = ['car', 'train', 'bus', 'ferry', 'bike', 'foot', 'plane', 'other'] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

export const TRANSPORT_LABELS: Record<TransportMode, string> = {
  car: 'Auto',
  train: 'Bahn',
  bus: 'Bus',
  ferry: 'Fähre',
  bike: 'Fahrrad',
  foot: 'Zu Fuß',
  plane: 'Flugzeug',
  other: 'Sonstiges',
};

const TRANSPORT_ALIASES: [RegExp, TransportMode][] = [
  [/^(car|auto|drive|driving|van|camper|wohnmobil|motorbike|motorcycle|moto)/i, 'car'],
  [/^(train|rail|bahn|zug|tram)/i, 'train'],
  [/^(bus|coach)/i, 'bus'],
  [/^(ferry|boat|ship|f(ä|ae)hre|schiff)/i, 'ferry'],
  [/^(bike|bicycle|cycling|fahrrad|rad)/i, 'bike'],
  [/^(walk|walking|foot|hike|hiking|zu fu|wandern|running)/i, 'foot'],
  [/^(plane|flight|fly|flug|air)/i, 'plane'],
];

/** Normiert eine Verkehrsmittelangabe aus Route oder `meta.json`. */
export function normalizeTransport(raw: unknown): TransportMode {
  if (typeof raw !== 'string' || !raw.trim()) return 'car';
  for (const [re, mode] of TRANSPORT_ALIASES) if (re.test(raw.trim())) return mode;
  return 'other';
}

// ---------------------------------------------------------------------------------------------
// Route

export type LonLat = [number, number];
export type RouteSegment = { mode: TransportMode; points: LonLat[]; explicit: boolean };

/** Linien der Route mit Verkehrsmittel (`properties.transport|mode`); ohne Route: Etappenorte. */
export function routeSegments(trip: TripDetail): RouteSegment[] {
  const out: RouteSegment[] = [];
  for (const f of trip.route?.features ?? []) {
    const g = f.geometry as { type: string; coordinates?: unknown } | null;
    if (!g) continue;
    const raw = f.properties?.transport ?? f.properties?.mode ?? f.properties?.transport_mode;
    const mode = normalizeTransport(raw);
    const explicit = typeof raw === 'string' && raw.trim() !== '';
    const lines =
      g.type === 'LineString'
        ? [g.coordinates as LonLat[]]
        : g.type === 'MultiLineString'
          ? (g.coordinates as LonLat[][])
          : [];
    for (const l of lines) if (Array.isArray(l) && l.length > 1) out.push({ mode, points: l, explicit });
  }
  if (out.length === 0) {
    const pts = trip.entries.flatMap((e) => (e.location ? [[e.location.lon, e.location.lat] as LonLat] : []));
    if (pts.length > 1) out.push({ mode: 'car', points: pts, explicit: false });
  }
  return out;
}

/** Großkreisentfernung in km. */
export function haversineKm(a: LonLat, b: LonLat): number {
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lineLengthKm(points: LonLat[]): number {
  let km = 0;
  for (let i = 1; i < points.length; i++) km += haversineKm(points[i - 1]!, points[i]!);
  return km;
}

// ---------------------------------------------------------------------------------------------
// Verkehrsmittel

export type TransportShare = { mode: TransportMode; km: number; share: number };

/**
 * Anteile der Verkehrsmittel: aus `meta.json` (`distance_by_transport_km`), sonst aus der Länge der
 * Routenlinien mit ausdrücklicher Angabe. Leer, wenn es keine Angaben gibt (dann zeigt die
 * Statistik nichts dazu, statt „100 % Auto“ zu behaupten).
 */
export function transportShares(trip: TripDetail): TransportShare[] {
  const km = new Map<TransportMode, number>();
  const given = trip.stats.distanceByTransportKm;
  if (given && Object.keys(given).length > 0) {
    for (const [k, v] of Object.entries(given)) {
      if (!(v > 0)) continue;
      const m = normalizeTransport(k);
      km.set(m, (km.get(m) ?? 0) + v);
    }
  } else {
    for (const s of routeSegments(trip)) {
      if (!s.explicit) continue;
      km.set(s.mode, (km.get(s.mode) ?? 0) + lineLengthKm(s.points));
    }
  }
  const total = [...km.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return [...km.entries()].map(([mode, v]) => ({ mode, km: v, share: v / total })).sort((a, b) => b.km - a.km);
}

// ---------------------------------------------------------------------------------------------
// Reisetage

export type DayStat = {
  /** 1-basiert. */
  day: number;
  date: string;
  km: number;
  /** Eintrag, der an diesem Tag beginnt oder ihn abdeckt. */
  entryId?: string;
  /** Beginnt an diesem Tag ein Eintrag? */
  starts: boolean;
  country?: string;
  temperatureC?: number;
  weather?: string;
};

const isoOf = (dayNo: number) => new Date(dayNo * DAY_MS).toISOString().slice(0, 10);
const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

/**
 * Ein Datensatz je Reisetag (Kilometer aus `meta.json`, sonst aus der Route geschätzt; Wetter und
 * Land aus dem abdeckenden Eintrag).
 */
export function tripDays(trip: TripDetail, entries: TripEntry[] = trip.entries): DayStat[] {
  const total = tripDayCount(trip);
  const { start } = tripDateRange(trip);
  if (total <= 0 || !start || total > 400) return [];
  const s0 = dayNo(start);
  const days: DayStat[] = Array.from({ length: total }, (_, i) => ({
    day: i + 1,
    date: isoOf(s0 + i),
    km: trip.stats.distanceByDayKm?.[isoOf(s0 + i)] ?? 0,
    starts: false,
  }));
  for (const e of entries) {
    const span = entrySpan(trip, e);
    if (!span) continue;
    const a = dayNo(span.start) - s0;
    const b = dayNo(span.end) - s0;
    for (let i = Math.max(0, a); i <= Math.min(total - 1, b); i++) {
      const d = days[i]!;
      if (d.entryId && i !== a) continue;
      d.entryId = e.id;
      if (i === a) d.starts = true;
      if (e.country) d.country = e.country;
      if (i === a) {
        if (e.temperatureC !== undefined) d.temperatureC = e.temperatureC;
        if (e.weather) d.weather = e.weather;
      }
    }
  }
  if (!trip.stats.distanceByDayKm) estimateDayKm(trip, entries, days, s0);
  // Land an Tagen ohne Eintrag: vom Vortag übernehmen
  let last = entries.find((e) => e.country)?.country;
  for (const d of days) {
    if (d.country) last = d.country;
    else if (last) d.country = last;
  }
  return days;
}

/**
 * Ohne `distance_by_day_km` aus `meta.json`: jede Routenlinie zählt für den Tag des Eintrags, an
 * dessen Ort sie endet (Ankunft); ohne Route die Luftlinie zwischen aufeinanderfolgenden Orten.
 */
function estimateDayKm(trip: TripDetail, entries: TripEntry[], days: DayStat[], s0: number) {
  const stops = entries.flatMap((e) => {
    const span = e.location ? entrySpan(trip, e) : undefined;
    return span && e.location ? [{ at: [e.location.lon, e.location.lat] as LonLat, day: dayNo(span.start) - s0 }] : [];
  });
  if (stops.length < 2) return;
  const lines = (trip.route?.features.length ? routeSegments(trip) : []).map((r) => r.points);
  if (lines.length === 0) for (let i = 1; i < stops.length; i++) lines.push([stops[i - 1]!.at, stops[i]!.at]);
  for (const line of lines) {
    const end = line[line.length - 1]!;
    let best = stops[0]!;
    for (const st of stops) if (haversineKm(st.at, end) < haversineKm(best.at, end)) best = st;
    if (haversineKm(best.at, end) > 50) continue;
    const d = days[best.day];
    if (d) d.km += lineLengthKm(line);
  }
}

export type CountryDays = { country: string; days: number };

/** Tage je Land in Reihenfolge des ersten Besuchs. */
export function countryDays(days: DayStat[]): CountryDays[] {
  const out: CountryDays[] = [];
  for (const d of days) {
    if (!d.country) continue;
    const c = out.find((x) => x.country === d.country);
    if (c) c.days++;
    else out.push({ country: d.country, days: 1 });
  }
  return out;
}

export type TemperaturePoint = { day: number; c: number };

/** Temperaturverlauf (nur Tage mit Angabe); weniger als zwei Punkte = keine Kurve. */
export function temperatureSeries(days: DayStat[]): TemperaturePoint[] {
  return days.flatMap((d) => (d.temperatureC === undefined ? [] : [{ day: d.day, c: d.temperatureC }]));
}

export type TripNumbers = {
  days: DayStat[];
  totalKm?: number;
  avgKmPerTravelDay?: number;
  longestDay?: DayStat;
  transport: TransportShare[];
  countries: CountryDays[];
  temperature: TemperaturePoint[];
};

/** Alles für die Statistikseite auf einmal. */
export function tripNumbers(trip: TripDetail): TripNumbers {
  const days = tripDays(trip);
  const driving = days.filter((d) => d.km >= 1);
  const totalKm = trip.stats.distanceKm ?? (driving.length ? driving.reduce((s, d) => s + d.km, 0) : undefined);
  const longest = driving.reduce<DayStat | undefined>((m, d) => (!m || d.km > m.km ? d : m), undefined);
  return {
    days,
    ...(totalKm !== undefined ? { totalKm } : {}),
    ...(driving.length && totalKm !== undefined ? { avgKmPerTravelDay: totalKm / driving.length } : {}),
    ...(longest ? { longestDay: longest } : {}),
    transport: transportShares(trip),
    countries: countryDays(days),
    temperature: temperatureSeries(days),
  };
}
