/* store.js — état de l'application, persistance et partage.

   Choix structurant : le vent appartient à la CORDE, pas à l'application.
   Une corde = un spot = un ancrage, une longueur et les conditions dans
   lesquelles on y vole. Deux cordes peuvent donc être affichées côte à côte
   avec des vents différents, ce qui est le cas réel (spots distincts).

   Le carnet de cordes est local d'abord (localStorage). La synchro et le
   partage se greffent dessus : voir sync.js et encodeShare(). */
'use strict';

import { norm360 } from './geo.js';
import { WINGS, cautious } from './wings.js';
import { t } from './i18n.js';

export const LS_KEY = 'airsurfx-v2';
export const SCHEMA = 2;
export const SECTOR = 45;                 // demi-angle de la fenêtre de vol (°)

export const newId = () =>
  'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const defaultWind = () => ({ dir: 270, kt: 15, src: 'manual', at: null });

export function makeRope(lat, lng, model) {
  const now = Date.now();
  return {
    id: newId(),
    name: '',
    lat: +lat.toFixed(6), lng: +lng.toFixed(6),
    len: model?.len ?? 300,
    wind: model ? { ...model.wind, src: 'manual', at: null } : defaultWind(),
    h: model?.h ?? 0,                     // hauteur du pilote sur la corde (m)
    pos: 0,                               // position dans la fenêtre (−45..45 °)
    hidden: false,                        // masquée sur la carte, mais conservée
    sector: model?.sector ?? SECTOR,
    updatedAt: now, createdAt: now,
  };
}

export const state = {
  v: SCHEMA,
  ropes: [],
  deleted: [],                            // pierres tombales {id, at} pour la fusion
  sel: null,                              // id de la corde sélectionnée
  freeWind: defaultWind(),                // vent quand aucune corde n'est en jeu
  glide: {
    on: false,
    ropeId: null,                         // corde de départ, ou null = départ libre
    from: null, to: null, wp: [],
    agl: 200,                             // hauteur sol au départ, mode libre
    wingKey: 'flare_bandit', wingSize: '16',
    vx: 50, fBest: 8, fPlan: 6.4,
    margin: 30,                           // marge de sécurité au sol (m)
    terrain: true,                        // prendre le relief en compte
  },
  view: null,
  ui: { basemap: 'sat', profile: true },
  sync: { key: null, rev: 0, lastAt: 0 },
};

/* ---------- normalisation ---------- */

const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/** remet un objet corde venu du disque, d'un lien ou du serveur dans les clous */
export function normRope(r) {
  if (!r || !Number.isFinite(+r.lat) || !Number.isFinite(+r.lng)) return null;
  const w = r.wind || {};
  return {
    id: r.id || newId(),
    name: typeof r.name === 'string' ? r.name.slice(0, 40) : '',
    lat: +(+r.lat).toFixed(6), lng: +(+r.lng).toFixed(6),
    len: Math.min(5000, Math.max(1, Math.round(num(r.len, 300)))),
    wind: {
      dir: norm360(Math.round(num(w.dir, 270))),
      kt: Math.min(99, Math.max(0, Math.round(num(w.kt, 15)))),
      src: w.src === 'forecast' ? 'forecast' : 'manual',
      at: Number.isFinite(+w.at) ? +w.at : null,
    },
    h: Math.max(0, Math.round(num(r.h, 0))),
    pos: Math.max(-90, Math.min(90, Math.round(num(r.pos, 0)))),
    sector: Math.min(90, Math.max(10, Math.round(num(r.sector, SECTOR)))),
    hidden: !!r.hidden,
    updatedAt: num(r.updatedAt, Date.now()),
    createdAt: num(r.createdAt, num(r.updatedAt, Date.now())),
  };
}

