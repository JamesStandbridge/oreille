# ADR 0012 — Signal de test synthétique, injecté au niveau des trames

- Statut : accepté
- Date : 2026-12-01

## Décision
- Le synthétiseur est dans `core` (pur, graine fixe). Le serveur l'injecte à la place des trames
  micro, au même point d'entrée.
- La 3 à 440·2^(−12/1200) Hz, B = 4·10⁻⁴, 12 partiels, décroissance double (prompte et
  rémanente) propre à chaque partiel, bruit pour 30 dB de SNR, une frappe toutes les 3 s.
- Option : 2e corde à +1,5 c (battements d'environ 0,4 /s sur le 1er partiel).
- `source: "test"` partout. Bandeau permanent « SIGNAL DE TEST ». L'alerte `TEST_SIGNAL` est
  toujours présente.

## Conséquences
Attendu : −12,0 ± 0,3 c, cible du jour proposée à 440 Hz (|d| < 15).
