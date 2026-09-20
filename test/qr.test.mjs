/* Vérification de l'encodeur QR maison.

   Deux niveaux, parce qu'ils ne prouvent pas la même chose :
   1. À masque forcé, la matrice doit être IDENTIQUE à celle de `qrcode-generator`
      (référence npm, non embarquée dans l'app). Cela valide données, Reed-Solomon,
      entrelacement, squelette, placement et bits de format.
   2. Un décodeur indépendant écrit ici relit la matrice produite (format → masque →
      dé-masquage → dé-entrelacement → octets) et doit retrouver le texte. Cela
      valide aussi le CHOIX du masque, que la référence fait autrement (elle suit
      l'ancienne règle de pénalité JIS, pas celle de l'ISO — les deux donnent des
      QR valides puisque le masque retenu est inscrit dans les bits de format).

   npm i --no-save qrcode-generator && node --test test/qr.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, capacity, toSvg } from '../js/qr.js';

let qrcode = null;
try { qrcode = (await import('qrcode-generator')).default; }
catch { /* référence absente : les tests concernés sont sautés */ }

const TOTAL_CW = [26, 44, 70, 100, 134, 172, 196, 242, 292];
const EC_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2];

const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
  (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
];
const ALIGN = [[], [6,18], [6,22], [6,26], [6,30], [6,34], [6,22,38], [6,24,42], [6,26,46]];

/** carte des modules de fonction — reconstruite ici SANS réutiliser le code testé */
function functionMap(version) {
  const n = version * 4 + 17;
  const f = Array.from({ length: n }, () => new Uint8Array(n));
  const mark = (r0, c0, h, w) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++)
    if (r >= 0 && r < n && c >= 0 && c < n) f[r][c] = 1; };
  mark(0, 0, 9, 9); mark(0, n - 8, 9, 8); mark(n - 8, 0, 8, 9);   // repères + format
  for (let i = 0; i < n; i++) { f[6][i] = 1; f[i][6] = 1; }        // synchro
  for (const r of ALIGN[version - 1]) for (const c of ALIGN[version - 1]) {
    if ((r <= 8 && c <= 8) || (r <= 8 && c >= n - 9) || (r >= n - 9 && c <= 8)) continue;
    mark(r - 2, c - 2, 5, 5);
  }
  if (version >= 7) { mark(0, n - 11, 6, 3); mark(n - 11, 0, 3, 6); }
  return { f, n };
}

/* --- Reed-Solomon de vérification (syndrome nul = mot de code valide) --- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => { let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const gmul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
/** un mot de code RS valide a tous ses syndromes nuls */
function syndromesZero(cw, ecLen) {
  for (let s = 0; s < ecLen; s++) {
    let acc = 0;
    for (const b of cw) acc = gmul(acc, EXP[s]) ^ b;
    if (acc !== 0) return false;
  }
  return true;
}

/** décodeur indépendant : matrice → texte */
function decode(modules, version) {
  const { f, n } = functionMap(version);
  const D = (r, c) => modules[r][c] ? 1 : 0;

  // 1. bits de format (copie 1), MSB en (8,0)
  let fmt = 0;
  for (let i = 0; i < 15; i++) {
    let b;
    if (i < 6) b = D(8, i); else if (i < 8) b = D(8, i + 1);
    else if (i === 8) b = D(7, 8); else b = D(14 - i, 8);
    fmt = (fmt << 1) | b;
  }
  fmt ^= 0x5412;
  const ecLevel = fmt >> 13, mask = (fmt >> 10) & 7;
  assert.equal(ecLevel, 0b01, 'niveau de correction L');

  // 2. dé-masquage + lecture zigzag
  const bits = [];
  let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < n; i++) {
      const row = up ? n - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (f[row][c]) continue;
        bits.push(D(row, c) ^ (MASKS[mask](row, c) ? 1 : 0));
      }
    }
    up = !up;
  }
  const stream = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    stream.push(v);
  }

  // 3. dé-entrelacement
  const nb = BLOCKS[version - 1], ecLen = EC_PER_BLOCK[version - 1];
  const nData = TOTAL_CW[version - 1] - ecLen * nb;
  const sizes = Array.from({ length: nb }, (_, i) =>
    Math.floor(nData / nb) + (i >= nb - nData % nb ? 1 : 0));
  const blocks = sizes.map(s => new Array(s));
  let p = 0;
  for (let i = 0; i < Math.max(...sizes); i++)
    for (let b = 0; b < nb; b++) if (i < sizes[b]) blocks[b][i] = stream[p++];
  const ecs = Array.from({ length: nb }, () => new Array(ecLen));
  for (let i = 0; i < ecLen; i++) for (let b = 0; b < nb; b++) ecs[b][i] = stream[p++];
  for (let b = 0; b < nb; b++)
    assert.ok(syndromesZero([...blocks[b], ...ecs[b]], ecLen), `bloc ${b} : syndromes RS non nuls`);

  // 4. octets → texte
  const cw = blocks.flat();
  const bs = [];
  for (const v of cw) for (let i = 7; i >= 0; i--) bs.push((v >> i) & 1);
  const take = k => { let v = 0; for (let i = 0; i < k; i++) v = (v << 1) | bs.shift(); return v; };
  assert.equal(take(4), 0b0100, 'indicateur de mode octet');
  const len = take(8);
  const out = [];
  for (let i = 0; i < len; i++) out.push(take(8));
  return { text: new TextDecoder().decode(Uint8Array.from(out)), mask, version };
}

