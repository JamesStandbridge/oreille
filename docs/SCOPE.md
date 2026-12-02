# Oreille — périmètre

Assistant d'accord pour **un** piano droit (Pleyel, 85 ou 88 touches), utilisé en une journée
par un pianiste sans expérience d'accord, sur un MacBook Pro M3, avec Claude Code en coach
via des outils MCP.

Statut : validé le 2026-12-01. Toute décision structurante est tracée dans `docs/adr/`.

## 1. Contraintes non négociables

| Domaine | Règle |
|---|---|
| Exécution | Application locale, interface en français, sur ce Mac. Pas de publication ni de déploiement. |
| Réseau | Le serveur écoute **uniquement** sur `127.0.0.1:4400`. Il contrôle les en-têtes `Host` et `Origin` et envoie la CSP `default-src 'self'`. Aucune requête sortante, aucune ressource externe (polices système). Voir ADR 0003. |
| Données | Le son et les photos ne quittent pas la machine. L'audio n'est **jamais** enregistré. Seule la dernière photo est gardée. |
| Capteurs | Le micro mesure. La caméra est optionnelle (sourdines, chevilles) : l'app est complète sans elle. |
| Capture micro | `echoCancellation`, `noiseSuppression` et `autoGainControl` sont à `false`, vérifiés par `track.getSettings()`, avec un avertissement si une contrainte n'est pas respectée. L'app rappelle de régler le mode micro de macOS sur « Standard » ou « Large spectre », jamais « Isolation de la voix ». Chrome est recommandé. |
| Acoustique | Il faut tenir compte de l'inharmonicité et de la courbe d'étirement. Ce n'est pas un accordeur de guitare. |
| Consignes | Jamais de sens de rotation de la clé. On dit « monter » ou « descendre » (la hauteur), puis « relâche la cheville ». Si une cheville tourne dans le vide, on dit « Arrête ». |

## 2. Architecture

Monorepo TypeScript avec npm workspaces (ADR 0001). Les identifiants sont en anglais, l'interface en français.

```
packages/core   DSP, modèle du piano, étirement, catalogue de consignes, machine à états.
                Pur, sans I/O, couvert à 100 % par vitest.
apps/server     Node ≥ 22, node:http + ws, 127.0.0.1:4400. Source de vérité de la session.
                Le DSP tourne ici. Persistance JSON atomique.
apps/ui         Svelte 5 + Vite. AudioWorklet → trames PCM Float32 48 kHz mono en WebSocket.
                Affichage seulement : aucune logique d'accord.
apps/tools      Serveur MCP stdio (SDK officiel), client mince de l'API HTTP locale.
```

Dépendances autorisées : `typescript`, `svelte`, `vite`, `vitest`, `zod`, `ws`,
`@modelcontextprotocol/sdk`. Rien d'autre sans ADR.

Flux : micro (ou signal de test) → trames → serveur (détection de frappe → analyse → fit f0/B
→ écart → machine à états → consigne) → état diffusé à l'UI (WebSocket) et lu par MCP (HTTP).

## 3. Chaîne de mesure (ADR 0004)

1. **Frappe** : flux d'énergie spectrale (*spectral flux*) avec seuil adaptatif. Les 80 ms
   suivant l'attaque sont ignorées (réglable de 60 à 100 ms).
2. **Fenêtre adaptée au registre** : de 1,0 s dans l'extrême grave à 0,12 s dans l'aigu,
   fenêtre de Blackman, zéro-padding ×4.
3. **Note verrouillée** : les partiels sont cherchés autour de `n·f0·√(1+B·n²)` (B du modèle).
   La série entière est d'abord calée dans ±150 c, puis chaque partiel est retenu si son SNR
   local atteint 15 dB. La précision sous le bin vient d'une interpolation
   quadratique sur le log-module.
4. **Fit** : régression linéaire pondérée par le SNR de `(fn/n)² = f0² + f0²·B·n²`, qui donne
   f0 et B.
