/* qr.js — encodeur QR minimal : mode octet, correction L, versions 1 à 9
   (jusqu'à 230 octets — largement assez pour une URL d'appairage).

   Écrit à la main plutôt qu'importé d'un CDN : l'app est une PWA hors-ligne,
   une dépendance réseau au moment où l'on appaire un téléphone serait absurde.
   Vérifié bit à bit contre `qrcode-generator` (voir test/qr.test.mjs). */
'use strict';

// tables version 1..9, correction L
const TOTAL_CW = [26, 44, 70, 100, 134, 172, 196, 242, 292];
const EC_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

export const capacity = v => TOTAL_CW[v - 1] - EC_PER_BLOCK[v - 1] * BLOCKS[v - 1] - 2;

/* ---- arithmétique GF(256) ---- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const mul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

/** polynôme générateur ∏(x − α^i), coefficient dominant en tête (g[0] = 1) —
    c'est cet ordre qu'attend la division ci-dessous. */
function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const ng = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      ng[j] ^= g[j];                       // × x
      ng[j + 1] ^= mul(g[j], EXP[i]);      // × α^i
    }
    g = ng;
  }
  return g;
}
function rsEncode(data, ecLen) {
  const g = rsGenerator(ecLen), res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const f = res[i];
    if (!f) continue;
    for (let j = 0; j <= ecLen; j++) res[i + j] ^= mul(g[j], f);
  }
  return res.slice(data.length);
}

/* ---- format & version ---- */
function bch15(fmt) {                    // BCH(15,5) des 5 bits d'information
  let d = fmt << 10;
  for (let i = 4; i >= 0; i--) if (d & (1 << (i + 10))) d ^= 0x537 << i;
  return ((fmt << 10) | d) ^ 0x5412;
}
function bch18(ver) {                    // BCH(18,6), versions ≥ 7
  let d = ver << 12;
  for (let i = 5; i >= 0; i--) if (d & (1 << (i + 12))) d ^= 0x1f25 << i;
  return (ver << 12) | d;
}

/* ---- encodage ---- */
function toBytes(str) {
  const out = [];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
    else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | (c >> 6) & 63, 0x80 | c & 63);
    else out.push(0xf0 | c >> 18, 0x80 | (c >> 12) & 63, 0x80 | (c >> 6) & 63, 0x80 | c & 63);
  }
  return out;
}

function dataCodewords(bytes, version) {
  const nData = TOTAL_CW[version - 1] - EC_PER_BLOCK[version - 1] * BLOCKS[version - 1];
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(0b0100, 4);                       // mode octet
  push(bytes.length, 8);                 // compteur (8 bits pour v1..9)
  for (const b of bytes) push(b, 8);
  for (let i = 0; i < 4 && bits.length < nData * 8; i++) bits.push(0);   // terminateur
  while (bits.length % 8) bits.push(0);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    cw.push(v);
  }
  const PAD = [0xec, 0x11];
  for (let i = 0; cw.length < nData; i++) cw.push(PAD[i % 2]);
  return cw;
}

function interleave(cw, version) {
  const nb = BLOCKS[version - 1], ecLen = EC_PER_BLOCK[version - 1];
  const nData = cw.length;
  const short = Math.floor(nData / nb), extra = nData % nb;
  const blocks = [], ecs = [];
  let p = 0;
  for (let i = 0; i < nb; i++) {
    const len = short + (i >= nb - extra ? 1 : 0);
    const b = cw.slice(p, p + len); p += len;
    blocks.push(b); ecs.push(rsEncode(Uint8Array.from(b), ecLen));
  }
  const out = [];
  for (let i = 0; i < Math.max(...blocks.map(b => b.length)); i++)
    for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

/* ---- matrice ---- */
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
  (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
  (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
];

function skeleton(version) {
  const n = version * 4 + 17;
  const m = Array.from({ length: n }, () => new Int8Array(n).fill(-1));   // -1 = libre
  const set = (r, c, v) => { if (r >= 0 && r < n && c >= 0 && c < n) m[r][c] = v; };
  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const dark = inside && (r === 0 || r === 6 || c === 0 || c === 6 ||
                              (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      set(r0 + r, c0 + c, dark ? 1 : 0);
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { m[6][i] = i % 2 === 0 ? 1 : 0; m[i][6] = i % 2 === 0 ? 1 : 0; }
  for (const r of ALIGN[version - 1]) for (const c of ALIGN[version - 1]) {
    if ((r <= 8 && c <= 8) || (r <= 8 && c >= n - 9) || (r >= n - 9 && c <= 8)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++)
      set(r + dr, c + dc, (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)) ? 1 : 0);
  }
  m[n - 8][8] = 1;                                     // module noir permanent
  for (let i = 0; i < 9; i++) {                        // réservation format
    if (m[8][i] === -1) m[8][i] = 0;
    if (m[i][8] === -1) m[i][8] = 0;
  }
  for (let i = 0; i < 8; i++) m[8][n - 1 - i] = 0;      // ligne 8 à droite
  for (let i = 0; i < 7; i++) m[n - 1 - i][8] = 0;      // colonne 8 en bas (hors module noir)
  const reserved = m.map(row => row.map(v => v !== -1));
  if (version >= 7) {
    const vb = bch18(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >> i) & 1, r = Math.floor(i / 3), c = i % 3;
      m[r][n - 11 + c] = bit; m[n - 11 + c][r] = bit;
      reserved[r][n - 11 + c] = true; reserved[n - 11 + c][r] = true;
    }
  }
  return { m, n, reserved };
}

function placeData(m, n, reserved, bytes) {
  const bits = [];
  for (const b of bytes) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  let bi = 0, up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;                              // colonne de synchro
    for (let i = 0; i < n; i++) {
      const row = up ? n - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        m[row][c] = bi < bits.length ? bits[bi++] : 0;
      }
    }
    up = !up;
  }
}

