# ADR 0002 — Le DSP tourne sur le serveur ; l'UI n'affiche que l'état

- Statut : accepté
- Date : 2026-12-01

## Contexte
Claude (via MCP) et l'UI doivent voir exactement le même état. Le signal de test doit passer
par la même chaîne que le micro.

## Décision
- L'UI capture avec un AudioWorklet (AudioContext à 48 kHz) et envoie des trames Float32 mono de
  1024 échantillons en binaire sur WebSocket.
- Le serveur rééchantillonne si besoin, puis détecte, analyse et décide. Il diffuse l'état
  complet (≤ 20 Hz) à l'UI.
- Aucun échantillon n'est écrit sur disque ni gardé au-delà du tampon d'analyse (≤ 2 s).

## Conséquences
Le serveur est l'unique source de vérité. Le débit est d'environ 192 ko/s en boucle locale,
ce qui est négligeable. La latence perçue reste sous 150 ms.
