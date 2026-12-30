// sidalog map view: List / Map toggle, "Near me", and a "Nearest" sort.
// Uses Leaflet with free CARTO/OpenStreetMap tiles (no Google Maps key or billing needed).
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LV = '1.9.4', CV = '1.5.3';
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
  let mode = 'list', map = null, layer = null, meMarker = null, meCircle = null, loading = null, lastKey = '';

  // ---- distance helpers (shared with the list) ----
  const km = (a, b, c, d) => {
    const R = 6371, t = x => x * Math.PI / 180;
    const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  window.__distOf = p => (window.__me && p.lat != null) ? km(window.__me.lat, window.__me.lng, p.lat, p.lng) : null;
  window.__fmtDist = d => d == null ? '' : d < 1 ? `${Math.round(d * 1000 / 10) * 10} m` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km`;

  // ---- styles ----
  const css = document.createElement('style');
  css.textContent = `
  .viewbar{display:flex;align-items:center;gap:8px;margin:0 0 14px}
  .seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--surface)}
  .seg button{border:0;background:none;padding:8px 14px;font:inherit;font-size:.86rem;font-weight:600;color:var(--ink-2);display:inline-flex;align-items:center;gap:6px;cursor:pointer}
  .seg button svg{width:16px;height:16px}
  .seg button[aria-pressed=true]{background:var(--ink);color:var(--surface)}
  .nearbtn{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:8px 12px;font:inherit;font-size:.86rem;font-weight:600;color:var(--ink);display:inline-flex;align-items:center;gap:6px;cursor:pointer}
  .nearbtn svg{width:16px;height:16px}
  .nearbtn[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
  .nearbtn .spin{animation:slspin 1s linear infinite}@keyframes slspin{to{transform:rotate(360deg)}}
  .mapwrap{position:relative;border:1px solid var(--line);border-radius:10px;overflow:hidden;height:calc(100vh - 260px);min-height:360px;background:var(--soft)}
  @media (max-width:860px){.mapwrap{height:calc(100vh - 300px);height:calc(100dvh - 300px)}}
  #slmap{position:absolute;inset:0}
  .mapnote{position:absolute;left:10px;bottom:10px;z-index:500;background:var(--surface);color:var(--ink-2);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:.78rem;box-shadow:0 2px 8px rgba(0,0,0,.08)}
  body.mapmode #grid,body.mapmode #more{display:none!important}
  .slpin{width:16px;height:16px;border-radius:50%;background:var(--accent);border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)}
  .slpin.mi{background:#A3192C}.slpin.fav{background:#D9467A}.slpin.pick{background:#C9871A}
  .slme{width:16px;height:16px;border-radius:50%;background:#2F7BF6;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,123,246,.25)}
  .leaflet-popup-content-wrapper{border-radius:10px!important;font-family:var(--font)!important}
  .leaflet-popup-content{margin:12px 14px!important;min-width:190px}
  .slpop b{display:block;font-size:.95rem;margin-bottom:2px;color:#2A211B}
  .slpop span{display:block;font-size:.8rem;color:#6F6358;margin-bottom:8px}
  .slpop button{border:0;background:#8A4F1C;color:#fff;border-radius:8px;padding:7px 12px;font:inherit;font-size:.82rem;font-weight:700;cursor:pointer}
  .slcl{border-radius:50%;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center;font:800 .8rem var(--font);border:3px solid color-mix(in srgb,var(--accent) 35%,#fff);box-shadow:0 1px 5px rgba(0,0,0,.3)}
  @media (prefers-color-scheme:dark){#slmap .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.9) contrast(.9)}}
  .dist{font-weight:700;color:var(--accent2,var(--accent))}`;
  document.head.append(css);

  // ---- controls ----
  const ICO = {
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
    near: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7.5"/></svg>',
  };
  const bar = document.createElement('div');
  bar.className = 'viewbar';
  bar.innerHTML = `<div class="seg" role="group" aria-label="View"><button type="button" data-view="list" aria-pressed="true">${ICO.list}List</button><button type="button" data-view="map" aria-pressed="false">${ICO.map}Map</button></div>
    <button type="button" class="nearbtn" id="nearBtn" aria-pressed="false">${ICO.near}<span>Near me</span></button>`;
  const wrap = document.createElement('div');
  wrap.className = 'mapwrap'; wrap.hidden = true;
  wrap.innerHTML = '<div id="slmap"></div><div class="mapnote" id="mapnote" hidden></div>';
  const head = $('.results-head'), grid = $('#grid');
  head.parentNode.insertBefore(bar, head.nextSibling);
  grid.parentNode.insertBefore(wrap, grid);

  const sortSel = $('#sort');
  const nearOpt = document.createElement('option');
  nearOpt.value = 'near'; nearOpt.textContent = 'Nearest to me';
  sortSel.append(nearOpt);
  sortSel.addEventListener('change', () => { if (sortSel.value === 'near' && !window.__me) locate(); });

  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-view]');
    if (b) setMode(b.dataset.view);
  });
  $('#nearBtn').addEventListener('click', () => locate(true));

  function setMode(m) {
    mode = m;
    bar.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === m));
    document.body.classList.toggle('mapmode', m === 'map');
    wrap.hidden = m !== 'map';
    try { localStorage.setItem('sl-view', m); } catch (e) {}
    if (m === 'map') ensureMap().then(() => { map.invalidateSize(); draw(true); });
  }

  // ---- Leaflet loading ----
  function addCss(href) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l); }
  function addJs(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); }); }
  function ensureMap() {
    if (map) return Promise.resolve();
    if (!loading) loading = (async () => {
      addCss(`${CDN}leaflet/${LV}/leaflet.min.css`);
      await addJs(`${CDN}leaflet/${LV}/leaflet.min.js`);
      await addJs(`${CDN}leaflet.markercluster/${CV}/leaflet.markercluster.min.js`);
      map = L.map('slmap', { zoomControl: true, attributionControl: true }).setView([1.3, 103.83], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      layer = L.markerClusterGroup({
        showCoverageOnHover: false, maxClusterRadius: 40, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 17,
        iconCreateFunction: c => { const n = c.getChildCount(), sz = n < 10 ? 30 : n < 100 ? 36 : 44;
          return L.divIcon({ className: '', html: `<div class="slcl" style="width:${sz}px;height:${sz}px">${n}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }); },
      });
      map.addLayer(layer);
      map.on('popupopen', e => {
        const b = e.popup.getElement().querySelector('[data-open]');
        if (b) b.onclick = () => { map.closePopup(); window.__openSheet && window.__openSheet(b.dataset.open); };
      });
      if (window.__me) showMe(false);
    })();
    return loading;
  }

  // ---- markers ----
  const BUD = b => b ? '$'.repeat(b) : '';
  function draw(fit) {
    if (!map || mode !== 'map' || !window.__list) return;
    const list = window.__list().filter(p => p.lat != null && p.lng != null);
    const key = list.map(p => p.id).join(',');
    const note = $('#mapnote');
    note.hidden = false;
    note.textContent = `${list.length.toLocaleString()} ${list.length === 1 ? 'place' : 'places'} on the map`;
    if (key === lastKey && !fit) return;
    lastKey = key;
    layer.clearLayers();
    const mk = list.map(p => {
      const mark = window.__markOf ? window.__markOf(p) : {};
      const cls = mark.fav ? 'fav' : p.mi ? 'mi' : (window.__isPick && window.__isPick(p)) ? 'pick' : '';
      const icon = L.divIcon({ className: '', html: `<div class="slpin ${cls}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] });
      const d = window.__distOf(p);
      const meta = [p.s, p.q].filter(Boolean).join(' · ');
      const sub = [p.gr ? `★ ${p.gr}` : '', BUD(p.b), d != null ? window.__fmtDist(d) : (p.a || '')].filter(Boolean).join(' · ');
      return L.marker([p.lat, p.lng], { icon, title: p.n })
        .bindPopup(`<div class="slpop"><b>${esc(p.n)}</b><span>${esc(meta)}</span><span>${esc(sub)}</span><button type="button" data-open="${esc(p.id)}">View details</button></div>`);
    });
    layer.addLayers(mk);
    if (fit) {
      if (window.__me && (sortSel.value === 'near' || $('#nearBtn').getAttribute('aria-pressed') === 'true')) map.setView([window.__me.lat, window.__me.lng], 15);
      else if (mk.length) map.fitBounds(layer.getBounds(), { padding: [30, 30], maxZoom: 16 });
    }
  }
  window.__onRender = () => draw(false);

  // ---- my location ----
  function showMe(fly) {
    if (!map || !window.__me) return;
    const ll = [window.__me.lat, window.__me.lng];
    if (!meMarker) {
      meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="slme"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), zIndexOffset: 1000, interactive: false }).addTo(map);
      meCircle = L.circle(ll, { radius: 1000, color: '#2F7BF6', weight: 1, fillOpacity: 0.06 }).addTo(map);
    } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll); }
    if (fly) map.setView(ll, 15);
  }
  function locate(fromButton) {
    const btn = $('#nearBtn'), label = btn.querySelector('span'), ico = btn.querySelector('svg');
    if (!navigator.geolocation) { alert('Your browser can’t share your location.'); return; }
    label.textContent = 'Finding you…'; ico.classList.add('spin');
    navigator.geolocation.getCurrentPosition(pos => {
      window.__me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      label.textContent = 'Near me'; ico.classList.remove('spin');
      btn.setAttribute('aria-pressed', 'true');
      sortSel.value = 'near';
      sortSel.dispatchEvent(new Event('change', { bubbles: true }));
      window.__rerender && window.__rerender();
      if (mode === 'map') ensureMap().then(() => { showMe(true); draw(false); });
      else if (fromButton) setMode('map');
    }, err => {
      label.textContent = 'Near me'; ico.classList.remove('spin');
      alert(err.code === 1 ? 'Location is turned off for sidalog. Allow location access in your browser settings to see places near you.' : 'Couldn’t find your location just now. Please try again.');
      if (sortSel.value === 'near') { sortSel.value = 'recent'; sortSel.dispatchEvent(new Event('change', { bubbles: true })); }
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  let saved = 'list';
  try { saved = localStorage.getItem('sl-view') || 'list'; } catch (e) {}
  if (saved === 'map') setTimeout(() => setMode('map'), 0);
})();