5. **Écart** en cents sur le **partiel de référence** du registre, comparé à la fréquence cible
   de ce même partiel :

   | f0 nominale | Partiel de réf. |
   |---|---|
   | < 55 Hz (la −1 à la 0) | 6e |
   | 55–110 Hz | 4e |
   | 110–220 Hz | 2e |
   | ≥ 220 Hz | 1er |
6. **Confiance** ∈ [0, 1] : nombre de partiels retenus, résidu du fit, stabilité entre fenêtres
   successives. Sous 0,6, l'app affiche « Mesure instable », sans aiguille. `mesure` reste
   présente dans l'API, avec la confiance.
7. **Battements** : démodulation complexe d'un partiel en bande étroite, enveloppe log,
   décroissance retirée par régression linéaire, recherche de la modulation entre 0,2 et 8 /s.
   La tendance sur plusieurs frappes donne « ça ralentit » ou « ça accélère ».

## 4. Étapes guidées

| # | Étape | Sortie |
|---|---|---|
| 0 | **Profil** : 85 ou 88 touches, première note à 2 cordes, première note à 3 cordes, dernière corde filée (cuivre), protocole de sourdine (coins par défaut). | `profile` |
| 1 | **Écoute du la 3 (A4)** : médiane de 3 frappes. | `a4MeasuredCents` |
| 2 | **Hauteur du jour** (ADR 0006). Avec d l'écart à 440 Hz en cents : \|d\| < 15 → 440 ; −50 ≤ d ≤ −15 → d/2 ; d < −50 → d + 30 ; **d > +15 → 440 (on redescend)**. La cible est affichée en Hz et en cents. | `a4TargetHz` |
| 3 | **Inharmonicité** : 6 à 8 cordes seules (les la de chaque octave mesurables, la dernière corde filée, la première corde lisse). Modèle log-linéaire de B en deux segments. Courbe d'étirement (ADR 0005). | `bModel`, `stretch` |
| 4 | **Accord** (ADR 0007) : passage 1, remontée grossière de **toutes** les cordes, chacune seule, le milieu d'abord, ±5 c, avec sur-tension ; passage 2, finition des cordes du milieu, ±1 c au centre, plus large aux extrémités ; puis les unissons. | avancement |

Noms partout en français et en international : « la −1 (A0) », « do♯ 3 (C♯4) ». L'octave
française vaut l'octave internationale moins 1.

Les cordes sont désignées « corde du milieu », « latérale grave » et « latérale aiguë », jamais
« gauche » ou « droite » (ADR 0009).

### Tolérances du passage 2

| Zone | Tolérance |
|---|---|
| do 2 – do 5 (C3–C6) | ±1 c |
| la 0 – si 1 et do♯ 5 – do 6 | ±2 c |
| extrêmes | ±3 c |

### Unissons

La latérale seule (milieu et autre latérale étouffés) est d'abord amenée à la **fréquence
mesurée** du milieu, ce qui donne le sens. Ensuite on libère le milieu et on écoute les deux
cordes ensemble jusqu'à zéro battement. Le protocole exact dépend des sourdines (ADR 0008).

## 5. Consignes et garde-fous (ADR 0009)

- Catalogue **fermé** d'identifiants (`MONTER`, `DESCENDRE`, `RELACHE_CHEVILLE`,
  `ARRETE_CHEVILLE_LIBRE`, `JOUE_LA_NOTE`, `VERIFIE_TOUCHE`…), avec les chiffres insérés par le
  serveur.
- Un test interdit « horaire », « gauche », « droite », « sens » et leurs variantes dans **toutes**
  les phrases.
- Machine à états par corde : `approach` → `inTolerance` → `release` (« relâche la cheville ») →
  `check` (2 frappes fortes) → `validated`, ou retour à `approach`.
- **« Arrête »** :
  - bouton « La cheville tourne dans le vide » ;
  - moins de 1 c de variation en 20 s de frappes alors que la consigne demande de tourner ;
  - note qui redescend seule après une montée (−2 c sans consigne de descente) ;
  - plus de 30 c au-dessus de la cible.
