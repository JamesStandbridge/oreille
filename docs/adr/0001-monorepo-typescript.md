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

## Conséquences
Il n'y a pas d'étape de build pour le serveur ni pour les outils. Si l'effacement des types pose
problème avec les liens symboliques des workspaces, on se rabat sur `tsc -b`. Le spike MCP sert
à le vérifier.