const CASES = [
  'A',
  'https://airsurfx.xavier-kain.fr/#k=7F3K2QX9',
  'https://airsurfx.xavier-kain.fr/#k=ZK4M7QW2X8TR5NB3HD6VJC9PLG',
  'x'.repeat(17), 'x'.repeat(18), 'x'.repeat(53), 'x'.repeat(54),
  'x'.repeat(106), 'x'.repeat(134), 'x'.repeat(140), 'x'.repeat(200), 'x'.repeat(230),
  'Dune de Bolonia — corde 320 m, vent 090° 22 kt, é à ü ×',
];

test('capacités v1..v9 en correction L', () => {
  assert.deepEqual([1,2,3,4,5,6,7,8,9].map(capacity), [17,32,53,78,106,134,154,192,230]);
});

test('aller-retour : chaque QR produit se relit correctement', () => {
  for (const text of CASES) {
    const q = encode(text);
    const got = decode(q.modules, q.version);
    assert.equal(got.text, text, `texte relu (v${q.version})`);
    assert.equal(got.mask, q.mask, `masque inscrit dans le format (v${q.version})`);
  }
});

test('aller-retour sur les 8 masques forcés', () => {
  const text = 'https://airsurfx.xavier-kain.fr/#k=7F3K2QX9';
  for (let m = 0; m < 8; m++) {
    const q = encode(text, m);
    assert.equal(q.mask, m);
    assert.equal(decode(q.modules, q.version).text, text, `masque ${m}`);
  }
});

// La référence encode les octets en Latin-1 (charCodeAt & 0xff) et tronque donc
// tout caractère non-ASCII ; nous encodons en UTF-8, ce que lisent les scanners
// modernes. La comparaison se limite donc aux cas ASCII — les accents sont
// couverts par l'aller-retour ci-dessus.
test('identique à qrcode-generator à masque égal (cas ASCII)',
  { skip: qrcode ? false : 'qrcode-generator absent' }, () => {
  for (const text of CASES.filter(t => /^[\x00-\x7f]*$/.test(t))) {
    const mine = encode(text);
    const q = qrcode(mine.version, 'L');
    q.addData(text, 'Byte'); q.make();
    const n = q.getModuleCount();
    assert.equal(n, mine.size, `taille v${mine.version}`);
    // le masque retenu peut différer (heuristique) : on compare à masque imposé
    const refMask = decode(Array.from({ length: n }, (_, r) =>
      Array.from({ length: n }, (_, c) => q.isDark(r, c))), mine.version).mask;
    const same = encode(text, refMask);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      assert.equal(same.modules[r][c], q.isDark(r, c),
        `module (${r},${c}) v${mine.version} masque ${refMask} — « ${text.slice(0, 20)}… »`);
  }
});

test('un texte non-ASCII est encodé en UTF-8, pas tronqué en Latin-1', () => {
  const text = 'é à ü × — °';
  const q = encode(text);
  assert.equal(decode(q.modules, q.version).text, text);
  // la longueur déclarée est bien celle en octets UTF-8, pas en caractères
  assert.ok(new TextEncoder().encode(text).length > [...text].length);
});

test('rejette une charge trop longue', () => {
  assert.throws(() => encode('x'.repeat(231)), /trop longue/);
});

test('le SVG contient un carré par module noir', () => {
  const svg = toSvg('test', { scale: 4, quiet: 4 });
  const { modules, size } = encode('test');
  assert.equal((svg.match(/M\d/g) || []).length, modules.flat().filter(Boolean).length);
  assert.match(svg, new RegExp(`width="${(size + 8) * 4}"`));
});