function penalty(m, n) {
  let p = 0;
  const runScore = line => {
    let s = 0, run = 1;
    for (let i = 1; i < n; i++) {
      if (line[i] === line[i - 1]) { run++; if (run === 5) s += 3; else if (run > 5) s++; }
      else run = 1;
    }
    return s;
  };
  for (let r = 0; r < n; r++) p += runScore(m[r]);
  for (let c = 0; c < n; c++) p += runScore(m.map(row => row[c]));
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++)
    if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
  const PAT = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  for (let r = 0; r < n; r++) for (let c = 0; c <= n - 11; c++) {
    let ok = true, ok2 = true;
    for (let k = 0; k < 11; k++) { if (m[r][c + k] !== PAT[k]) ok = false; if (m[r][c + k] !== PAT[10 - k]) ok2 = false; }
    if (ok || ok2) p += 40;
  }
  for (let c = 0; c < n; c++) for (let r = 0; r <= n - 11; r++) {
    let ok = true, ok2 = true;
    for (let k = 0; k < 11; k++) { if (m[r + k][c] !== PAT[k]) ok = false; if (m[r + k][c] !== PAT[10 - k]) ok2 = false; }
    if (ok || ok2) p += 40;
  }
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) dark += m[r][c];
  p += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
  return p;
}

function applyFormat(m, n, mask) {
  const bits = bch15((0b01 << 3) | mask);              // 01 = correction L
  // i = 0 porte le bit de POIDS FORT : la chaîne normative se lit de (8,0) vers (0,8).
  for (let i = 0; i < 15; i++) {
    const b = (bits >> (14 - i)) & 1;
    if (i < 6) m[8][i] = b;
    else if (i < 8) m[8][i + 1] = b;
    else if (i === 8) m[7][8] = b;
    else m[14 - i][8] = b;
    // 2e copie : bits 0-6 en colonne 8 (bas), bits 7-14 en ligne 8 (droite).
    // La coupure est à 7 — pas 8 : (n−8, 8) est le module noir permanent.
    if (i < 7) m[n - 1 - i][8] = b;
    else m[8][n - 15 + i] = b;
  }
}

/** encode une chaîne → matrice de booléens (true = module noir).
    `forceMask` sert aux tests ; sinon le masque de pénalité minimale est choisi. */
export function encode(text, forceMask = null) {
  const bytes = toBytes(text);
  let version = 0;
  for (let v = 1; v <= 9; v++) if (bytes.length <= capacity(v)) { version = v; break; }
  if (!version) throw new Error('charge trop longue pour un QR v9/L (' + bytes.length + ' octets)');

  const cw = interleave(dataCodewords(bytes, version), version);
  const { m, n, reserved } = skeleton(version);
  placeData(m, n, reserved, cw);

  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    if (forceMask !== null && mask !== forceMask) continue;
    const t = m.map(r => Int8Array.from(r));
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (!reserved[r][c] && MASKS[mask](r, c)) t[r][c] ^= 1;
    applyFormat(t, n, mask);
    const p = penalty(t, n);
    if (!best || p < best.p) best = { p, t, mask };
  }
  return { version, size: n, mask: best.mask,
           modules: best.t.map(r => Array.from(r, v => v === 1)) };
}

/** rendu SVG, `quiet` modules de marge blanche (4 = norme) */
export function toSvg(text, { scale = 6, quiet = 4, dark = '#0c1311', light = '#ffffff' } = {}) {
  const { modules, size } = encode(text);
  const dim = (size + quiet * 2) * scale;
  let path = '';
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
    if (modules[r][c]) path += `M${(c + quiet) * scale} ${(r + quiet) * scale}h${scale}v${scale}h-${scale}z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges">`
    + `<rect width="${dim}" height="${dim}" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}
