/* map.js — carte : cordes (chacune avec son vent), poignées, et zone de plané
   qui tient compte du relief. */
'use strict';

import { dest, distBearing, norm360, fmtM, esc, windUnit } from './geo.js';
import { ropeGeom, ropePilot, toWindow } from './geomrope.js';
import { windK, footprintPoly, reachWithTerrain, legClearance, legMetrics } from './glide.js';
import { state, selRope, glideRope, ropeName, glideWind, addRope, selectRope,
         touch, save } from './store.js';
import * as dem from './dem.js';
import { bus } from './bus.js';

/* ---------- initialisation ---------- */

const BASEMAPS = {
  sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 19, attribution: 'Imagerie © Esri' }),
  osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19, attribution: '© OpenStreetMap' }),
  topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    { maxZoom: 17, attribution: '© OpenTopoMap' }),
};

export const map = L.map('map', {
  center: state.view ? [state.view.lat, state.view.lng] : [46.6, 2.4],
  zoom: state.view ? state.view.zoom : 5,
  zoomControl: false,
  layers: [BASEMAPS[state.ui.basemap] || BASEMAPS.sat],
});
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.layers({ 'Satellite': BASEMAPS.sat, 'Plan': BASEMAPS.osm, 'Topo': BASEMAPS.topo },
  null, { position: 'topright' }).addTo(map);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

map.on('baselayerchange', e => {
  state.ui.basemap = Object.keys(BASEMAPS).find(k => BASEMAPS[k] === e.layer) || 'sat';
  save();
});
map.on('moveend', () => {
  const c = map.getCenter();
  state.view = { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), zoom: map.getZoom() };
  save();
});

const ropesLayer = L.layerGroup().addTo(map);
const glideLayer = L.layerGroup().addTo(map);
const handleLayer = L.layerGroup().addTo(map);

/* ---------- icônes ---------- */

