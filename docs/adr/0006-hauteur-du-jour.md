# ADR 0006 — Choix de la hauteur du jour

- Statut : accepté
- Date : 2026-12-01

## Contexte
Un vieux piano très bas ne supporte pas une remontée complète en un jour.

## Décision
Soit d l'écart du la 3 mesuré (médiane de 3 frappes) à 440 Hz :

| d (cents) | Cible |
|---|---|
| \|d\| < 15 | 440 Hz |
| −50 ≤ d ≤ −15 | d/2 |
| d < −50 | d + 30 |
| d > +15 | **440 Hz** (on redescend, tranché le 2026-12-01) |

`regler({a4_hz})` refuse toute cible au-dessus de `d + 30` c.

## Conséquences
Quand on descend, aucune sur-tension n'est appliquée. La consigne « descendre » est suivie de
« monter un peu » si l'on a dépassé la cible, pour finir en montée, ce qui stabilise la cheville.
