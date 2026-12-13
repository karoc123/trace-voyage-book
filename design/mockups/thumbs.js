// Skalierte Live-Miniaturen der Buchseiten (Übersicht und Editor-Mockups, nur Bildschirm).
//
//   <div class="thumb" data-src="pages/07-eintrag.html" data-w="410" data-h="205" data-cx="205" data-cw="205"></div>
//
// data-w/data-h: Größe der Seitenansicht in mm (Seite 205×205, Doppelseite 410×205, Cover 460×241),
// data-cx/data-cw: sichtbarer Ausschnitt in mm (z. B. nur die rechte Seite einer Doppelseite).
// Die Parameter ?accent= und ?guides= werden an die Seiten durchgereicht.

(function () {
  const MM = 96 / 25.4;
  const params = new URLSearchParams(location.search);
  const pass = new URLSearchParams();
  for (const key of ['accent', 'guides']) {
    const value = params.get(key);
    if (value) pass.set(key, value);
  }
  const suffix = pass.toString() ? `?${pass}` : '';

  const thumbs = [...document.querySelectorAll('.thumb[data-src]')];
  for (const t of thumbs) {
    const w = Number(t.dataset.w || 205) * MM;
    const h = Number(t.dataset.h || 205) * MM;
    const cx = Number(t.dataset.cx || 0) * MM;
    const cw = Number(t.dataset.cw || t.dataset.w || 205) * MM;
    const frame = document.createElement('iframe');
    frame.src = t.dataset.src + suffix;
    frame.title = t.dataset.title || '';
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('tabindex', '-1');
    frame.setAttribute('loading', 'eager');
    Object.assign(frame.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${w}px`,
      height: `${h}px`,
      border: '0',
      transformOrigin: '0 0',
      pointerEvents: 'none',
    });
    t.style.position = t.style.position || 'relative';
    t.style.overflow = 'hidden';
    t.prepend(frame);
    const fit = () => {
      const s = t.clientWidth / cw;
      frame.style.transform = `scale(${s}) translateX(${-cx}px)`;
      t.style.height = `${h * s}px`;
      t.style.setProperty('--mm', `${MM * s}px`);
    };
    fit();
    new ResizeObserver(fit).observe(t);
  }
})();
