/* map.js — carte : cordes (chacune avec son vent), poignées, et zone de plané
   qui tient compte du relief. */
'use strict';

import { dest, distBearing, norm360, fmtM, esc, windUnit } from './geo.js';
import { ropeGeom, ropePilot, toWindow } from './geomrope.js';
import { windK, footprintPoly, reachWithTerrain, legClearance, legMetrics } from './glide.js';
import { state, selRope, glideRope, ropeName, glideWind, addRope, selectRope,
         touch, save, routePoints, addRoutePoint, setRoutePoints } from './store.js';
import * as dem from './dem.js';
import { bus } from './bus.js';
import { t } from './i18n.js';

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
// Pas de boutons +/− : la molette, le trackpad et le pincement font le zoom, et
// l'écran est petit. Le sélecteur de fond de carte, lui, n'a pas d'équivalent.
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
      + `<div class="handle-cap">${t('handle.lengthCap')}</div>`,
});
const windIcon = () => L.divIcon({
  className: 'handle', iconSize: [28, 28], iconAnchor: [14, 14],
  html: `<svg width="28" height="28" style="filter:drop-shadow(0 0 3px #000)">`
      + `<circle cx="14" cy="14" r="11" fill="#f2a23d" stroke="#0c1311" stroke-width="2"/>`
      + `<path d="M14 8 L14 21 M14 8 L10 12 M14 8 L18 12" stroke="#0c1311" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      + `<div class="handle-cap">${t('handle.windCap')}</div>`,
});
const ropeLabel = (r, i, sel) => L.divIcon({
  className: 'rope-label' + (sel ? '' : ' dim'), iconSize: [0, 0],
  html: `<span><small>${esc(ropeName(r, i))}</small>${fmtM(r.len)} · ${r.wind.dir}° ${r.wind.kt} kt</span>`,
});

/* ---------- cordes ---------- */

/* Une entrée par corde affichée, gardée pour la mise à jour EN PLACE.
   Reconstruire pendant un glissement détruit le marqueur qu'on est en train de
   déplacer : le drag décrochait au bout de quelques mètres. */
let ropeItems = new Map();      // id -> { circle, arc, label, wind, marker, key }

const visibleRopes = () => state.ropes.filter(r => !r.hidden);

function ropeStyle(sel) {
  return {
    circle: { opacity: sel ? .38 : .18 },
    arc: { weight: sel ? 2 : 1.3, opacity: sel ? .95 : .5, fillOpacity: sel ? .18 : .08 },
    wind: { weight: sel ? 2 : 1.4, opacity: sel ? .8 : .4 },
  };
}
const labelKey = (r, i, sel) => `${r.name}|${i}|${r.len}|${r.wind.dir}|${r.wind.kt}|${sel ? 1 : 0}`;

/* Glissement en cours (ancrage ou poignée). Une reconstruction qui tombe pendant
   ce temps — typiquement une synchro qui rapporte une modification de l'autre
   appareil — détruirait le marqueur tenu sous le doigt : on la diffère au
   relâchement. */
let dragging = 0, rebuildPending = false;
const dragOn = () => { dragging++; };
function dragOff() {
  dragging = Math.max(0, dragging - 1);
  if (dragging || !rebuildPending) return;
  rebuildPending = false;
  drawRopes(); drawHandles();
}

/** reconstruction complète — changement de structure (ajout, retrait, masquage) */
export function drawRopes() {
  if (dragging) { rebuildPending = true; return; }
  ropesLayer.clearLayers();
  for (const it of ropeItems.values()) map.removeLayer(it.marker);
  ropeItems = new Map();

  state.ropes.forEach((r, i) => {
    if (r.hidden) return;
    const sel = r.id === state.sel, g = ropeGeom(r), st = ropeStyle(sel);
    const circle = L.polygon(g.circle, { color: '#e9efeb', weight: 1, dashArray: '6 7',
      fill: false, interactive: false, ...st.circle }).addTo(ropesLayer);
    const arc = L.polygon(g.arc, { color: '#43ccd6', fillColor: '#43ccd6',
      interactive: false, ...st.arc }).addTo(ropesLayer);
    const label = L.marker(g.mid, { icon: ropeLabel(r, i, sel), interactive: false,
      keyboard: false }).addTo(ropesLayer);

    // flèche de vent propre à la corde : c'est elle qui rend les spots comparables
    const wind = L.polyline(windSegment(r), { color: '#f2a23d', dashArray: '4 6',
      interactive: false, ...st.wind }).addTo(ropesLayer);

    const marker = L.marker([r.lat, r.lng], { icon: anchorIcon(sel), draggable: true,
      title: ropeTitle(r, i), zIndexOffset: sel ? 700 : 400,
      autoPan: true, autoPanSpeed: 12 }).addTo(map);

    marker.on('click', () => { selectRope(r.id); bus.emit('refresh'); save(); });
    // Sélectionner au début du glissement, mais SANS reconstruire : on ne fait
    // que restyler ce qui existe déjà, sinon le marqueur saisi disparaît.
    marker.on('dragstart', () => {
      dragId = r.id;
      if (r.id !== state.sel) {
        selectRope(r.id);
        applySelectionStyles();
        drawHandles();
        bus.emit('refresh-light');
      }
      dragOn();                // après drawHandles, qui doit encore s'exécuter
    });
    marker.on('drag', e => {
      const p = e.target.getLatLng();
      r.lat = +p.lat.toFixed(6); r.lng = +p.lng.toFixed(6);
      touch(r);
      updateRopeShapes(r, i);
      redrawHandlePositions();
      bus.emit('rope-live');
      scheduleGlide(220);
    });
    marker.on('dragend', () => {
      dragId = null;
      marker.setIcon(anchorIcon(r.id === state.sel));   // icône remise à jour une fois lâchée
      save(); bus.emit('refresh-light'); scheduleGlide(60);
      dragOff();
    });

    ropeItems.set(r.id, { circle, arc, label, wind, marker, key: labelKey(r, i, sel) });
  });
}

const ropeTitle = (r, i) => `${ropeName(r, i)} — ${fmtM(r.len)} · ${r.wind.dir}° ${r.wind.kt} kt`;
const windSegment = r => [dest(r.lat, r.lng, r.wind.dir, r.len * 1.3),
                          dest(r.lat, r.lng, r.wind.dir, r.len * 1.02)];

/** met à jour les tracés d'une corde sans rien recréer — glissements fluides */
export function updateRopeShapes(r, i = state.ropes.indexOf(r)) {
  const it = ropeItems.get(r.id);
  if (!it) return;
  const g = ropeGeom(r), sel = r.id === state.sel;
  it.circle.setLatLngs(g.circle);
  it.arc.setLatLngs(g.arc);
  it.wind.setLatLngs(windSegment(r));
  it.label.setLatLng(g.mid);
  it.marker.setLatLng([r.lat, r.lng]);
  const key = labelKey(r, i, sel);
  if (it.key !== key) {                       // seulement si le texte a changé
    it.label.setIcon(ropeLabel(r, i, sel));
    it.marker._icon?.setAttribute('title', ropeTitle(r, i));
    it.key = key;
  }
}

/** Corde dont l'ancrage est en cours de glissement. `setIcon` remplace l'élément
    DOM du marqueur : l'appeler sur celui qu'on tient décroche le glissement.
    On diffère donc son icône jusqu'au relâchement. */
let dragId = null;

/** applique les styles de sélection aux tracés existants, sans reconstruire */
export function applySelectionStyles() {
  state.ropes.forEach((r, i) => {
    const it = ropeItems.get(r.id);
    if (!it) return;
    const sel = r.id === state.sel, st = ropeStyle(sel);
    it.circle.setStyle(st.circle);
    it.arc.setStyle(st.arc);
    it.wind.setStyle(st.wind);
    if (r.id !== dragId) it.marker.setIcon(anchorIcon(sel));
    it.marker.setZIndexOffset(sel ? 700 : 400);
    it.label.setIcon(ropeLabel(r, i, sel));
    it.key = labelKey(r, i, sel);
  });
}

/* ---------- poignées de la corde sélectionnée ---------- */

/** la poignée de longueur vit au travers du vent, hors du secteur de vol */
const lengthHandlePos = r => dest(r.lat, r.lng, norm360(r.wind.dir + 180 + 90), r.len);

export function drawHandles() {
  if (dragging) { rebuildPending = true; return; }
  handleLayer.clearLayers();
  handles = null;
  const r = selRope();
  if (!r || r.hidden) return;
  const pil = ropePilot(r);

  // fil ancrage → pilote
  L.polyline([[r.lat, r.lng], pil.ll], { color: '#f2a23d', weight: 2, opacity: .85,
    interactive: false }).addTo(handleLayer);

  // Poignée LONGUEUR au travers du vent, sur le cercle de portée : sur l'axe
  // sous le vent elle se confondait avec le pilote dès que la hauteur était
  // faible, et l'une capturait le glissement destiné à l'autre.
  const hLen = L.marker(lengthHandlePos(r), { icon: lenIcon(), draggable: true,
    title: t('handle.length'), zIndexOffset: 800 }).addTo(handleLayer);
  hLen.on('drag', e => {
    const { dist } = distBearing(r, e.target.getLatLng());
    r.len = Math.min(5000, Math.max(1, Math.round(dist)));
    if (r.h > r.len) r.h = r.len;
    touch(r); updateRopeShapes(r); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide(220);
  });
  hLen.on('dragstart', dragOn);
  hLen.on('dragend', () => { save(); bus.emit('refresh-light'); dragOff(); });

  // poignée PILOTE : ne change que la position dans la fenêtre
  const hPil = L.marker(pil.ll, { icon: pilotIcon(pil.h), draggable: true,
    title: t('handle.pilot'), zIndexOffset: 820 }).addTo(handleLayer);
  hPil.on('drag', e => {
    const { offset } = toWindow(r, e.target.getLatLng());
    r.pos = Math.max(-r.sector, Math.min(r.sector, Math.round(offset)));
    touch(r); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide(220);
  });
  hPil.on('dragstart', dragOn);
  hPil.on('dragend', () => { save(); bus.emit('refresh-light'); dragOff(); });

  // poignée VENT : oriente le vent DE CETTE CORDE, pas un vent global
  const wPos = dest(r.lat, r.lng, r.wind.dir, r.len * 1.35);
  const hWind = L.marker(wPos, { icon: windIcon(), draggable: true,
    title: t('handle.wind'), zIndexOffset: 810 }).addTo(handleLayer);
  hWind.on('drag', e => {
    const { brg } = distBearing(r, e.target.getLatLng());
    r.wind.dir = norm360(Math.round(brg));
    r.wind.src = 'manual'; r.wind.at = null;
    touch(r); updateRopeShapes(r); redrawHandlePositions(); bus.emit('rope-live'); scheduleGlide(220);
  });
  hWind.on('dragstart', dragOn);
  hWind.on('dragend', () => { save(); bus.emit('refresh-light'); dragOff(); });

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
      bus.emit('busy', total > 1 ? t('glide.reliefLoading', { done, total }) : t('glide.relief'));
    bus.emit('busy', t('glide.relief'));
    const area = [st.pt, st.anchor, ...routePoints()];
    try {
      const r1 = await dem.ensureCircle(st.pt, reachEstimate, z, onProgress);
      await dem.ensurePoints(area, 1500, z, onProgress);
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
  const pts = routePoints();
  const route = [st.pt, ...pts];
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

    // altitudes au point d'arrivée du segment : c'est ce que l'interface affiche
    // pour chaque étape (« sol 1352 m, arrivée à 1571 m = 219 m au-dessus »).
    const endGround = withTerrain ? elev(b.lat, b.lng) : 0;
    const endAlt = withTerrain ? cl.altEnd : st.agl - cumDh;
    legs.push({ i, D: m.D, brg: m.brg, dh: m.dh, dhBest: mb.dh, comp: m.comp, t: m.t, gs: m.gs,
                minClear: clearPlan, minClearBest: clearBest, minAt: cl.minAt, v,
                endGround, endAlt, endClear: endAlt - endGround });
    profile.push({ offset: cumD - m.D, leg: cl, legBest: clB });
    alt = cl.altEnd; altBest = clB.altEnd;
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: SEG[v], weight: 2.5, opacity: .95,
      dashArray: '5 6', interactive: false }).addTo(glideLayer);
  }

  // --- marqueurs : D au départ, étapes numérotées, A au dernier point ---
  if (!st.rope) {
    const mk = L.marker([st.pt.lat, st.pt.lng], { icon: dotIcon('#43ccd6', 'D'), draggable: true,
      zIndexOffset: 600 }).addTo(glideLayer);
    mk.on('drag', e => {
      const p = e.target.getLatLng();
      g.from = { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) };
      scheduleGlide(200);
    });
    mk.on('dragend', () => { save(); bus.emit('refresh-light'); scheduleGlide(60); });
  }
  pts.forEach((p, idx) => {
    const last = idx === pts.length - 1;
    const mk = L.marker([p.lat, p.lng], { icon: dotIcon('#f2a23d', last ? 'A' : String(idx + 1)),
      draggable: true, zIndexOffset: 600 }).addTo(glideLayer);
    mk.on('drag', e => {
      const q = e.target.getLatLng();
      const next = routePoints();
      next[idx] = { lat: +q.lat.toFixed(6), lng: +q.lng.toFixed(6) };
      setRoutePoints(next);
      scheduleGlide(200);
    });
    mk.on('dragend', () => { save(); bus.emit('refresh-light'); scheduleGlide(60); });
  });

  lastGlide = { legs, cumD, cumDh, cumDhBest, cumT, worst, alt0, groundAtAnchor, agl: st.agl,
                reachDown, reachMax, reachMaxAz, terrain: withTerrain, demMsg, profile, wind,
                over: w.over, k: w.k, startsOnRope: !!st.rope };
  bus.emit('glide', lastGlide);
}

/* ---------- clics sur la carte ---------- */

/* Ce qu'un clic sur la carte va poser. Un seul armement à la fois, et on
   désarme toujours après : c'est la lisibilité qui manquait. */
export const arm = { addRope: false, point: null };   // point : null | 'from' | 'add'
export function disarm() { arm.addRope = false; arm.point = null; }

map.on('click', e => {
  const p = { lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) };
  if (arm.addRope) {
    disarm();
    addRope(p.lat, p.lng);
  } else if (arm.point === 'from') {
    disarm();
    state.glide.ropeId = null;
    state.glide.from = p;
  } else if (arm.point === 'add') {
    disarm();
    addRoutePoint(p);
  } else if (!state.ropes.length && !state.glide.on) {
    addRope(p.lat, p.lng);                       // tout premier usage
  } else {
    return;                                       // sinon : pas de création accidentelle
  }
  save(); bus.emit('disarm'); bus.emit('refresh');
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
  routePoints().forEach(w => pts.push([w.lat, w.lng]));
  const bottom = window.innerWidth < 860 ? 90 : 40;
  if (pts.length === 1) map.setView(pts[0], 15);
  else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25),
    { paddingTopLeft: [30, 70], paddingBottomRight: [30, bottom], maxZoom: 16 });
}
