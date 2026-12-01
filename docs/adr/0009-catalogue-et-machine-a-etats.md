# ADR 0009 — Catalogue fermé de consignes et machine à états par corde

- Statut : accepté
- Date : 2026-12-01

## Décision
- Les consignes sont des **identifiants** (`MONTER`, `DESCENDRE`, `RELACHE_CHEVILLE`,
  `ARRETE_CHEVILLE_LIBRE`, `JOUE_LA_NOTE`, `VERIFIE_TOUCHE`, `FRAPPE_FORT`, `CORDE_VALIDEE`,
  `ETOUFFE_LATERALES`…), associées à un gabarit français avec des emplacements typés (cents,
  hertz, nom de note). Ce sont les seules chaînes que le serveur peut produire.
- Le vocabulaire est neutre : on parle de « corde du milieu », « latérale grave », « latérale
  aiguë ».
- Un test parcourt **toutes** les phrases (gabarits et rendus) et refuse les motifs `horaire`,
  `gauche`, `droite`, `sens`, `aiguille d'une montre` et `tourne(r) vers`, insensibles à la
  casse et aux accents.
- Machine à états par corde : `approach → inTolerance → release → check → validated`. On revient
  à `approach` si la frappe forte sort de la tolérance. Les alertes `stop` (cheville libre,
  stagnation de 20 s, retombée de 2 c ou plus, plus de 30 c au-dessus) préemptent tout état.

## Conséquences
Claude répète `consigne.texte` mot pour mot. Il n'invente jamais de chiffre.