- Autres alertes :
  - « Vérifie la touche » au-delà de 60 c d'écart. Elle ne bloque pas : le bouton « C'est la
    bonne touche » élargit la recherche, utile sur un piano très faux ;
  - saturation ;
  - absence de signal ;
  - signal de test actif.
- Projection de l'heure de fin à partir du rythme réel (moyenne glissante des cordes validées
  par minute).

## 6. Signal de test (ADR 0012)

- La 3 synthétique à 440 Hz − 12 c (≈ 436,97 Hz), partiels inharmoniques (B = 4·10⁻⁴),
  décroissance réaliste par partiel, bruit pour un SNR de 30 dB, une frappe toutes les 3 s.
- Option : 2e corde décalée de +3 c pour les battements (environ 0,76 /s), avec une frappe
  toutes les 6 s.
- Injecté **au niveau des trames**, côté serveur, dans la même chaîne que le micro.
- Bandeau permanent « SIGNAL DE TEST » ; `source: "test"` dans toutes les réponses.
- Attendu : −12,0 ± 0,3 c, cible du jour proposée à 440 Hz.

## 7. UI

L'écran est sobre et lisible à 1,5 m du piano :

- stepper (étapes 0 à 4, passage en cours) ;
- note en très grand (FR + international) ;
- aiguille en cents avec bande de tolérance ;
- consigne en très grand ;
- schéma des cordes (milieu et latérales, avec la corde active) ;
- clavier montrant l'avancement ;
- vignette caméra et bouton Photo (touche P) ;
- état du micro et vumètre ;
- aide des raccourcis (touche ?).

## 8. Outils MCP (ADR 0011)

Déclarés dans `.mcp.json` (portée projet). Noms en ASCII, car le protocole interdit les accents
dans les noms d'outils. Les clés JSON sont en français sans accents.

```
lire_mesure() → { source, etape, passage,
  note{fr, intl, touche, cordes, corde},
  cible{a4_hz, note_hz, partiel_ref},
  mesure{hz, ecart_cents, confiance, battements_s, age_ms} | null,
  consigne{id, texte}, alertes[] }
voir_photo()  → image JPEG + horodatage + note verrouillée à la prise
regler({ note?, a4_hz?, etape?, passage?, corde? }) → nouvel état ou refus motivé
```

Le serveur valide les bornes. Par exemple, il refuse une cible qui ferait remonter le la de plus
de 30 c.

## 9. Persistance (ADR 0010)

`data/session.json` (ignoré par git) contient le profil, la mesure du la, la cible, le modèle de B,
l'étirement, l'avancement par corde et les réglages. L'écriture est atomique (fichier temporaire,
`fsync`, `rename`). La session survit à un `kill -9`. `data/last-photo.jpg` est écrasée à chaque
prise.

## 10. Critères d'acceptation

- [ ] Signaux synthétiques de la −1 à do 7, SNR 20 dB : écart ±0,5 c, B ±10 %, battements de
      0,3 à 5 /s à ±10 %.
- [ ] Signal de test conforme à la section 6.
- [ ] Test du catalogue de phrases au vert.
- [ ] Refus de toute connexion hors boucle locale (Host, Origin) ; aucune requête sortante.
- [ ] Reprise de session après `kill -9`.
- [ ] `npm install && npm start` suffit, sur http://127.0.0.1:4400.

## 11. Hors périmètre

Lecture audio ; tempéraments historiques (égal uniquement) ; détection automatique de la note
jouée (seulement l'alerte « mauvaise touche ») ; harmonisation, réglage de la mécanique ;
multi-utilisateur ; déploiement.

## 12. Ordre de réalisation

1. Spike MCP : faux état, enregistré, appelé depuis Claude Code.
2. `packages/core`, piloté par les tests (synthèse → mesure → fit → étirement → états).
3. `apps/server` : HTTP, WS, persistance, sécurité, signal de test.
4. `apps/ui`.
5. `apps/tools` branché sur le vrai serveur.
