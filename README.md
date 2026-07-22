# AirsurfX — fenêtre de vol au bout de la corde

Visualise sur carte satellite **la zone nécessaire pour voler attaché à une corde** :
on pose le point d'ancrage, on règle la longueur de corde et la direction du vent,
et AirsurfX affiche le **demi-cercle sous le vent** — la fenêtre de vol réellement
utilisable avec cette corde et ce vent.

**Live : [airsurfx.xavier-kain.fr](https://airsurfx.xavier-kain.fr)** — ouvrir
`index.html` dans un navigateur suffit aussi (aucune clé API).

## Ce que ça fait

- **Carte** (satellite Esri / plan OSM) : chaque clic pose une **corde** — un
  point d'ancrage déplaçable avec sa longueur et son vent propres. Recherche de
  lieu (Nominatim), géolocalisation.
- **Plusieurs cordes** sur la même carte : liste dans le panneau, sélection au
  clic (carte ou liste), suppression ✕. La longueur de chaque corde est
  **écrite sur la carte** (« 300 m »).
- **Partage** : le bouton 🔗 copie un lien qui contient toutes les cordes
  (`#s=lat,lng,corde,vent;…&v=…`) — l'ouvrir restaure exactement la carte.
  L'URL de la barre d'adresse reste toujours à jour.
- **Corde** : curseur 100–1000 m + saisie libre jusqu'à 5 km.
- **Vent** : cadran boussole draggable + saisie en degrés (convention météo :
  direction d'où vient le vent), flèche orange sur la carte.
- **Fenêtre de vol** : cercle pointillé = portée totale de la corde ; demi-cercle
  rempli = moitié **sous le vent** de l'ancrage, seule zone où l'aile reste en
  pression. Lectures : portée sous le vent, largeur travers, surface.
- **Poignée orange** au bord du demi-cercle sélectionné : la faire glisser règle
  d'un seul geste longueur de corde **et** direction du vent.
- Cordes et vue mémorisées (localStorage), interface mobile (tiroir).

## Développement

Prototype monofichier vanilla JS + Leaflet, thème sombre instrument
(conventions GlideX/LagoonX). Pas de build : éditer `index.html`, recharger.

Géométrie sphérique (destination / distance-cap) pour que le cercle reste
exact à toutes les latitudes et toutes les longueurs de corde.

## Déploiement

```bash
bash deploy.sh   # rsync vers o2switch → airsurfx.xavier-kain.fr
```

## Roadmap

1. Vent réel du spot (Open-Meteo) pré-rempli sur le cadran.
2. Marge de sécurité paramétrable (zone tampon autour du demi-cercle).
3. Noms personnalisés par corde.
4. Secteur réglable (< 180°) pour terrain obstrué.
