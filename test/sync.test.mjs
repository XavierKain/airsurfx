/* Ce que l'utilisateur tape dans « J'ai un code » : code, clé ou lien. */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = new URL('https://airsurfx.example/');
const { parsePairInput } = await import('../js/sync.js');
const KEY = '5AVZ3NG7F4R6QWWXSW1GF6D2AJ';

test('code à 6 caractères, tel qu\'on le tape au clavier d\'un téléphone', () => {
  assert.deepEqual(parsePairInput('2QB MPT'), { code: '2QBMPT' });
  assert.deepEqual(parsePairInput(' 2qb-mpt '), { code: '2QBMPT' });
  assert.deepEqual(parsePairInput('OIL123'), { code: '011123' }, 'confusions O/0 et I/L/1');
});

test('clé complète ou lien de synchro collé', () => {
  assert.deepEqual(parsePairInput(KEY), { key: KEY });
  assert.deepEqual(parsePairInput(KEY.toLowerCase()), { key: KEY });
  assert.deepEqual(parsePairInput('https://airsurfx.xavier-kain.fr/#k=' + KEY), { key: KEY });
});

test('le reste est refusé', () => {
  for (const s of ['', 'abc', '2QBMPTX', 'UUUUUU', 'https://airsurfx.xavier-kain.fr/#s=abc'])
    assert.equal(parsePairInput(s), null, s);
});
