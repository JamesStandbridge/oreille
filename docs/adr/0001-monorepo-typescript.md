# ADR 0001 — Monorepo TypeScript, npm workspaces, dépendances minimales

- Statut : accepté
- Date : 2026-12-01

## Contexte
Le projet doit être construit en une journée, rester propre, et le DSP doit être testable
en isolation.

## Décision
- npm workspaces : `packages/core`, `apps/server`, `apps/ui`, `apps/tools`.
- Dépendances limitées à : typescript, svelte, vite, vitest, zod, ws, @modelcontextprotocol/sdk.
  Pas de linter ni de formateur externe : `tsc --noEmit` strict fait foi.
- Node exécute le TypeScript directement par effacement des types (*type stripping*, actif par
  défaut depuis Node 22.18). Le `tsconfig` impose `erasableSyntaxOnly`, donc ni `enum` ni
  `namespace` : unions de littéraux et objets `as const`.
- Les imports relatifs portent l'extension `.ts`.
- Node 24 LTS est fixé par `.nvmrc`, avec `engines.node >= 22`.
- `core` est pur : pas d'import de `node:*`, pas d'horloge ni d'aléa implicites (injectés).

- Paquets d'outillage acceptés en plus de la liste, sans code à l'exécution : `@types/node` et
  `@types/ws` (types), `@sveltejs/vite-plugin-svelte` (plugin officiel, indispensable pour
  Svelte avec Vite), `@vitest/coverage-v8` (couverture de vitest, pour exiger 100 % sur `core`). `vite` est déclaré à la racine pour contourner un bug de npm 11 sur les
  binaires natifs optionnels.

## Conséquences
Il n'y a pas d'étape de build pour le serveur ni pour les outils. **Vérifié par le spike
(2026-12-01)** : Node 24 exécute `apps/server` et `apps/tools`, qui importent `@oreille/core`
via le lien symbolique du workspace, sans build. TypeScript 7.0 sert au typecheck.
