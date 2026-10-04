/* Le vent appartient à la corde, la fusion ne perd rien, le lien contient tout. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, makeRope, addRope, removeRope, normRope, mergeDocs, applyMerged,
         encodeShare, decodeShare, activeWind, setActiveWind, selRope, selectRope,
         glideWind, windContext } from '../js/store.js';

const reset = () => {
  state.ropes = []; state.deleted = []; state.sel = null;
  state.freeWind = { dir: 270, kt: 15, src: 'manual', at: null };
  Object.assign(state.glide, { on: false, ropeId: null, from: null, to: null, wp: [] });
  state.view = null;
};

test('chaque corde porte son propre vent', () => {
  reset();
  const a = addRope(36.06, -5.67);              // Tarifa
  a.wind = { dir: 90, kt: 25, src: 'manual', at: null };
  const b = addRope(45.90, 6.90);               // montagne
  b.wind = { dir: 210, kt: 12, src: 'manual', at: null };
  assert.equal(state.ropes[0].wind.dir, 90);
  assert.equal(state.ropes[1].wind.dir, 210);
  // le vent actif suit la sélection
  state.sel = a.id; assert.equal(activeWind().kt, 25);
  state.sel = b.id; assert.equal(activeWind().kt, 12);
  // modifier le vent actif ne touche que la corde sélectionnée
  setActiveWind(300, 8);
  assert.equal(a.wind.dir, 90, 'la première corde est intacte');
  assert.equal(b.wind.dir, 300);
});

test('le plané libre utilise le vent libre, même si une corde est sélectionnée', () => {
  reset();
  const a = addRope(36.06, -5.67);
  a.wind = { dir: 90, kt: 25, src: 'manual', at: null };
  state.freeWind = { dir: 180, kt: 10, src: 'manual', at: null };
  state.glide.on = true; state.glide.ropeId = null;
  assert.equal(glideWind().dir, 180, 'le plané libre ne prend pas le vent de la corde');
  assert.equal(windContext().rope, null, 'et le cadran règle bien le vent libre');
  state.glide.ropeId = a.id;
  assert.equal(glideWind().dir, 90, 'attaché à la corde, il prend son vent');
});

test('sélectionner une corde y rebranche le plané attaché', () => {
  reset();
  const a = addRope(36, -5.6), b = addRope(45.9, 6.9);
  state.glide.on = true; state.glide.ropeId = a.id;
  selectRope(b.id);
  assert.equal(state.glide.ropeId, b.id, 'le plané suit la corde sélectionnée');
  // mais un plané libre reste libre
  state.glide.ropeId = null;
  selectRope(a.id);
  assert.equal(state.glide.ropeId, null);
});

test('sans corde, le vent actif est le vent libre (GlideX seul)', () => {
  reset();
  assert.equal(activeWind().dir, 270);
  setActiveWind(180, 20);
  assert.equal(state.freeWind.dir, 180);
  assert.equal(state.freeWind.kt, 20);
});

test('une nouvelle corde hérite des réglages de la précédente', () => {
  reset();
  const a = addRope(36, -5.6);
  a.len = 420; a.wind = { dir: 90, kt: 25, src: 'forecast', at: 123 };
  const b = addRope(36.1, -5.7);
  assert.equal(b.len, 420, 'longueur héritée');
  assert.equal(b.wind.dir, 90, 'vent hérité');
  assert.equal(b.wind.src, 'manual', 'mais redevenu manuel : ce n\'est plus la prévision de ce spot');
  assert.equal(b.wind.at, null);
});

test('normRope borne les valeurs aberrantes', () => {
  const r = normRope({ lat: 36, lng: -5, len: 99999, wind: { dir: 730, kt: -4 }, pos: 400, h: -5 });
  assert.equal(r.len, 5000);
  assert.equal(r.wind.dir, 10);
  assert.equal(r.wind.kt, 0);
  assert.equal(r.pos, 90);
  assert.equal(r.h, 0);
  assert.equal(normRope({ lat: 'x', lng: 2 }), null);
});

test('fusion : la version la plus récente gagne, corde par corde', () => {
  const base = { id: 'r1', lat: 36, lng: -5, len: 300, wind: { dir: 90, kt: 20 }, updatedAt: 1000, createdAt: 1 };
  const local = { ropes: [{ ...base, len: 350, updatedAt: 2000 }], deleted: [] };
  const remote = { ropes: [{ ...base, wind: { dir: 200, kt: 5 }, updatedAt: 1500 }], deleted: [] };
  const m = mergeDocs(local, remote);
  assert.equal(m.ropes.length, 1);
  assert.equal(m.ropes[0].len, 350, 'la modif locale (plus récente) gagne');
});

test('fusion : une suppression postérieure supprime, antérieure non', () => {
  const rope = { id: 'r1', lat: 36, lng: -5, len: 300, updatedAt: 2000, createdAt: 1 };
  assert.equal(mergeDocs({ ropes: [rope] }, { deleted: [{ id: 'r1', at: 3000 }] }).ropes.length, 0,
    'supprimée après sa dernière modif → disparaît');
  assert.equal(mergeDocs({ ropes: [rope] }, { deleted: [{ id: 'r1', at: 1000 }] }).ropes.length, 1,
    'supprimée puis re-modifiée ailleurs → revient');
});

test('fusion : les cordes des deux côtés sont conservées', () => {
  const m = mergeDocs(
    { ropes: [{ id: 'a', lat: 36, lng: -5, createdAt: 1, updatedAt: 1 }] },
    { ropes: [{ id: 'b', lat: 45, lng: 6, createdAt: 2, updatedAt: 2 }] });
  assert.deepEqual(m.ropes.map(r => r.id), ['a', 'b']);
});

test('supprimer une corde laisse une pierre tombale', () => {
  reset();
  const a = addRope(36, -5.6), b = addRope(36.1, -5.7);
  removeRope(a.id);
  assert.equal(state.ropes.length, 1);
  assert.equal(state.deleted[0].id, a.id);
  assert.equal(state.sel, b.id, 'la sélection retombe sur une corde existante');
});

test('lien de partage : aller-retour complet, vent par corde compris', () => {
  reset();
  const a = addRope(36.0656, -5.6733);
  a.name = 'Bolonia'; a.len = 320; a.h = 90; a.pos = -15;
  a.wind = { dir: 90, kt: 22, src: 'forecast', at: 1 };
  const b = addRope(45.9012, 6.9004);
  b.len = 180; b.wind = { dir: 210, kt: 11, src: 'manual', at: null };
  state.glide.on = true; state.glide.ropeId = a.id; state.glide.margin = 45;
  state.glide.to = { lat: 36.07, lng: -5.66 };
  state.view = { lat: 36.06, lng: -5.67, zoom: 14 };
  const link = encodeShare();
  assert.ok(link.startsWith('#s='));
  assert.ok(!/[%+/=]/.test(link.slice(3)), 'base64url : rien à ré-échapper dans une URL');

  reset();
  assert.equal(decodeShare(link), true);
  assert.equal(state.ropes.length, 2);
  assert.equal(state.ropes[0].name, 'Bolonia');
  assert.equal(state.ropes[0].wind.dir, 90);
  assert.equal(state.ropes[0].wind.kt, 22);
  assert.equal(state.ropes[1].wind.dir, 210, 'la 2e corde garde SON vent');
  assert.equal(state.ropes[0].h, 90);
  assert.equal(state.glide.on, true);
  assert.equal(state.glide.margin, 45);
  assert.equal(state.glide.ropeId, state.ropes[0].id, 'le lien avec la corde est préservé');
  assert.equal(state.view.zoom, 14);
});

test('lien de partage : un contenu invalide ne casse pas l\'app', () => {
  reset();
  assert.equal(decodeShare('#s=pasdubase64!!'), false);
  assert.equal(decodeShare('#autre=1'), false);
  assert.equal(decodeShare(''), false);
  assert.equal(state.ropes.length, 0);
});

test('applyMerged garde une sélection valide', () => {
  reset();
  addRope(36, -5.6);
  applyMerged({ ropes: [normRope({ id: 'z', lat: 1, lng: 2 })], deleted: [] });
  assert.equal(state.sel, 'z');
});

test('applyMerged garde les objets corde existants (la carte y tient des références)', () => {
  reset();
  const a = addRope(36, -5.6), b = addRope(36.1, -5.7);
  const remoteB = { ...normRope(b), len: 777, updatedAt: b.updatedAt + 1000 };
  const fresh = normRope({ id: 'neuve', lat: 1, lng: 2 });
  applyMerged(mergeDocs({ ropes: state.ropes, deleted: [] }, { ropes: [remoteB, fresh], deleted: [] }));
  assert.equal(state.ropes.find(r => r.id === a.id), a, 'corde inchangée : même objet');
  assert.equal(state.ropes.find(r => r.id === b.id), b, 'corde modifiée à distance : même objet');
  assert.equal(b.len, 777, '… mise à jour en place');
  assert.ok(state.ropes.some(r => r.id === 'neuve'));
  // ce que fait la carte pendant un glissement : modifier l'objet qu'elle tient
  a.lat = 40;
  assert.equal(state.ropes.find(r => r.id === a.id).lat, 40);
});

test('fusion : une corde reçue par lien de partage ne double pas celle qu\'on a déjà', () => {
  reset();
  const mine = addRope(36.065612, -5.673344);
  const T = Date.now() - 3600e3;
  mine.name = 'Plage'; mine.createdAt = T; mine.updatedAt = T;
  // ce que produit un lien de partage : coordonnées à 5 décimales, nouvel identifiant
  const copy = normRope({ ...mine, id: 'copie', lat: 36.06561, lng: -5.67334,
                          createdAt: T + 60e3, updatedAt: T + 60e3 });
  state.sel = 'copie';
  const m = mergeDocs({ ropes: state.ropes, deleted: [] }, { ropes: [copy], deleted: [] });
  applyMerged(m);
  assert.equal(state.ropes.length, 1);
  assert.equal(state.ropes[0].id, mine.id, 'la plus ancienne est gardée');
  assert.equal(state.sel, mine.id, 'la sélection suit la corde gardée');
  assert.ok(state.deleted.some(d => d.id === 'copie'), 'la copie est enterrée, pour les autres appareils');
  // l'autre appareil, qui avait la copie, la perd à son tour à la synchro suivante
  const other = mergeDocs({ ropes: [copy], deleted: [] }, { ropes: state.ropes, deleted: state.deleted });
  assert.deepEqual(other.ropes.map(r => r.id), [mine.id]);
});

test('fusion : deux cordes proches mais différentes restent deux', () => {
  reset();
  const a = addRope(36.0656, -5.6733), b = addRope(36.0656, -5.6733);
  b.len = a.len + 50;
  applyMerged(mergeDocs({ ropes: state.ropes, deleted: [] }, {}));
  assert.equal(state.ropes.length, 2);
});
