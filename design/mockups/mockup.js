// Laufzeit der Design-Mockups (nur Bildschirm, nicht Teil des Druckpfads).
//
// URL-Parameter:
//   ?accent=petrol | ?accent=127281   Akzentfarbe (Preset-Name oder Hex ohne #)
//   ?guides=1                         Beschnitt, Sicherheitszone, Bund, dpi-Plaketten, Barcode-Zone
//
// Bausteine:
//   <div class="map" data-map="uebersicht">       Karte aus assets/map/karten.js
//   <div class="land" data-land="si" data-dots="x,y;…" data-now="x,y">  Silhouette, Punkte in 0–100
//   <i data-icon="sun"></i>                        Strich-Icon (Wetter, Kennzahlen)
//   <div class="sheet" data-layout="left|right|spread" data-barcode="x,y,w,h">  Hilfslinien

(function () {
  const PRESETS = {
    zinnober: '#e0502b',
    petrol: '#127281',
    safran: '#e69a12',
    tanne: '#2f7a4d',
    beere: '#b0306a',
  };
  const params = new URLSearchParams(location.search);
  const accent = params.get('accent');
  if (accent) {
    const value = PRESETS[accent] || (/^[0-9a-f]{6}$/i.test(accent) ? `#${accent}` : null);
    if (value) document.documentElement.style.setProperty('--tvb-accent', value);
  }
  const guides = params.get('guides') === '1';
  if (guides) document.body.classList.add('guides');

  const ICONS = {
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>',
    'cloud-sun':
      '<path d="M8.5 4.2v1.6M3.6 9.1h1.6M5 5.6l1.1 1.1M12 5.6l-1.1 1.1"/><path d="M5.6 11.2a3.2 3.2 0 0 1 5.9-2"/><path d="M7.5 19.5h10a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.6 1.3 3 3 0 0 0-.8 5.9z"/>',
    cloud: '<path d="M6.5 18.5h11a4 4 0 0 0 .5-8 5.6 5.6 0 0 0-10.8 1.5 3.3 3.3 0 0 0-.7 6.5z"/>',
    rain: '<path d="M6.5 14.5h11a4 4 0 0 0 .5-8 5.6 5.6 0 0 0-10.8 1.5 3.3 3.3 0 0 0-.7 6.5z"/><path d="M8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>',
    thermo: '<path d="M10 4.5a2 2 0 0 1 4 0v9.3a4 4 0 1 1-4 0z"/><path d="M12 10v6"/>',
    route:
      '<circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="5.5" r="2"/><path d="M7.5 18.5h7a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7h7"/>',
    mountain: '<path d="M2.5 19.5 9 8l3.5 6 2.5-3.5 6.5 9z"/><path d="M7.2 11.2 9 13l1.6-1.8"/>',
    camera:
      '<rect x="3" y="7" width="18" height="12.5" rx="2"/><circle cx="12" cy="13.2" r="3.6"/><path d="M8.5 7l1.5-2.5h4L15.5 7"/>',
    pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    ferry: '<path d="M3 15.5h18l-2.5 4h-13z"/><path d="M6 15.5V11h12v4.5M9 11V7.5h5V11"/>',
    car: '<path d="M4 16.5v-4l2-5h12l2 5v4z"/><circle cx="8" cy="16.5" r="1.8"/><circle cx="16" cy="16.5" r="1.8"/>',
    foot: '<circle cx="13" cy="4.5" r="1.8"/><path d="M11 21l2-6-2.5-3 1-4.5 3 2.5 2.5 1M10.5 8 7.5 10l-1 3.5M13 15l2.5 6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  };
  for (const el of document.querySelectorAll('[data-icon]')) {
    const d = ICONS[el.dataset.icon];
    if (d) el.outerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  }

  const karten = window.TVB_KARTEN || {};
  for (const el of document.querySelectorAll('[data-map]')) {
    const svg = karten[el.dataset.map];
    if (svg) el.insertAdjacentHTML('afterbegin', svg);
  }

  const laender = window.TVB_LAENDER || {};
  for (const el of document.querySelectorAll('[data-land]')) {
    const d = laender[el.dataset.land];
    if (!d) continue;
    const pts = (s) =>
      (s || '')
        .split(';')
        .filter(Boolean)
        .map((p) => p.split(',').map(Number));
    // Punktgröße konstant in mm halten, egal wie groß die Silhouette gesetzt ist.
    const k = Math.min(1, 26 / (el.getBoundingClientRect().width / (96 / 25.4) || 26));
    const past = pts(el.dataset.dots)
      .map(([x, y]) => `<circle class="dot past" cx="${x}" cy="${y}" r="${2.2 * k}"/>`)
      .join('');
    const now = pts(el.dataset.now)
      .map(
        ([x, y]) =>
          `<circle class="dot halo" cx="${x}" cy="${y}" r="${7.5 * k}" style="stroke-width:${0.8 * k}"/><circle class="dot" cx="${x}" cy="${y}" r="${3.6 * k}" style="stroke-width:${1.6 * k}"/>`,
      )
      .join('');
    el.innerHTML = `<svg viewBox="-3 -3 106 106" preserveAspectRatio="xMidYMid meet"><path class="shape" d="${d}"/>${past}${now}</svg>`;
  }

  if (!guides) return;

  const MM = 96 / 25.4;
  const box = (cls, x, y, w, h, text) => {
    const el = document.createElement('div');
    el.className = cls;
    Object.assign(el.style, { left: `${x}mm`, top: `${y}mm`, width: `${w}mm`, height: `${h}mm` });
    if (text) el.textContent = text;
    return el;
  };

  for (const sheet of document.querySelectorAll('.sheet[data-layout]')) {
    const layer = document.createElement('div');
    layer.className = 'guide-layer';
    const layout = sheet.dataset.layout;
    if (layout === 'spread') {
      layer.append(box('guide-trim', 3, 3, 410, 205));
      layer.append(box('guide-safe', 15, 15, 175, 179));
      layer.append(box('guide-safe', 226, 15, 175, 179));
      const fold = box('guide-fold', 208, 0, 0, 211);
      layer.append(fold);
      layer.append(box('guide-gutterzone', 187.5, 0, 41, 211));
      layer.append(box('guide-label', 189, 196, 0, 0, 'Bund ±10 %'));
      layer.lastChild.style.width = 'auto';
      layer.lastChild.style.height = 'auto';
    } else if (layout === 'left' || layout === 'right') {
      layer.append(box('guide-trim', 3, 3, 205, 205));
      layer.append(box('guide-safe', layout === 'left' ? 15 : 21, 15, 175, 179));
    }
    if (sheet.dataset.barcode) {
      const [x, y, w, h] = sheet.dataset.barcode.split(',').map(Number);
      layer.append(box('guide-barcode', x, y, w, h, 'Barcode-Zone'));
    }
    sheet.append(layer);

    // dpi-Plaketten: effektive Auflösung jedes Bildes bei „cover“-Einpassung.
    const origin = sheet.getBoundingClientRect();
    const seen = new Set();
    for (const img of sheet.querySelectorAll('.img > img, .mosaic .cell > img')) {
      const cell = img.parentElement;
      const key = img.dataset.group || cell;
      const done = () => {
        const r = cell.getBoundingClientRect();
        const ir = img.getBoundingClientRect();
        const wIn = Math.max(r.width, ir.width) / 96;
        const hIn = r.height / 96;
        const dpi = Math.round(Math.min(img.naturalWidth / wIn, img.naturalHeight / hIn));
        if (seen.has(key)) return;
        seen.add(key);
        const badge = document.createElement('div');
        badge.className = `guide-dpi${dpi < 100 ? ' bad' : dpi < 150 ? ' warn' : ''}`;
        badge.textContent = `${dpi} dpi`;
        badge.style.left = `${(r.left - origin.left) / MM + 2}mm`;
        badge.style.top = `${(r.top - origin.top) / MM + 2}mm`;
        layer.append(badge);
      };
      if (img.complete && img.naturalWidth) done();
      else img.addEventListener('load', done, { once: true });
    }
  }
})();
