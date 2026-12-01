# ADR 0004 — Chaîne de mesure : partiels, fit f0/B, partiel de référence

- Statut : accepté
- Date : 2026-12-01

## Contexte
Il faut ±0,5 c de la −1 à do 7 avec un micro de MacBook, qui capte mal sous 100 Hz, sur des
cordes inharmoniques.

## Décision
- Détection de frappe par flux spectral, avec un seuil adaptatif (médiane glissante + k·MAD).
  Le transitoire est ignoré pendant 80 ms (réglable de 60 à 100 ms).
- Fenêtre de Blackman, dont la longueur dépend de f0 : 1,0 s (< 55 Hz), 0,6 s (< 110 Hz),
  0,35 s (< 440 Hz), 0,2 s (< 1760 Hz), 0,12 s au-delà. Zéro-padding ×4. Interpolation
  quadratique du pic sur le log-module. La réassignation n'est retenue que si les tests
  n'atteignent pas ±0,5 c.
- Recherche de chaque partiel n autour de `n·f0·√(1+B·n²)`, à ±150 c, avec un SNR local minimal
  de 10 dB.
- Fit pondéré par le SNR : `y = (fn/n)²`, `x = n²`, `y = a + b·x`, d'où `f0 = √a` et `B = b/a`.
  Il faut au moins 3 partiels, sinon on utilise le partiel de référence seul avec le B du modèle.
- Écart = `1200·log2(f_ref_mesurée / f_ref_cible)`. Partiel de référence : 6e sous 55 Hz, 4e de
  55 à 110 Hz, 2e de 110 à 220 Hz, 1er au-delà.
- Confiance = produit de trois scores :
  - nombre de partiels ;
  - résidu du fit ;
  - stabilité (écart-type des 3 dernières estimations ≤ 0,5 c).

  Seuil : 0,6.
- Battements : démodulation complexe à la fréquence du partiel (passe-bas à 10 Hz), log de
  l'enveloppe, tendance linéaire retirée, recherche du pic de 0,2 à 8 Hz. Il faut au moins
  2,5 périodes, donc on affiche « battements lents » tant que la durée est insuffisante.

## Conséquences
Le cœur est entièrement testable avec un synthétiseur déterministe (bruit à graine fixe).
