# ADR 0012 — Signal de test synthétique, injecté au niveau des trames

- Statut : accepté
- Date : 2026-12-01

## Décision
- Le synthétiseur est dans `core` (pur, graine fixe). Le serveur l'injecte à la place des trames
  micro, au même point d'entrée.
- La 3 dont le 1er partiel sonne à 440·2^(−12/1200) ≈ 436,97 Hz (ADR 0005), B = 4·10⁻⁴, 12 partiels, décroissance double (prompte et
  rémanente) propre à chaque partiel, bruit pour 30 dB de SNR, une frappe toutes les 3 s.
  Le signal commence par 0,5 s de silence, pour que la détection de frappe ait un historique.
- Option : 2e corde à **+3 c** (environ 0,76 battement par seconde sur le 1er partiel), avec une
  frappe toutes les **6 s**. Corrigé le 2026-12-02 : avec +1,5 c (environ 0,38 /s), 2,5
  périodes ne tenaient pas dans une frappe de 3 s.
- `source: "test"` partout. Bandeau permanent « SIGNAL DE TEST ». L'alerte `TEST_SIGNAL` est
  toujours présente.

## Conséquences
Attendu : −12,0 ± 0,3 c, cible du jour proposée à 440 Hz (|d| < 15).
