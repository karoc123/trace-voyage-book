// Laufzeit der Editor-Mockups (nur Bildschirm): Akzentfarbe aus ?accent= und UI-Icons.
//
//   <i class="ui-icon" data-ui="undo"></i>   → Strich-Icon (24er Raster, currentColor)

(function () {
  const PRESETS = {
    zinnober: '#e0502b',
    petrol: '#127281',
    safran: '#e69a12',
    tanne: '#2f7a4d',
    beere: '#b0306a',
  };
  const accent = new URLSearchParams(location.search).get('accent');
  if (accent) {
    const value = PRESETS[accent] || (/^[0-9a-f]{6}$/i.test(accent) ? `#${accent}` : null);
    if (value) document.documentElement.style.setProperty('--tvb-accent', value);
  }

  const UI = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12"/>',
    redo: '<path d="M15 7l4.5 4.5L15 16"/><path d="M19 11.5H9.5a5 5 0 0 0 0 10H12"/>',
    export: '<path d="M12 15V3.5"/><path d="M7.5 8L12 3.5 16.5 8"/><path d="M5 13v6.5h14V13"/>',
    warn: '<path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5"/><path d="M12 17.3v.2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    more: '<circle cx="5.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.5" cy="12" r="1"/>',
    pages: '<rect x="3.5" y="5" width="8" height="14" rx="1"/><rect x="12.5" y="5" width="8" height="14" rx="1"/>',
    single: '<rect x="6.5" y="4" width="11" height="16" rx="1"/>',
    cover: '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M12 6v12"/>',
    layout: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 11h16M11 11v9"/>',
    image:
      '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/>',
    text: '<path d="M5 6h14M5 10h14M5 14h9M5 18h11"/>',
    page: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14.5 3.5V8H19"/>',
    sync: '<path d="M19.5 9A8 8 0 0 0 5 7.5"/><path d="M4.5 15A8 8 0 0 0 19 16.5"/><path d="M5 3.5v4h4M19 20.5v-4h-4"/>',
    swap: '<path d="M7 4l-3 3 3 3"/><path d="M4 7h12"/><path d="M17 14l3 3-3 3"/><path d="M20 17H8"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    restore: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4v4h4"/>',
    trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/>',
    crop: '<path d="M7 3v14h14"/><path d="M3 7h14v14"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4.5h12l-2.5 4 2.5 4H5"/>',
    jump: '<path d="M5 12h13"/><path d="M13 6.5l5.5 5.5-5.5 5.5"/>',
  };
  for (const el of document.querySelectorAll('[data-ui]')) {
    const path = UI[el.dataset.ui];
    if (path) el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  }
})();
