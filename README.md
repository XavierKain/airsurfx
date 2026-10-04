# AirsurfX — fenêtre de vol au bout de la corde, et plané qui voit le relief

**Un carnet de spots qui calcule.** Une carte satellite, des cordes qui portent
chacune *leur* vent, et un plané optionnel qui s'arrête là où le terrain monte.

**Live : [airsurfx.xavier-kain.fr](https://airsurfx.xavier-kain.fr)**

Successeur d'AirSpotX. L'historique du premier prototype AirsurfX reste
disponible sur la branche [`v1-prototype`](https://github.com/XavierKain/airsurfx/tree/v1-prototype).

Trois changements de fond :

| | AirSpotX | AirsurfX |
|---|---|---|
| Vent | un seul, partagé par toutes les cordes | **un par corde** — une corde est un spot |
| Relief | ignoré, sol plat supposé | **pris en compte** : portée, verdict et profil d'altitude |
| Interface | trois onglets de mode (GlideX / AirsurfX / LagoonX) | **une page** ; le plané est une option ; LagoonX supprimé |

---

## Le modèle

### La corde

Une corde = un ancrage, une longueur, **un vent**, et la position du pilote
(hauteur sur la corde + angle dans la fenêtre). La **fenêtre de vol** est le
secteur sous le vent où l'aile reste en pression — un quart de cercle par
défaut (±45°), réglable pour un terrain obstrué.

Le vent appartenant à la corde, deux spots distincts s'affichent côte à côte
avec leurs conditions propres : c'est le cas réel, et c'était la limite de la
version précédente. Toucher une corde — dans la liste ou sur la carte — la
sélectionne, y recentre la vue et bascule le cadran sur son vent.

Sur un même spot on pose souvent plusieurs cordes de longueurs différentes, qui
finissent par se recouvrir. L'**œil** de chaque ligne la retire de la carte sans
la supprimer ; la sélectionner la ramène.

Le pilote étant à la hauteur `h` sur une corde tendue de longueur `L`, sa
distance horizontale à l'ancrage vaut `√(L² − h²)`.

### Le plané

Modèle « cercle décalé », repris du brief GlideX et **vérifié contre ses cas
chiffrés** (`test/glide.test.mjs`) : à vitesse air constante `Vx` et finesse
`f`, l'ensemble des points atteignables pour une perte `Δh` est un cercle de
rayon `R0 = f·Δh` que le vent translate de `R0·k` sous le vent, avec
`k = W/Vx`. Pour une cible donnée :

```
pu = P·û                                     projection sur l'axe du vent
R0 = (√(k²·pu² + (1−k²)·D²) − k·pu) / (1−k²) distance parcourue dans l'air
Δh = R0 / f                                  altitude consommée
```

`R0` ne dépend pas de `f` : on le calcule une fois, puis `Δh` pour la finesse
best **et** pour la finesse prudente. Le verdict de sécurité se lit sur la
prudente.

Le plané fonctionne **avec ou sans corde**, et les deux se règlent au même
endroit : le champ *Départ* choisit une corde ou un point libre. Attaché, il
part de la position 3D du pilote ; libre, d'un point posé sur la carte à une
hauteur sol donnée. Dans les deux cas l'app affiche l'altitude du départ de la
même façon — `sol 1610 m + 180 m = 1790 m`.

L'itinéraire est une liste ordonnée de points : le dernier est l'**arrivée**,
les précédents des **étapes**. Chaque point indique l'altitude du sol sous lui
et la hauteur à laquelle on y arrive (`sol 1356 m · arrivée à 1598 m = 242 m
au-dessus`), ou de combien on passe dessous quand il est hors d'atteinte.

### Le relief — ce qui manquait

L'ancienne version supposait le sol plat à l'altitude d'arrivée. En montagne
elle annonçait « atteignable » un point situé 900 m au-dessus de la
trajectoire.

Deux calculs le corrigent :

- **Zone atteignable** : pour chaque azimut, on avance pas à pas en comparant
  l'altitude restante au sol réel. La progression s'arrête quand la marge
  demandée n'est plus tenue. Le résultat n'est plus un cercle mais un lobe :
  une crête coupe la portée dans sa direction, et la meilleure direction n'est
  plus celle du vent mais celle où le sol descend. L'app affiche donc la
  portée sous le vent **et** la portée maximale avec son cap.
- **Trajet A → B** : le sol est échantillonné tous les 25 m sous chaque
  segment ; on retient la marge minimale et l'endroit où elle se produit. Le
  graphe du bas dessine le terrain, la trajectoire à la finesse prudente et
  celle au best glide.

Relief mondial par tuiles **terrain-RGB AWS Terrarium** — sans clé, CORS
ouvert, ~15 m/pixel à z13. Pas de couverture à trouver, pas de repli à gérer :
ça marche partout. La mer est ramenée à 0 (la bathymétrie n'est pas un sol).

### Le vent réel

Bouton *Prévision à ce spot* : prévision horaire Open-Meteo **à la position de
l'ancrage**, sur 7 jours, avec sélecteur d'échéance (heure locale du spot,
rafales affichées). Le vent retenu est celui de cette corde ; le réglage manuel
reste possible à tout moment.

---

## Sauvegarder, synchroniser, partager

Trois mécanismes distincts, pour trois besoins distincts.

**Local d'abord.** Le carnet vit dans `localStorage`. L'app est une PWA
installable : elle s'ouvre et calcule sans réseau, et les tuiles déjà
consultées restent en cache pour le spot.

**Synchro entre tes appareils — sans compte.** Une clé secrète de 130 bits
tient lieu d'identité. Elle est générée une fois, et l'autre appareil
l'obtient avec un **code de six caractères** (valable dix minutes, usage
unique) ou en scannant un QR code. Le serveur (`api/api.php`, une centaine de
lignes sur l'hébergement mutualisé) range le carnet sous le **SHA-256** de la
clé : la clé elle-même ne touche jamais le disque, et elle voyage dans le
fragment de l'URL, donc n'est ni envoyée au serveur ni journalisée.

En cas de modification des deux côtés, on **fusionne** au lieu d'écraser :
corde par corde, la version la plus récente gagne, et une suppression ne
l'emporte que si elle est postérieure à la dernière modification. Deux
téléphones peuvent avoir ajouté des cordes chacun de leur côté sans qu'aucune
ne soit perdue.

**Pourquoi un code plutôt que le seul QR.** Sur iPhone, l'app ajoutée à l'écran
d'accueil a son propre stockage, séparé de Safari, et un lien ou un QR s'ouvre
*toujours* dans Safari : la clé arrivait dans Safari, jamais dans l'app. La
seule voie d'entrée est le clavier. Le serveur échange donc la clé contre un
code court : le fichier est nommé par le SHA-256 du code, la clé y est chiffrée
(libsodium) avec une clé dérivée du code, et les essais ratés sont limités à
20 par quart d'heure et par IP face à 2³⁰ codes possibles. Le champ accepte
aussi une clé complète ou un lien collé.

**Doublons.** Le lien de partage recrée les cordes avec de nouveaux
identifiants ; reçu sur un appareil qui les avait déjà, ou adopté deux fois, il
en faisait des copies que la synchro propageait partout. La fusion réunit
désormais les cordes identiques au mètre près (`ropeSig`) : la plus ancienne
est gardée, les autres sont enterrées — choix déterministe, donc le même sur
chaque appareil. Les doublons déjà présents disparaissent au chargement et à
la synchro suivante.

> Contrepartie assumée : clé perdue = carnet perdu, et qui a la clé a le
> carnet. C'est le bon compromis pour un carnet de spots, pas pour des données
> sensibles. Le bouton *Exporter* écrit un `.json` de secours.

**Partage à quelqu'un — sans rien installer.** *Copier le lien* produit une URL
qui contient tout l'état (`#s=…`, base64url). Le destinataire n'a besoin
d'aucun compte.

Ouvrir un lien reçu **ne touche pas au carnet local** : les cordes partagées
s'affichent, l'écriture disque est suspendue, et un bandeau propose *Ajouter à
mon carnet* (les cordes sont alors copiées avec de nouveaux identifiants) ou
*Revenir au mien*. C'est aussi pourquoi l'état n'est plus recopié en continu
dans la barre d'adresse comme dans AirSpotX : au rechargement, l'app y relisait
son propre lien et le traitait comme un lien reçu.

---

## Développement

```bash
npm install          # esbuild (regroupement au déploiement) + référence QR des tests
bash dev.sh          # http://localhost:8080 (PHP si présent → synchro locale)
npm test             # modèle de plané, état/fusion/partage, encodeur QR
bash deploy.sh       # regroupe, estampille le service worker, rsync vers o2switch
```

Les modules ES et le service worker exigent `http(s)` : ouvrir `index.html`
directement ne suffit plus.

**Le déploiement regroupe le JavaScript en un seul fichier** (esbuild) : le site
déployé demande quatre fichiers au lieu de dix-huit. Le développement, lui, reste
en modules — c'est l'artefact qui change, pas le code. Le service worker
précharge de même une ressource à la fois, et seulement après le chargement de
la page.

> **Tester la production avec un navigateur piloté : mettre un vrai `User-Agent`.**
> o2switch renvoie `429 Too Many Requests` dès que l'agent contient
> `HeadlessChrome` — sur tous les fichiers sauf le document racine, ce qui donne
> une page blanche très convaincante. Ce n'est **pas** une limite de débit :
> `curl` et un navigateur normal obtiennent 200 au même instant, et le même
> fichier passe de 429 à 200 selon le seul `User-Agent`. C'est le filtre
> anti-robots de l'hébergeur. Le regroupement ci-dessus a d'abord été fait en
> croyant à une rafale de requêtes ; le diagnostic était faux, le gain reste
> réel. Dans les tests Playwright de ce dépôt, passer `userAgent` ou un profil
> `devices[...]` suffit.

### Deux langues

Français et anglais, détectés depuis le navigateur au premier lancement puis
mémorisés. Le balisage statique porte des attributs `data-i18n*`, le texte
produit par le JavaScript passe par `t()` (`js/i18n.js`). Les points cardinaux
et les séparateurs décimaux suivent la langue : `1,5 km` / `SO` en français,
`1.5 km` / `SW` en anglais.

### Piège Leaflet à connaître

**Ne jamais reconstruire une couche pendant qu'on la glisse.** Le glissement
d'un ancrage décrochait au bout de quelques mètres : le gestionnaire `drag`
appelait une reconstruction complète, qui supprimait et recréait le marqueur
tenu par le doigt. Même effet, plus subtil, avec `marker.setIcon()` — il
remplace l'élément DOM, donc changer l'icône de sélection au `dragstart`
décrochait aussi le glissement d'une corde non sélectionnée. D'où, dans
`js/map.js`, la séparation entre `drawRopes()` (reconstruction, changements de
structure) et `updateRopeShapes()` / `applySelectionStyles()` (mise à jour en
place), et le report du changement d'icône au `dragend`.

Deux règles en découlent, chacune apprise sur un bug signalé :

- **une reconstruction qui tombe pendant un glissement est différée** au
  relâchement (`dragOn` / `dragOff`) — une synchro qui rapporte une
  modification de l'autre appareil arrive à n'importe quel moment ;
- **la fusion de synchro garde les objets corde existants** (`applyMerged`
  met à jour en place). Elle les remplaçait par des copies : les gestionnaires
  de la carte modifiaient alors une corde orpheline — le cercle suivait
  l'ancrage, les poignées non, et le déplacement n'était jamais enregistré.

### Organisation

```
js/glide.js      modèle de plané — pur, sans DOM, testé
js/dem.js        relief Terrarium : cache de tuiles, échantillonnage bilinéaire
js/geo.js        géodésie sphérique          js/geomrope.js  fenêtre de vol
js/store.js      état, persistance, lien de partage, fusion
js/i18n.js       français / anglais
js/sync.js       client de synchro            js/qr.js       encodeur QR
js/map.js        carte, cordes, poignées, zone de plané
js/locate.js     position GPS en temps réel (bouton cible, en haut à droite)
js/ui.js         panneau et lectures          js/main.js      démarrage
api/api.php      synchro (fichiers JSON hors racine web)
```

### Tests

`npm test` — 28 tests, dont :

- les **cas chiffrés du brief GlideX** (Bandit 16, 10 kt de cul, cible 500 m →
  `R0` 352 m, `Δh` 44 m, 28,8 s, 62,5 km/h) ;
- le fait que sur sol plat, la portée calculée pas à pas **retrouve exactement**
  le cercle décalé analytique — le code relief et le modèle théorique se
  valident mutuellement ;
- qu'une crête coupe la portée dans sa direction et pas ailleurs ;
- la fusion de carnets : suppressions, conflits, aller-retour du lien de partage ;
- l'encodeur QR, comparé **module par module** à `qrcode-generator` et relu par
  un décodeur indépendant écrit dans le test.

> Note sur le brief : son second cas de validation (« f=9 → arrivée ≈ 663 m »)
> est incohérent avec son propre modèle à Vx=44 km/h, qui impose 660,9 m. Le
> chiffre venait d'un prototype à une autre vitesse. Le test retient la valeur
> que le modèle impose.

---

## Limites

- Pas de boutons de zoom : molette, trackpad et pincement suffisent, et l'écran
  d'un téléphone est précieux.
- **Les finesses sont des estimations.** Flare ne publie aucune polaire
  chiffrée. À recaler sur tes tracklogs ; les champs sont modifiables.
- **Vent uniforme supposé** : ni gradient, ni thermique, ni effet de relief sur
  l'écoulement. En montagne, c'est l'hypothèse la plus fragile du modèle.
- **Relief ~15 m/pixel** : les sommets sont légèrement sous-estimés (Mont Blanc
  lu à 4781 m pour 4808 m). Marge de sécurité en conséquence.
- Le modèle n'est pas borné si le vent dépasse la vitesse air ; l'app le signale.
- **Ne remplace pas le jugement du pilote.**

## Suite possible

1. Recalage des finesses sur tracklogs importés (IGC).
2. Téléchargement délibéré d'un spot pour le hors-ligne total (tuiles + relief).
3. Prise en compte du gradient de vent avec l'altitude.
4. Fenêtres de vol horaires : « quand ce spot est-il volable cette semaine ? »
