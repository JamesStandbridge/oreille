# ADR 0010 — Persistance de session en JSON atomique

- Statut : accepté
- Date : 2026-12-01

## Décision
- `data/session.json`, versionné par `schemaVersion` et validé par zod au chargement.
- Écriture : `session.json.tmp`, puis `fsync`, puis `rename`, puis `fsync` du dossier. Elle est
  débouncée à 250 ms, et immédiate à chaque validation de corde.
- `data/last-photo.jpg` et `data/last-photo.json` (horodatage, note) sont écrasés à chaque prise.
- Aucun audio n'est persisté.

## Conséquences
Le test de reprise lance le serveur, fait des écritures, envoie `SIGKILL`, relance le serveur,
puis compare l'état.
