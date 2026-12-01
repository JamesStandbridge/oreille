# ADR 0011 — Outils MCP : client mince en stdio

- Statut : accepté
- Date : 2026-12-01

## Décision
- `apps/tools` : serveur MCP stdio (SDK officiel) qui appelle `http://127.0.0.1:4400/api/*`.
  Il n'a aucune logique propre.
- Noms d'outils : `lire_mesure`, `voir_photo`, `regler`. Le nom `régler` est impossible, car les
  noms d'outils MCP sont en ASCII.
- Clés JSON en français sans accents (`etape`, `ecart_cents`, `age_ms`). Les schémas zod sont
  partagés dans `core`.
- Enregistrement en portée projet dans `.mcp.json` (équivalent de `claude mcp add --scope
  project`).
- Si le serveur HTTP ne répond pas, l'outil renvoie une erreur explicite (« serveur Oreille
  arrêté : lance npm start »), jamais un état inventé.

## Conséquences
Le spike valide la chaîne Claude Code → stdio → HTTP avant tout le reste.
