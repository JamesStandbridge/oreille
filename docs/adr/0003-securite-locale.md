# ADR 0003 — Sécurité : boucle locale stricte

- Statut : accepté
- Date : 2026-12-01

## Contexte
Une page web quelconque ouverte dans le navigateur ne doit pas pouvoir piloter le serveur ni
lire le micro ou les photos, y compris par *DNS rebinding*.

## Décision
- `listen(4400, '127.0.0.1')` uniquement.
- **Host** : la requête est refusée (421) si `Host` n'est pas exactement `127.0.0.1:4400` ou
  `localhost:4400`.
- **Origin** : refus (403) si l'en-tête est présent et n'est pas `http://127.0.0.1:4400` ou
  `http://localhost:4400` (ou l'origine Vite en mode dev). Il est obligatoire pour l'upgrade
  WebSocket. Il est toléré s'il est absent pour les requêtes HTTP : c'est le cas du client MCP
  Node.
- Les requêtes qui modifient l'état sont en `POST` avec `Content-Type: application/json`, ce qui
  force un pré-vol CORS. Aucun en-tête CORS n'est émis.
- En-têtes : `Content-Security-Policy: default-src 'self'; img-src 'self' blob: data:;
  media-src 'self' blob:`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy` limité à camera et microphone pour self.
- Pas de requête sortante : aucun `fetch` ni `http.request` sortant dans le code serveur, contrôlé
  par un test qui cherche ces appels dans les sources. Polices système uniquement.

## Conséquences
L'UI n'embarque pas zod. Au chargement, zod v4 essaie `new Function` pour savoir s'il peut
compiler ses validateurs ; la CSP le bloque, à raison, et le navigateur le signale. L'UI importe
donc ses fonctions de `@oreille/core/browser`, une entrée sans zod (constaté le 2026-12-02 ; un
test l'impose).

Les tests d'intégration vérifient les refus (Host, Origin, upgrade WebSocket sans Origin).