function normState(s) {
  if (!s || typeof s !== 'object') return;
  if (Array.isArray(s.ropes)) {
    state.ropes = s.ropes.map(normRope).filter(Boolean);
    // la hauteur ne peut pas dépasser la longueur de corde
    for (const r of state.ropes) r.h = Math.min(r.h, r.len);
  }
  if (Array.isArray(s.deleted)) state.deleted = s.deleted.filter(d => d && d.id).slice(0, 500);
  if (s.freeWind) state.freeWind = normRope({ lat: 0, lng: 0, wind: s.freeWind }).wind;
  if (s.glide) {
    const g = s.glide;
    Object.assign(state.glide, {
      on: !!g.on,
      ropeId: g.ropeId || null,
      from: pt(g.from), to: pt(g.to),
      wp: Array.isArray(g.wp) ? g.wp.map(pt).filter(Boolean).slice(0, 12) : [],
      agl: Math.max(0, Math.min(6000, Math.round(num(g.agl, 200)))),
      wingKey: g.wingKey in WINGS ? g.wingKey : 'flare_bandit',
      wingSize: g.wingSize ?? '16',
      vx: Math.max(5, Math.min(120, num(g.vx, 50))),
      fBest: Math.max(1, Math.min(20, num(g.fBest, 8))),
      fPlan: Math.max(1, Math.min(20, num(g.fPlan, 6.4))),
      margin: Math.max(0, Math.min(1000, Math.round(num(g.margin, 30)))),
      terrain: g.terrain !== false,
    });
    if (!(state.glide.wingSize in WINGS[state.glide.wingKey].sizes))
      state.glide.wingSize = Object.keys(WINGS[state.glide.wingKey].sizes)[0];
  }
  if (s.view && Number.isFinite(+s.view.lat)) state.view = {
    lat: +s.view.lat, lng: +s.view.lng, zoom: Math.max(2, Math.min(19, num(s.view.zoom, 13))) };
  if (s.ui) Object.assign(state.ui, { basemap: s.ui.basemap || 'sat', profile: s.ui.profile !== false });
  if (s.sync && typeof s.sync.key === 'string') state.sync = {
    key: s.sync.key, rev: num(s.sync.rev, 0), lastAt: num(s.sync.lastAt, 0) };
  if (s.sel && state.ropes.some(r => r.id === s.sel)) state.sel = s.sel;
  if (!state.sel && state.ropes.length) state.sel = state.ropes[0].id;
  if (state.glide.ropeId && !state.ropes.some(r => r.id === state.glide.ropeId))
    state.glide.ropeId = null;
}
const pt = p => (p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng))
  ? { lat: +(+p.lat).toFixed(6), lng: +(+p.lng).toFixed(6) } : null;

/* ---------- accès ---------- */

export const ropeById = id => state.ropes.find(r => r.id === id) || null;
export const selRope = () => ropeById(state.sel);
export const glideRope = () => (state.glide.ropeId ? ropeById(state.glide.ropeId) : null);
export const ropeName = (r, i) =>
  r.name || t('ropes.default', { n: (i ?? state.ropes.indexOf(r)) + 1 });

/** Contexte de vent — quel vent le cadran règle-t-il à cet instant ?
    Quand le plané est actif c'est lui qui commande, puisque c'est de ce vol
    qu'on raisonne : sur sa corde s'il y est attaché, sinon le vent libre.
    Sinon, c'est le vent de la corde sélectionnée. */
export function windContext() {
  if (state.glide.on) {
    const r = glideRope();
    return r ? { wind: r.wind, rope: r, label: 'de ' + ropeName(r) }
             : { wind: state.freeWind, rope: null, label: 'du plané libre' };
  }
  const r = selRope();
  return r ? { wind: r.wind, rope: r, label: 'de ' + ropeName(r) }
           : { wind: state.freeWind, rope: null, label: 'général' };
}
export const activeWind = () => windContext().wind;

/** vent qui s'applique réellement au plané (indépendant de la sélection) */
export const glideWind = () => glideRope()?.wind ?? state.freeWind;

export function setActiveWind(dir, kt, src = 'manual', at = null) {
  const { wind, rope } = windContext();
  if (dir != null) wind.dir = norm360(Math.round(dir));
  if (kt != null) wind.kt = Math.max(0, Math.min(99, Math.round(kt)));
  wind.src = src; wind.at = at;
  if (rope) touch(rope);
  return wind;
}

export function touch(rope) { rope.updatedAt = Date.now(); }

/** Sélectionner une corde y recentre tout le raisonnement : si le plané était
    attaché à une corde, il suit la nouvelle sélection. */
export function selectRope(id) {
  if (!ropeById(id)) return;
  state.sel = id;
  if (state.glide.on && state.glide.ropeId) state.glide.ropeId = id;
}

export function addRope(lat, lng) {
  const model = selRope() || state.ropes[state.ropes.length - 1];
  const r = makeRope(lat, lng, model);
  state.ropes.push(r);
  state.sel = r.id;
  return r;
}
export function removeRope(id) {
  const i = state.ropes.findIndex(r => r.id === id);
  if (i < 0) return;
  state.ropes.splice(i, 1);
  state.deleted.push({ id, at: Date.now() });
  if (state.sel === id) state.sel = state.ropes[Math.min(i, state.ropes.length - 1)]?.id || null;
  if (state.glide.ropeId === id) state.glide.ropeId = null;
}

