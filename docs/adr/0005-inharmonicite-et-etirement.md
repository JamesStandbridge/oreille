# ADR 0005 — Modèle de B et courbe d'étirement

- Statut : accepté
- Date : 2026-12-01

## Contexte
L'étirement d'un piano droit dépend de son B, différent de part et d'autre du passage entre
cordes filées et cordes lisses.

## Décision
- **Une hauteur désigne le 1er partiel**, celui qu'on entend et qu'on compare à un diapason :
  « la 3 à 440 Hz » veut dire que le 1er partiel du la 3 sonne à 440 Hz. La fondamentale
  théorique f0 en découle par f0 = f1/√(1+B). Avec B ≈ 8·10⁻⁴, les deux diffèrent d'environ
  0,35 c au la 3 (constaté le 2026-12-02 : sans cette convention, le signal de test lisait −12,33 c).
  La courbe d'étirement est exprimée sur le 1er partiel.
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
  - pour chaque paire, le partiel 2m de la note basse est égalé au partiel m de la note haute,
    avec les B du modèle ;
  - chaque changement de paire (6:3 → 4:2 autour de do 1, 4:2 → 2:1 autour de do 5) est lissé
    par un mélange linéaire sur une octave. Sans ce lissage, la courbe faisait une marche de
    quelques dixièmes de cent (constaté le 2026-12-02).
- La courbe est bornée par une enveloppe plausible de piano droit : de −35 c à la −1 jusqu'à
  +40 c à do 7.
- Si le fit de B est mauvais (R² < 0,8 ou moins de 5 points) ou si la courbe sort de
  l'enveloppe, on se rabat sur une courbe moyenne de type Railsback (table interne).

- La dernière corde filée (`lastWoundKey`) fait partie du profil (étape 0). Par défaut, c'est
  la touche précédant la première note à 3 cordes.

## Conséquences
Avec le modèle de B par défaut, la courbe va de −21,6 c à la −1 jusqu'à +14,9 c à do 7. La seule
marche restante, environ 0,4 c, est au passage cordes filées / cordes lisses, où B change
réellement.

L'UI indique la courbe utilisée (« mesurée » ou « moyenne »). Le passage 1 utilise déjà la
courbe, ce qui évite de refaire une remontée.
