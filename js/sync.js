/* sync.js — synchro du carnet entre appareils, sans compte.

   Principe : une clé secrète tient lieu d'identité. Elle est générée une fois
   sur un appareil, transmise à l'autre par QR code, et ne quitte jamais le
   client en clair côté stockage (le serveur range sous son SHA-256).

   Le client est « local d'abord » : tout marche hors-ligne, la synchro est un
   rattrapage opportuniste. En cas de conflit, on FUSIONNE (mergeDocs) au lieu
   d'écraser — deux appareils peuvent avoir ajouté des cordes chacun de leur
   côté sans qu'aucune ne soit perdue. */
'use strict';

import { state, mergeDocs, applyMerged, save } from './store.js';

const API = new URL('api/api.php', location.href).href;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // base32 Crockford (sans I L O U)
const KEY_LEN = 26;

export function generateKey() {
  const b = new Uint8Array(KEY_LEN);
  crypto.getRandomValues(b);
  return Array.from(b, x => ALPHABET[x % 32]).join('');
}
export const validKey = k =>
  typeof k === 'string' && new RegExp(`^[${ALPHABET}]{${KEY_LEN}}$`).test(k);

/** lien à mettre dans le QR : la clé reste dans le fragment, donc n'est jamais
    envoyée au serveur ni journalisée par lui */
export function pairingUrl(key = state.sync.key) {
  return location.origin + location.pathname + '#k=' + key;
}

/** clé d'appairage présente dans l'URL ? */
export function keyFromHash(hash = location.hash) {
  const m = /[#&]k=([0-9A-HJ-NP-TV-Z]{26})/.exec(hash || '');
  return m ? m[1] : null;
}

const docOf = () => ({ ropes: state.ropes, deleted: state.deleted });

async function call(url, init) {
  const r = await fetch(url, init);
  let j = null;
  try { j = await r.json(); } catch { /* réponse non JSON */ }
  if (!r.ok) {
    const e = new Error(j?.error || `erreur ${r.status}`);
    e.status = r.status; e.payload = j;
    throw e;
  }
  return j;
}

export async function pull(key = state.sync.key) {
  if (!validKey(key)) throw new Error('clé de synchro absente');
  return call(`${API}?op=pull&key=${key}`);
}

const pushDoc = (key, doc, rev) => call(`${API}?op=push`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ key, doc, rev }),
});

let running = null;

/** Un tour complet : tirer, fusionner, pousser si nécessaire.
    Renvoie {changed, ropes, rev}. Sérialisé : un seul tour à la fois. */
export function syncNow(key = state.sync.key) {
  if (running) return running;
  running = (async () => {
    if (!validKey(key)) throw new Error('clé de synchro absente');
    let { rev, doc } = await pull(key);
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = JSON.stringify(docOf());
      if (doc) applyMerged(mergeDocs(docOf(), doc));
      const after = JSON.stringify(docOf());
      const localChanged = before !== after;
      if (doc && JSON.stringify({ ropes: doc.ropes || [], deleted: doc.deleted || [] }) === after) {
        state.sync = { key, rev, lastAt: Date.now() };     // déjà à jour des deux côtés
        save();
        return { changed: localChanged, ropes: state.ropes.length, rev };
      }
      try {
        const res = await pushDoc(key, docOf(), rev);
        state.sync = { key, rev: res.rev, lastAt: Date.now() };
        save();
        return { changed: localChanged, ropes: state.ropes.length, rev: res.rev };
      } catch (e) {
        if (e.status !== 409) throw e;
        rev = e.payload.rev; doc = e.payload.doc;          // quelqu'un a poussé entre-temps
      }
    }
    throw new Error('synchro : trop de conflits d\'affilée');
  })().finally(() => { running = null; });
  return running;
}

/* ---------- appairage par code court ----------
   Sur iPhone, l'app de l'écran d'accueil a son propre stockage et tout lien
   s'ouvre dans Safari : la clé ne peut y entrer qu'au clavier. Le serveur
   échange donc la clé contre un code de six caractères, valable dix minutes,
   utilisable une fois. */

const post = (op, body) => call(`${API}?op=${op}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
/** → {code, ttl} */
export const offerCode = (key = state.sync.key) => post('offer', { key });
/** → clé */
export const claimCode = async code => (await post('claim', { code })).key;

/** Ce que l'utilisateur a tapé ou collé : un code, une clé, ou un lien #k=.
    → {key} | {code} | null */
export function parsePairInput(text) {
  const raw = (text || '').trim();
  const k = keyFromHash(raw);
  if (k) return { key: k };
  const c = raw.toUpperCase().replace(/[\s\-·.]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (validKey(c)) return { key: c };
  if (/^[0-9A-HJ-NP-TV-Z]{6}$/.test(c)) return { code: c };
  return null;
}

/** synchro différée après une modification locale (évite une requête par clic) */
let timer = null;
export function syncSoon(delay = 4000) {
  if (!validKey(state.sync.key)) return;
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow().catch(() => { /* on retentera */ }); }, delay);
}

export function forgetKey() { state.sync = { key: null, rev: 0, lastAt: 0 }; save(); }