/* ---------- itinéraire du plané ----------
   Le modèle garde `to` + `wp` (format de lien inchangé), mais l'interface
   raisonne sur une seule liste ordonnée : le DERNIER point est l'arrivée, les
   précédents sont des étapes. C'est ainsi qu'on lit un trajet. */
export const routePoints = () => [state.glide.to, ...state.glide.wp].filter(Boolean);
export function setRoutePoints(pts) {
  state.glide.to = pts[0] || null;
  state.glide.wp = pts.slice(1);
}
export function addRoutePoint(p) {
  const pts = routePoints();
  pts.push(p);
  setRoutePoints(pts.slice(0, 13));
}
export function removeRoutePoint(i) {
  const pts = routePoints();
  pts.splice(i, 1);
  setRoutePoints(pts);
}

/** applique la voile choisie aux paramètres de plané */
export function applyWing() {
  const g = state.glide, w = WINGS[g.wingKey].sizes[g.wingSize];
  if (!w) return;
  g.vx = w.v; g.fBest = w.f; g.fPlan = cautious(w.f);
}

/* ---------- persistance ---------- */

/* Consulter un lien partagé ne doit PAS écraser le carnet local : tant que
   l'utilisateur n'a pas choisi d'importer, l'écriture disque est suspendue. */
let suspended = false;
export const isSuspended = () => suspended;
export function setSuspended(v) { suspended = !!v; }

export function save() {
  if (suspended) return;
  try { localStorage.setItem(LS_KEY, JSON.stringify(snapshot())); } catch { /* quota */ }
}
export function snapshot() {
  return { v: SCHEMA, ropes: state.ropes, deleted: state.deleted, sel: state.sel,
           freeWind: state.freeWind, glide: state.glide, view: state.view,
           ui: state.ui, sync: state.sync };
}
export function loadLocal() {
  try { normState(JSON.parse(localStorage.getItem(LS_KEY) || 'null')); } catch { /* corrompu */ }
}

/* ---------- lien de partage ---------- */

const b64url = {
  enc: s => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: s => new TextDecoder().decode(Uint8Array.from(
    atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))),
};

/** Lien de partage : état complet, compacté en tuples puis base64url.
    Le destinataire n'a besoin d'aucun compte — c'est le point. */
export function encodeShare(ropes = state.ropes) {
  const g = state.glide;
  const d = {
    v: SCHEMA,
    r: ropes.map(r => [+r.lat.toFixed(5), +r.lng.toFixed(5), r.len,
                       r.wind.dir, r.wind.kt, r.h, r.pos, r.sector, r.name || '']),
    g: g.on ? [g.ropeId ? ropes.findIndex(r => r.id === g.ropeId) : -1, g.agl,
               g.wingKey, g.wingSize, g.vx, g.fBest, g.fPlan, g.margin, g.terrain ? 1 : 0,
               g.from ? [+g.from.lat.toFixed(5), +g.from.lng.toFixed(5)] : null,
               g.to ? [+g.to.lat.toFixed(5), +g.to.lng.toFixed(5)] : null,
               g.wp.map(w => [+w.lat.toFixed(5), +w.lng.toFixed(5)])] : null,
    w: [state.freeWind.dir, state.freeWind.kt],
    m: state.view ? [+state.view.lat.toFixed(5), +state.view.lng.toFixed(5), state.view.zoom] : null,
  };
  return '#s=' + b64url.enc(JSON.stringify(d));
}

