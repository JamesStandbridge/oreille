# Oreille

Assistant d'accord de piano droit, local, en français. Le périmètre est dans `docs/SCOPE.md` et
les décisions dans `docs/adr/`. Lis-les avant de modifier un comportement. Une nouvelle décision
structurante demande un nouvel ADR (modèle : `docs/adr/0000-modele.md`).

## Commandes

```bash
npm install          # une fois
npm start            # build de l'UI puis serveur sur http://127.0.0.1:4400
npm run build        # build de l'UI seule (apps/ui/dist)
npm run dev          # serveur + Vite en mode développement
npm test             # vitest, tous les workspaces
npm run coverage     # couverture (core : 100 % exigé)
npm run typecheck    # tsc --noEmit strict, tous les workspaces
```

Avant de déclarer une tâche finie : `npm run typecheck && npm test` doivent passer au vert.

**Shell de l'agent :** le chargement différé de nvm du `.zshrc` définit des fonctions `node`,
`npm` et `npx` qui partent en boucle dans le shell des outils. Préfixe chaque commande avec :
`unset -f node npm npx nvm 2>/dev/null; export PATH="$HOME/.nvm/versions/node/v24.9.0/bin:$PATH";`
La CLI `claude` n'est pas dans ce PATH : le MCP est déclaré dans `.mcp.json`.

**npm :** `vite` est déclaré explicitement à la racine. Sinon, npm 11 efface le binaire natif de
rolldown à la deuxième installation (`Cannot find native binding`). En cas de doute :
`rm -rf node_modules package-lock.json && npm install`.

## Structure

```
packages/core   pur : DSP, modèle du piano, étirement, consignes, machine à états, schémas zod
apps/server     node:http + ws, 127.0.0.1:4400, session, sécurité, signal de test
apps/ui         Svelte 5 + Vite, capture AudioWorklet, affichage seulement ;
                importe `@oreille/core/browser` (sans zod), et les types depuis `@oreille/core`
apps/tools      serveur MCP stdio, client mince de /api
data/           session.json, last-photo.* (ignoré par git, jamais d'audio)
```

## Conventions

- TypeScript strict avec `erasableSyntaxOnly` : pas d'`enum` ni de `namespace`, mais des unions
  de littéraux et des objets `as const`. Imports relatifs avec l'extension `.ts`.
- Identifiants en anglais. Textes visibles en français, **uniquement** via le catalogue de
  consignes (`core/src/instructions`) ou les libellés de l'UI.
- `core` n'importe rien de `node:*` ni du DOM. Le temps et l'aléa sont passés en paramètres.
- Unités dans les noms : `freqHz`, `offsetCents`, `durationMs`, `beatsPerSec`.
- Tests d'abord pour `core` : écrire le test sur un signal synthétique, puis le code.
- Dépendances limitées à typescript, svelte, vite, vitest, zod, ws et @modelcontextprotocol/sdk.
  Toute autre dépendance exige un ADR.
- Aucun appel réseau sortant, aucune ressource externe (CDN, polices web). Un test le vérifie.
- Pas de `console.log` laissé dans le code. Le serveur journalise sur stderr, de façon
  structurée et sobre.
- Messages de commit en anglais, impératif, une ligne de résumé.

## Règles de sécurité (ADR 0003)

`listen` uniquement sur `127.0.0.1`. Contrôle des en-têtes Host et Origin à chaque requête et à
chaque upgrade WebSocket. CSP `default-src 'self'`. Ne jamais affaiblir ces contrôles, même en
mode dev, sauf pour l'origine Vite explicitement listée.

## Règles de coaching (pendant l'accord)

Quand James accorde et me demande de l'aide, j'applique ces règles **sans exception** :

1. **Avant chaque consigne, j'appelle `lire_mesure`** et je répète `consigne.texte` **mot pour
   mot**. Je n'invente ni n'arrondis aucun chiffre. Je ne calcule pas de cents moi-même.
2. Si `mesure` vaut `null` ou si `mesure.age_ms > 2000`, je dis seulement « Joue la note ».
3. Si `mesure.confiance` est sous le seuil, je dis « Mesure instable, rejoue la note » et je ne
   donne aucune direction.
4. Si `source` vaut `"test"`, je le rappelle : « (signal de test, pas ton piano) ».
5. **Jamais de sens de rotation de la clé** : ni horaire, ni gauche, ni droite, ni « dans ce
   sens ». Je dis seulement « monte » ou « descends » (la hauteur), puis « relâche la cheville ».
6. Si une alerte `ARRETE_*` est présente, ou si James dit que la cheville tourne dans le vide,
   je dis « **Arrête.** » d'abord, puis le texte de l'alerte. Je n'encourage jamais à forcer.
7. `voir_photo` sert à vérifier la pose des sourdines et la position de la clé sur la cheville.
   La photo ne dit **jamais** si une corde est juste.
8. `regler` : je n'appelle cet outil qu'à la demande de James, et je relaie tel quel un refus
   motivé du serveur.
9. Je parle court : une consigne à la fois, phrases brèves, lisibles à distance du piano.
