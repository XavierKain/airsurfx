/* main.js — démarrage et enchaînement des cas d'entrée dans l'app :
   ouverture normale, lien d'appairage (#k=), lien partagé (#s=). */
'use strict';

import { state, loadLocal, save, snapshot, decodeShare, applyWing, setSuspended,
         mergeDocs, applyMerged, selRope, newId } from './store.js';
import * as sync from './sync.js';
import { map, fitAll, flyToRope, disarm } from './map.js';
import { refresh, collapse, joinKey } from './ui.js';
import { bus } from './bus.js';
import { t, applyStatic } from './i18n.js';

const $ = id => document.getElementById(id);
const cleanUrl = () => history.replaceState(null, '', location.pathname + location.search);

/* ---------- état local ---------- */
applyStatic();                      // la langue avant tout affichage
loadLocal();
// fond les doublons déjà présents dans le carnet local (voir mergeDocs)
applyMerged(mergeDocs({ ropes: state.ropes, deleted: state.deleted }, {}));
if (!state.glide.vx) applyWing();

/* ---------- consultation d'un lien partagé ----------
   Le carnet local est mis de côté et l'écriture disque suspendue : regarder les
   cordes de quelqu'un ne doit jamais effacer les siennes. Rien n'est adopté
   tant que l'utilisateur ne l'a pas demandé. */
let mine = null;

function enterSharedMode(backup) {
  mine = backup;                       // capturé AVANT que decodeShare n'écrase l'état
  setSuspended(true);
  $('shared').classList.remove('hide');
  $('sharedText').innerHTML = t('share.received', { n: state.ropes.length });
  refresh();
  setTimeout(fitAll, 60);
}
function leaveSharedMode(restore) {
  setSuspended(false);
  if (restore && mine) {
    state.ropes = mine.ropes;
    state.deleted = mine.deleted;
    state.sel = mine.sel;
    state.freeWind = mine.freeWind;
    Object.assign(state.glide, mine.glide);
  }
  mine = null;
  $('shared').classList.add('hide');
  cleanUrl();
  refresh();
}

$('btnAdoptShared').addEventListener('click', () => {
  // Les cordes reçues sont des COPIES : nouveaux identifiants, sinon une synchro
  // ultérieure prendrait celles de l'expéditeur pour des versions des miennes.
  const copies = state.ropes.map(r => ({ ...r, id: newId(), updatedAt: Date.now() }));
  const base = { ropes: mine?.ropes || [], deleted: mine?.deleted || [] };
  setSuspended(false);
  // la fusion écarte les cordes reçues que j'avais déjà : pas de doublon
  const m = mergeDocs(base, { ropes: copies, deleted: [] });
  applyMerged(m);
  const first = copies[0] && (m.alias.get(copies[0].id) || copies[0].id);
  state.sel = first || state.ropes[0]?.id || null;
  mine = null;
  $('shared').classList.add('hide');
  cleanUrl();
  save();
  sync.syncSoon(1000);
  refresh();
  fitAll();
});
$('btnDropShared').addEventListener('click', () => { leaveSharedMode(true); fitAll(); });

/* ---------- appairage ---------- */
function adoptPairingKey(key) {
  cleanUrl();
  joinKey(key);                 // fusionne le carnet distant avec le local
}

/* ---------- lecture du fragment ---------- */
function handleHash(initial) {
  const key = sync.keyFromHash();
  if (key) { adoptPairingKey(key); return true; }
  // la sauvegarde doit être prise AVANT decodeShare, qui remplace state.ropes
  const backup = JSON.parse(JSON.stringify(snapshot()));
  if (decodeShare(location.hash)) { enterSharedMode(backup); return true; }
  if (!initial) cleanUrl();
  return false;
}

const entered = handleHash(true);

// Un lien collé alors que l'app est déjà ouverte ne recharge pas la page : sans
// ça, coller un lien partagé ne ferait rien du tout.
window.addEventListener('hashchange', () => {
  if (mine) leaveSharedMode(true);
  handleHash(false);
});

/* ---------- vue initiale ---------- */
if (!entered) {
  if (state.view) map.setView([state.view.lat, state.view.lng], state.view.zoom);
  else if (state.ropes.length) fitAll();
}

refresh();
if (window.innerWidth < 860 && (state.ropes.length || state.glide.on)) collapse(true);

/* ---------- synchro ---------- */
if (!entered && sync.validKey(state.sync.key)) {
  sync.syncNow().then(r => { if (r.changed) refresh(); }).catch(() => { /* hors-ligne */ });
}
bus.on('refresh-light', () => sync.syncSoon());
bus.on('refresh', () => sync.syncSoon());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || mine) return;
  if (!sync.validKey(state.sync.key)) return;
  sync.syncNow().then(r => { if (r.changed) refresh(); }).catch(() => {});
});

/* ---------- PWA ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* pas bloquant */ });
  });
}

/* ---------- confort ---------- */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  disarm();
  bus.emit('disarm');
});
$('gripRead').addEventListener('dblclick', () => flyToRope(selRope()));