/** lit un lien de partage ; renvoie true si l'état a été remplacé */
export function decodeShare(hash) {
  const m = /[#&]s=([A-Za-z0-9\-_]+)/.exec(hash || '');
  if (!m) return false;
  let d;
  try { d = JSON.parse(b64url.dec(m[1])); } catch { return false; }
  if (!d || !Array.isArray(d.r)) return false;
  const now = Date.now();
  state.ropes = d.r.map(a => normRope({
    lat: a[0], lng: a[1], len: a[2], wind: { dir: a[3], kt: a[4] },
    h: a[5], pos: a[6], sector: a[7], name: a[8], updatedAt: now, createdAt: now,
  })).filter(Boolean);
  state.sel = state.ropes[0]?.id || null;
  if (Array.isArray(d.w)) state.freeWind = { dir: d.w[0], kt: d.w[1], src: 'manual', at: null };
  if (Array.isArray(d.g)) {
    const [ri, agl, wingKey, wingSize, vx, fBest, fPlan, margin, terrain, from, to, wp] = d.g;
    Object.assign(state.glide, {
      on: true, ropeId: ri >= 0 ? state.ropes[ri]?.id || null : null,
      agl, wingKey: wingKey in WINGS ? wingKey : 'flare_bandit', wingSize,
      vx, fBest, fPlan, margin, terrain: !!terrain,
      from: from ? { lat: from[0], lng: from[1] } : null,
      to: to ? { lat: to[0], lng: to[1] } : null,
      wp: Array.isArray(wp) ? wp.map(p => ({ lat: p[0], lng: p[1] })) : [],
    });
    if (!(state.glide.wingSize in WINGS[state.glide.wingKey].sizes))
      state.glide.wingSize = Object.keys(WINGS[state.glide.wingKey].sizes)[0];
  }
  if (Array.isArray(d.m)) state.view = { lat: d.m[0], lng: d.m[1], zoom: d.m[2] };
  return true;
}

/* ---------- fusion (synchro & import) ---------- */

const PRUNE = 90 * 24 * 3600e3;

/** Fusion sans perte entre deux carnets : par corde, la version la plus récente
    gagne ; une suppression ne l'emporte que si elle est postérieure à la corde. */
export function mergeDocs(a, b) {
  const byId = new Map();
  for (const r of [...(a.ropes || []), ...(b.ropes || [])]) {
    const n = normRope(r);
    if (!n) continue;
    const cur = byId.get(n.id);
    if (!cur || n.updatedAt > cur.updatedAt) byId.set(n.id, n);
  }
  const deleted = new Map();
  for (const d of [...(a.deleted || []), ...(b.deleted || [])]) {
    if (!d || !d.id) continue;
    const at = +d.at || 0;
    if (!deleted.has(d.id) || at > deleted.get(d.id)) deleted.set(d.id, at);
  }
  for (const [id, at] of deleted) {
    const r = byId.get(id);
    if (r && at >= r.updatedAt) byId.delete(id);
  }

  // Doublons : même corde sous deux identifiants. Le lien de partage recrée les
  // cordes avec de nouveaux identifiants ; ouvert sur un appareil qui les avait
  // déjà, ou adopté deux fois, il en faisait des copies que la synchro
  // propageait ensuite partout. On garde la plus ancienne — choix déterministe,
  // donc identique sur chaque appareil — et on enterre les autres.
  const alias = new Map();          // identifiant retiré -> identifiant gardé
  const bySig = new Map();
  const ordered = [...byId.values()].sort((x, y) => x.createdAt - y.createdAt || (x.id < y.id ? -1 : 1));
  for (const r of ordered) {
    const sig = ropeSig(r), keep = bySig.get(sig);
    if (!keep) { bySig.set(sig, r); continue; }
    byId.delete(r.id);
    alias.set(r.id, keep.id);
    if (!deleted.has(r.id) || r.updatedAt > deleted.get(r.id)) deleted.set(r.id, r.updatedAt);
  }

  const cutoff = Date.now() - PRUNE;
  return {
    ropes: [...byId.values()].sort((x, y) => x.createdAt - y.createdAt),
    deleted: [...deleted].filter(([, at]) => at > cutoff).map(([id, at]) => ({ id, at })),
    alias,
  };
}

/** Signature d'une corde, à la précision du lien de partage (5 décimales, ~1 m) :
    deux cordes de même signature sont la même corde. */
export const ropeSig = r => [(+r.lat).toFixed(5), (+r.lng).toFixed(5), r.len, r.name || '',
  r.wind.dir, r.wind.kt, r.h, r.pos, r.sector].join('|');

/** Remplace le carnet local par le résultat d'une fusion, EN GARDANT les objets
    corde existants : la carte tient des références à ces objets dans ses
    gestionnaires de glissement. En substituer des copies laissait la carte
    modifier une corde orpheline — l'ancrage bougeait mais pas ses poignées, et
    le déplacement n'était jamais enregistré. */
export function applyMerged(m) {
  const mine = new Map(state.ropes.map(r => [r.id, r]));
  state.ropes = m.ropes.map(n => {
    const cur = mine.get(n.id);
    if (!cur || cur === n) return n;
    for (const k of Object.keys(cur)) if (!(k in n)) delete cur[k];
    return Object.assign(cur, n);
  });
  state.deleted = m.deleted;
  // une corde fondue avec son doublon : la sélection suit la corde gardée
  if (m.alias?.has(state.sel)) state.sel = m.alias.get(state.sel);
  if (m.alias?.has(state.glide.ropeId)) state.glide.ropeId = m.alias.get(state.glide.ropeId);
  if (!state.ropes.some(r => r.id === state.sel)) state.sel = state.ropes[0]?.id || null;
  if (state.glide.ropeId && !state.ropes.some(r => r.id === state.glide.ropeId))
    state.glide.ropeId = null;
}

export { normState as _normState };
