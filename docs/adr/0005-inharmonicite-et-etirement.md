# ADR 0005 — Modèle de B et courbe d'étirement

- Statut : accepté
- Date : 2026-12-01

## Contexte
L'étirement d'un piano droit dépend de son B, différent de part et d'autre du passage entre
cordes filées et cordes lisses.

## Décision
- B est mesuré sur 6 à 8 cordes seules :
  - les la mesurables de chaque octave ;
  - la dernière corde filée ;
  - la première corde lisse.
- Modèle : `log B` affine par rapport au numéro de touche, en **deux segments** séparés au
  passage, ajustés par moindres carrés.
- Étirement en cents par rapport au tempérament égal, la 3 fixé à 0 :
  - octave centrale la 2–la 3 : on accorde l'octave la 2 sur la paire 4:2, puis on répartit les
    écarts linéairement en log-fréquence ;
  - vers le haut, octave par octave : paire 4:2 jusqu'à do 5, puis 2:1 ;
  - vers le bas : paire 4:2 jusqu'à do 1, puis 6:3 ;
  - pour la paire k·m:k, le partiel 2k de la note basse est égalé au partiel k de la note haute,
    avec les B du modèle.
- La courbe est bornée par une enveloppe plausible de piano droit : de −35 c à la −1 jusqu'à
  +40 c à do 7.
- Si le fit de B est mauvais (R² < 0,8 ou moins de 5 points) ou si la courbe sort de
  l'enveloppe, on se rabat sur une courbe moyenne de type Railsback (table interne).

## Conséquences
L'UI indique la courbe utilisée (« mesurée » ou « moyenne »). Le passage 1 utilise déjà la
courbe, ce qui évite de refaire une remontée.