const anchorIcon = sel => L.divIcon({
  className: '', iconSize: [26, 26], iconAnchor: [13, 13],
  html: `<svg width="26" height="26"><circle cx="13" cy="13" r="11" fill="#12201c" stroke="${sel ? '#43ccd6' : '#7f958d'}" stroke-width="2"/>`
      + `<circle cx="13" cy="13" r="3.4" fill="${sel ? '#43ccd6' : '#7f958d'}"/></svg>`,
});
const dotIcon = (color, letter) => L.divIcon({
  className: '', iconSize: [26, 26], iconAnchor: [13, 13],
  html: `<svg width="26" height="26"><circle cx="13" cy="13" r="11" fill="#12201c" stroke="${color}" stroke-width="2"/>`
      + `<text x="13" y="17" text-anchor="middle" fill="${color}" font-size="12" font-weight="700">${letter}</text></svg>`,
});
// iconSize doit être réel : avec [0,0] Leaflet ne donne aucune zone de saisie à
// la poignée, qui devenait impossible à attraper. L'étiquette de hauteur est
// posée en absolu pour ne pas gonfler cette zone.
const pilotIcon = h => L.divIcon({
  className: 'handle', iconSize: [28, 28], iconAnchor: [14, 14],
  html: `<svg width="28" height="28" style="filter:drop-shadow(0 0 3px #000)">`
      + `<circle cx="14" cy="14" r="10" fill="#f2a23d" stroke="#0c1311" stroke-width="2"/></svg>`
      + (h > 0 ? `<div class="handle-cap">${Math.round(h)} m</div>` : ''),
});
const lenIcon = () => L.divIcon({
  className: 'handle', iconSize: [26, 26], iconAnchor: [13, 13],
  html: `<svg width="26" height="26" style="filter:drop-shadow(0 0 3px #000)">`
      + `<circle cx="13" cy="13" r="9" fill="#43ccd6" stroke="#0c1311" stroke-width="2"/></svg>`
      + `<div class="handle-cap">longueur</div>`,
});
const windIcon = L.divIcon({
  className: 'handle', iconSize: [28, 28], iconAnchor: [14, 14],
  html: `<svg width="28" height="28" style="filter:drop-shadow(0 0 3px #000)">`
      + `<circle cx="14" cy="14" r="11" fill="#f2a23d" stroke="#0c1311" stroke-width="2"/>`
      + `<path d="M14 8 L14 21 M14 8 L10 12 M14 8 L18 12" stroke="#0c1311" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      + `<div class="handle-cap">vent</div>`,
});
const ropeLabel = (r, i, sel) => L.divIcon({
  className: 'rope-label' + (sel ? '' : ' dim'), iconSize: [0, 0],
  html: `<span><small>${esc(ropeName(r, i))}</small>${fmtM(r.len)} · ${r.wind.dir}° ${r.wind.kt} kt</span>`,
});

/* ---------- cordes ---------- */

let anchorMarkers = [];

export function drawRopes() {
  ropesLayer.clearLayers();
  anchorMarkers.forEach(m => map.removeLayer(m));
  anchorMarkers = [];

  state.ropes.forEach((r, i) => {
    const sel = r.id === state.sel, g = ropeGeom(r);
    L.polygon(g.circle, { color: '#e9efeb', weight: 1, opacity: sel ? .38 : .18,
      dashArray: '6 7', fill: false, interactive: false }).addTo(ropesLayer);
    L.polygon(g.arc, { color: '#43ccd6', weight: sel ? 2 : 1.3, opacity: sel ? .95 : .5,
      fillColor: '#43ccd6', fillOpacity: sel ? .18 : .08, interactive: false }).addTo(ropesLayer);
    L.marker(g.mid, { icon: ropeLabel(r, i, sel), interactive: false, keyboard: false }).addTo(ropesLayer);

    // flèche de vent propre à la corde : c'est elle qui rend les spots comparables
    const tail = dest(r.lat, r.lng, r.wind.dir, r.len * 1.3);
    const head = dest(r.lat, r.lng, r.wind.dir, r.len * 1.02);
    L.polyline([tail, head], { color: '#f2a23d', weight: sel ? 2 : 1.4,
      opacity: sel ? .8 : .4, dashArray: '4 6', interactive: false }).addTo(ropesLayer);

    const m = L.marker([r.lat, r.lng], { icon: anchorIcon(sel), draggable: true,
      title: `${ropeName(r, i)} — ${fmtM(r.len)} · vent ${r.wind.dir}° ${r.wind.kt} kt`,
      zIndexOffset: sel ? 700 : 400 }).addTo(map);
    m.on('click', () => { selectRope(r.id); bus.emit('refresh'); save(); });
    m.on('dragstart', () => { if (!sel) { selectRope(r.id); bus.emit('refresh'); } });
    m.on('drag', e => {
      const p = e.target.getLatLng();
      r.lat = +p.lat.toFixed(6); r.lng = +p.lng.toFixed(6);
      touch(r); drawRopes(); drawHandles(); scheduleGlide();
    });
    m.on('dragend', () => { save(); bus.emit('refresh-light'); });
    anchorMarkers.push(m);
  });
}

/* ---------- poignées de la corde sélectionnée ---------- */

/** la poignée de longueur vit au travers du vent, hors du secteur de vol */
const lengthHandlePos = r => dest(r.lat, r.lng, norm360(r.wind.dir + 180 + 90), r.len);

export function drawHandles() {
  handleLayer.clearLayers();
  const r = selRope();
  if (!r) return;
  const pil = ropePilot(r);

  // fil ancrage → pilote
  L.polyline([[r.lat, r.lng], pil.ll], { color: '#f2a23d', weight: 2, opacity: .85,
    interactive: false }).addTo(handleLayer);

  // Poignée LONGUEUR au travers du vent, sur le cercle de portée : sur l'axe
  // sous le vent elle se confondait avec le pilote dès que la hauteur était
  // faible, et l'une capturait le glissement destiné à l'autre.
  const hLen = L.marker(lengthHandlePos(r), { icon: lenIcon(), draggable: true,
    title: 'Longueur de la corde', zIndexOffset: 800 }).addTo(handleLayer);
  hLen.on('drag', e => {
    const { dist } = distBearing(r, e.target.getLatLng());
    r.len = Math.min(5000, Math.max(1, Math.round(dist)));
    if (r.h > r.len) r.h = r.len;
    touch(r); drawRopes(); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide();
  });
  hLen.on('dragend', () => { save(); bus.emit('refresh-light'); });

  // poignée PILOTE : ne change que la position dans la fenêtre
  const hPil = L.marker(pil.ll, { icon: pilotIcon(pil.h), draggable: true,
    title: 'Position du pilote dans la fenêtre', zIndexOffset: 820 }).addTo(handleLayer);
  hPil.on('drag', e => {
    const { offset } = toWindow(r, e.target.getLatLng());
    r.pos = Math.max(-r.sector, Math.min(r.sector, Math.round(offset)));
    touch(r); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide();
  });
  hPil.on('dragend', () => { save(); bus.emit('refresh-light'); });

  // poignée VENT : oriente le vent DE CETTE CORDE, pas un vent global
  const wPos = dest(r.lat, r.lng, r.wind.dir, r.len * 1.35);
  const hWind = L.marker(wPos, { icon: windIcon, draggable: true,
    title: 'Direction du vent sur ce spot', zIndexOffset: 810 }).addTo(handleLayer);
  hWind.on('drag', e => {
    const { brg } = distBearing(r, e.target.getLatLng());
    r.wind.dir = norm360(Math.round(brg));
    r.wind.src = 'manual'; r.wind.at = null;
    touch(r); drawRopes(); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide();
  });
  hWind.on('dragend', () => { save(); bus.emit('refresh-light'); });

  handles = { hLen, hPil, hWind, thread: handleLayer.getLayers()[0] };
}

let handles = null;
/** repositionne les poignées sans tout reconstruire — c'est ce qui rend le drag fluide */
function redrawHandlePositions() {
  const r = selRope();
  if (!r || !handles) return;
  const pil = ropePilot(r);
  handles.thread.setLatLngs([[r.lat, r.lng], pil.ll]);
  handles.hLen.setLatLng(lengthHandlePos(r));
  handles.hPil.setLatLng(pil.ll);
  handles.hWind.setLatLng(dest(r.lat, r.lng, r.wind.dir, r.len * 1.3));
  if (handles.hPil._h !== pil.h) { handles.hPil.setIcon(pilotIcon(pil.h)); handles.hPil._h = pil.h; }
}

/* ---------- plané ---------- */

export const SEG = { ok: '#79d29a', warn: '#f2a23d', no: '#e5544d' };
let glideToken = 0;
let glideTimer = null;
export let lastGlide = null;

/** point de départ du plané et son altitude absolue */
function glideStart() {
  const g = state.glide, r = glideRope();
  if (r) {
    const pil = ropePilot(r);
    return { pt: pil.pt, anchor: { lat: r.lat, lng: r.lng }, agl: pil.h, rope: r, pilot: pil };
  }
  return g.from ? { pt: g.from, anchor: g.from, agl: g.agl, rope: null, pilot: null } : null;
}

export function scheduleGlide(delay = 90) {
  clearTimeout(glideTimer);
  glideTimer = setTimeout(() => { drawGlide().catch(e => console.warn('plané', e)); }, delay);
}

export async function drawGlide() {
  const g = state.glide;
  const token = ++glideToken;
  if (!g.on) { glideLayer.clearLayers(); lastGlide = null; bus.emit('glide', null); return; }

  const st = glideStart();
  if (!st) { glideLayer.clearLayers(); lastGlide = null; bus.emit('glide', { noStart: true }); return; }

  const wind = glideWind();
  const w = windK(g.vx, wind.kt), u = windUnit(wind.dir);

  // rayon à couvrir en relief : portée théorique sous le vent, avec de la marge
  // pour le terrain qui descend
  const reachEstimate = Math.min(30000, Math.max(800, g.fBest * st.agl * (1 + w.k) * 1.7));
  const z = dem.zoomFor(reachEstimate, st.pt.lat);
  let elev = () => 0, demOk = false, demMsg = '';

  if (g.terrain) {
    const onProgress = (done, total) =>
      bus.emit('busy', total > 1 ? `Relief ${done}/${total}…` : 'Relief…');
    bus.emit('busy', 'Relief…');
    const pts = [st.pt, st.anchor, ...(g.to ? [g.to] : []), ...g.wp];
    try {
      const r1 = await dem.ensureCircle(st.pt, reachEstimate, z, onProgress);
      await dem.ensurePoints(pts, 1500, z, onProgress);
      if (token !== glideToken) return;
      demOk = r1.failed === 0 || r1.total === 0 || r1.failed < r1.total;
      if (r1.failed) demMsg = `${r1.failed} tuile(s) de relief manquante(s)`;
      elev = dem.samplerAt(z, 0);
    } catch (e) {
      demMsg = 'relief indisponible : ' + e.message;
    }
    bus.emit('busy', null);
  }
  if (token !== glideToken) return;

  // altitude absolue du départ = sol sous l'ancrage + hauteur
  const groundAtAnchor = g.terrain && demOk ? elev(st.anchor.lat, st.anchor.lng) : 0;
  const alt0 = groundAtAnchor + st.agl;
  const groundMin = g.terrain && demOk ? dem.groundMinIn(st.pt, reachEstimate, z) : 0;

  glideLayer.clearLayers();

  // --- empreinte atteignable ---
  let reachDown = 0, reachMax = 0, reachMaxAz = 0;
  const azHalf = 1;                                   // tolérance pour retrouver l'axe du vent
  if (g.terrain && demOk) {
    for (const [f, style] of [
      [g.fBest, { color: '#cdeede', weight: 1, opacity: .5, dashArray: '5 6', fill: false }],
      [g.fPlan, { color: '#79d29a', weight: 1.6, opacity: .8, fillColor: '#79d29a', fillOpacity: .16 }],
    ]) {
      const res = reachWithTerrain(st.pt, { alt0, k: w.k, u, f, margin: g.margin, elev,
        groundMin, windDir: wind.dir, azStep: 2,
        dStep: Math.max(12, Math.round(dem.mPerPx(st.pt.lat, z) * 0.8)), maxDist: reachEstimate });
      L.polygon(res.poly, { ...style, interactive: false }).addTo(glideLayer);
      if (f === g.fPlan) {
        const toward = norm360(wind.dir + 180);
        let best = res.radii[0];
        for (const s of res.radii) {
          if (Math.abs(((s.az - toward + 540) % 360) - 180) <= azHalf) reachDown = s.reach;
          if (s.reach > best.reach) best = s;
        }
        reachMax = best.reach; reachMaxAz = best.az;
      }
    }
  } else {
    const R0b = g.fBest * st.agl, R0p = g.fPlan * st.agl;
    L.polygon(footprintPoly(st.pt, R0p, w.k, u), { color: '#79d29a', weight: 1.6, opacity: .8,
      fillColor: '#79d29a', fillOpacity: .16, interactive: false }).addTo(glideLayer);
    L.polygon(footprintPoly(st.pt, R0b, w.k, u), { color: '#cdeede', weight: 1, opacity: .5,
      dashArray: '5 6', fill: false, interactive: false }).addTo(glideLayer);
    reachDown = R0p * (1 + w.k);
    reachMax = reachDown; reachMaxAz = norm360(wind.dir + 180);
  }

  // --- itinéraire ---
  const route = [st.pt, ...(g.to ? [g.to] : []), ...g.wp];
  const withTerrain = g.terrain && demOk;
  const legs = [];
  let cumDh = 0, cumDhBest = 0, cumD = 0, cumT = 0, worst = 'ok';
  let alt = alt0, altBest = alt0, profile = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const m = legMetrics(a, b, { k: w.k, Vx: w.Vx, W: w.W, u, f: g.fPlan });
    const mb = legMetrics(a, b, { k: w.k, Vx: w.Vx, W: w.W, u, f: g.fBest });
    const cl = legClearance(a, b, { alt0: alt, k: w.k, u, f: g.fPlan, elev, step: 25 });
    const clB = legClearance(a, b, { alt0: altBest, k: w.k, u, f: g.fBest, elev, step: 25 });

    cumDh += m.dh; cumDhBest += mb.dh; cumD += m.D; cumT += m.t;

    // Marge restante. Avec relief : hauteur minimale au-dessus du sol sur tout le
    // segment. Sans relief : sol plat supposé à l'altitude du départ, donc ce qui
    // reste du budget d'altitude — il FAUT le vérifier, sinon un trajet deux fois
    // trop long passerait pour atteignable.
    const clearPlan = withTerrain ? cl.minClear : st.agl - cumDh;
    const clearBest = withTerrain ? clB.minClear : st.agl - cumDhBest;

    const v = clearPlan >= g.margin ? 'ok' : clearBest >= g.margin ? 'warn' : 'no';
    if (v === 'no') worst = 'no'; else if (v === 'warn' && worst === 'ok') worst = 'warn';

    legs.push({ i, D: m.D, brg: m.brg, dh: m.dh, dhBest: mb.dh, comp: m.comp, t: m.t, gs: m.gs,
                minClear: clearPlan, minClearBest: clearBest, minAt: cl.minAt, v });
    profile.push({ offset: cumD - m.D, leg: cl, legBest: clB });
    alt = cl.altEnd; altBest = clB.altEnd;
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: SEG[v], weight: 2.5, opacity: .95,
      dashArray: '5 6', interactive: false }).addTo(glideLayer);
  }

  // --- marqueurs ---
  if (!st.rope) {
    const mk = L.marker([st.pt.lat, st.pt.lng], { icon: dotIcon('#43ccd6', 'D'), draggable: true,
      zIndexOffset: 600 }).addTo(glideLayer);
    mk.on('drag', e => { const p = e.target.getLatLng();
      g.from = { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }; scheduleGlide(60); });
    mk.on('dragend', () => { save(); bus.emit('refresh-light'); });
  }
  route.slice(1).forEach((p, idx) => {
    const mk = L.marker([p.lat, p.lng], { icon: dotIcon('#f2a23d', idx === 0 ? 'A' : String(idx + 1)),
      draggable: true, zIndexOffset: 600 }).addTo(glideLayer);
    mk.on('drag', e => { const q = e.target.getLatLng();
      const t = { lat: +q.lat.toFixed(6), lng: +q.lng.toFixed(6) };
      if (idx === 0) g.to = t; else g.wp[idx - 1] = t;
      scheduleGlide(60); });
    mk.on('dragend', () => { save(); bus.emit('refresh-light'); });
  });

  lastGlide = { legs, cumD, cumDh, cumDhBest, cumT, worst, alt0, groundAtAnchor, agl: st.agl,
                reachDown, reachMax, reachMaxAz, terrain: withTerrain, demMsg, profile, wind,
                over: w.over, k: w.k, startsOnRope: !!st.rope };
  bus.emit('glide', lastGlide);
}

/* ---------- clics sur la carte ---------- */

export const arm = { addRope: false, target: false };

map.on('click', e => {
  const { lat, lng } = e.latlng;
  if (arm.addRope) {
    arm.addRope = false;
    addRope(lat, lng);
    save(); bus.emit('disarm'); bus.emit('refresh');
    return;
  }
  if (arm.target) {
    arm.target = false;
    const p = { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
    if (!state.glide.ropeId && !state.glide.from) state.glide.from = p;
    else if (!state.glide.to) state.glide.to = p;
    else state.glide.wp.push(p);
    save(); bus.emit('disarm'); bus.emit('refresh');
    return;
  }
  if (!state.ropes.length) {
    arm.addRope = false; addRope(lat, lng);
    save(); bus.emit('disarm'); bus.emit('refresh');
  }
});

/** recentre sur une corde — « cliquer une corde nous positionne dessus » */
export function flyToRope(r, { zoomTo = true } = {}) {
  if (!r) return;
  const span = Math.max(r.len * 2.6, 300);
  const b = L.latLngBounds(
    dest(r.lat, r.lng, 225, span * 0.75), dest(r.lat, r.lng, 45, span * 0.75));
  // sur mobile, la feuille du panneau masque le bas de la carte : on réserve
  const bottom = window.innerWidth < 860 ? 90 : 40;
  if (zoomTo) map.flyToBounds(b, { paddingTopLeft: [40, 70], paddingBottomRight: [40, bottom],
                                   maxZoom: 16, duration: .6 });
  else map.panTo([r.lat, r.lng]);
}

export function fitAll() {
  const pts = state.ropes.map(r => [r.lat, r.lng]);
  const g = state.glide;
  if (g.from) pts.push([g.from.lat, g.from.lng]);
  if (g.to) pts.push([g.to.lat, g.to.lng]);
  g.wp.forEach(w => pts.push([w.lat, w.lng]));
  const bottom = window.innerWidth < 860 ? 90 : 40;
  if (pts.length === 1) map.setView(pts[0], 15);
  else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25),
    { paddingTopLeft: [30, 70], paddingBottomRight: [30, bottom], maxZoom: 16 });
}
