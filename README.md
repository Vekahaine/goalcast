# ⚽🎙️ GOALCAST — La Cabine

Enregistrez **votre propre commentaire sportif en direct** par-dessus une action de foot (but légendaire, raté monumental, arrêt réflexe, action absurde), en **solo** ou en **multijoueur en ligne** (jusqu'à 8 joueurs, code de salon type `BUT-99`).

- **Actions animées générées en Canvas 2D à 60 FPS** (vue broadcast TV, caméra qui suit le ballon, filets qui tremblent, tremblement caméra, ralenti REPLAY) : aucun droit d'auteur, aucun lien cassé.
- **Import vidéo libre** (`.mp4`, `.mov`, `.webm`, 15 s max, point de départ réglable).
- **Studio audio Web Audio API** : ambiance stade 100 % synthétisée et pilotée par l'action, **auto-ducking**, vumètre temps réel, détection de saturation, 4 filtres vocaux.
- **Export** du montage final (`.webm` ou `.mp4` selon le navigateur) + audio seul.
- Interface **FR / EN**.

---

## 🚀 Lancement

Prérequis : **Node.js ≥ 18** (testé avec Node 22) et un navigateur récent (Chrome, Edge, Firefox, Safari 16+).

```bash
npm install
```

`npm install` à la racine installe aussi `server/` et `client/` (script `postinstall`).

### Mode développement (rechargement à chaud)

```bash
npm run dev
```

- Frontend Vite : http://localhost:5173 (c'est cette adresse qu'il faut ouvrir)
- Backend Express + Socket.io : http://localhost:3001 (le proxy Vite redirige `/socket.io`, `/api`, `/audio`, `/media`)

### Mode production (un seul serveur)

```bash
npm run build
```

```bash
npm start
```

Ouvrez http://localhost:3001 : le serveur sert le frontend compilé (`client/dist`) **et** le temps réel. Port personnalisable : `PORT=8080 npm start`.

### Jouer à plusieurs sur un réseau / Internet

Les navigateurs n'autorisent le micro (`getUserMedia`) **qu'en HTTPS ou sur `localhost`**. Pour inviter des amis ou tester sur téléphone :

- déployez le serveur derrière HTTPS (Render, Railway, Fly.io, un VPS + Caddy/Nginx…), **ou**
- exposez votre machine avec un tunnel HTTPS, par ex. `npx localtunnel --port 3001` ou `cloudflared tunnel --url http://localhost:3001`, puis partagez l'URL `https://…/?room=BUT-99` (bouton « Copier le lien » dans le salon).

> 🎧 Conseil : utilisez un casque. L'annulation d'écho est activée, mais un casque garantit que le micro ne capte pas l'ambiance du stade.

---

## 🎮 Déroulement

**Solo** : test micro → choix d'une action (ou 🎲 aléatoire, ou 📼 import) → bouton **« À L'ANTENNE »** → `3… 2… 1… À L'ANTENNE !` → commentez → réécoute du montage (image + stade + voix) → téléchargement / partage.

**Multijoueur** :
1. L'hôte crée un salon (`BUT-99`), les amis rejoignent par code ou lien. Chacun valide son micro dans le vestiaire (test visuel : vumètre + « Dites BUUUT ! »).
2. L'hôte choisit 3 ou 5 manches et lance.
3. Chaque manche : l'hôte choisit l'action → tout le monde la charge → compte à rebours **synchronisé** (horloge serveur façon NTP) → chacun commente dans son micro, isolé.
4. Les prises (voix seule, Opus/WebM ~100 ko) sont envoyées au serveur via Socket.io (binaire).
5. Diffusion à tour de rôle (ordre aléatoire) : le clip est **re-généré à l'identique** sur chaque machine (même seed) avec l'ambiance stade et la voix du joueur, auto-ducking compris. Réactions en direct : ⚡ Frissons, 🟥 Carton Rouge, 👑 Légendaire, 🚩 Hors-jeu.
6. Vote rapide 1 à 5 ★ (12 s). Score = `Σ étoiles × 10` + bonus réactions (Légendaire +5, Frissons +3, Carton Rouge +1, Hors-jeu −1 ; une de chaque par votant).
7. Résultats de manche, classement général, puis **podium** final. L'hôte peut « Passer ⏭ » une phase bloquée et « Rejouer ».

---

## 🏗️ Architecture

```
goalcast/
├── package.json                 # scripts racine (dev / build / start), postinstall
├── server/
│   ├── package.json             # express, socket.io
│   └── src/
│       ├── index.js             # HTTP (API, upload vidéo, Range), statiques, handlers Socket.io
│       └── rooms.js             # machine à états d'un salon, scores, stockage mémoire des prises
└── client/
    ├── vite.config.js           # proxy dev vers le serveur
    ├── tailwind.config.js       # thème #0B0F19 / #00E676 / #FFD700
    └── src/
        ├── main.jsx, App.jsx    # providers, en-tête, sélecteur [ FR | EN ]
        ├── index.css            # Tailwind + animations (REC, countdown, réactions, confettis)
        ├── engine/
        │   ├── scenarios.js     # générateur déterministe des 7 actions (chorégraphies, événements, tension)
        │   └── renderer.js      # rendu broadcast : perspective, joueurs articulés, filets, HUD TV, REPLAY
        ├── audio/
        │   ├── audioEngine.js   # AudioContext, limiteur master, micro, retour casque
        │   ├── stadium.js       # foule synthétisée : rumeur, joie, "Ohhh", sifflet, poteau, cornes…
        │   └── voiceFx.js       # filtres : Voix claire, TV HD, Radio AM 80s, Écho de stade
        ├── stage/
        │   └── StageController.js  # orchestration d'une prise : graphe audio, ducking, MediaRecorder, synchro
        ├── lib/                 # i18n, réglages persistés, socket + synchro d'horloge, RNG, médias
        ├── components/          # Stage, MicCheck, VuMeter, ClipPicker, Réactions, Vote, Podium…
        │   └── room/            # phases du salon : Lobby, Pick, Record, Playback/Vote, Results
        └── pages/               # Home, Solo, Multi
```

### Moteur d'actions (Canvas)

- Monde en mètres (terrain 105 × 68). Caméra virtuelle en tribune, projection perspective ; elle suit le ballon (lissage par moyenne glissante), zoome sur le but et **tremble** au but / poteau / tacle.
- Chaque scénario est une chorégraphie paramétrée (trajectoires d'Hermite pour les joueurs, segments balistiques avec effet pour le ballon, poses : course, frappe, tacle glissé, chute, plongeon, tête, célébration, mains sur la tête, carton…), **variée par un seed** : côté du tir, lucarne gauche/droite, numéros, équipes fictives, maillots, score, miroir du terrain, issue de la Panenka…
- Le **REPLAY** rejoue le moment clé au ralenti avec un volet animé, après l'action en direct.
- Tout l'habillage TV (logo, LIVE/REPLAY, REC clignotant, bandeau « EN DIRECT : pseudo », score, chrono `89:42`, bannières BUUUT / POTEAU / CARTON ROUGE) est dessiné **dans** le canvas → il apparaît dans la vidéo exportée.

### Audio

```
Micro ─▶ gain ─▶ [filtre vocal] ─▶ voix ─┬─▶ MediaStreamDestination (prise voix seule → serveur)
                    │                     └─▶ mix export
                    └─▶ analyseur (vumètre / saturation / ducking)
Stade synthétisé ─▶ bus stade ─▶ DUCK (gain auto) ─▶ mix ─▶ haut-parleurs + mix export
Vidéo importée   ─────────────────────────┘
Canvas.captureStream(60) + mix export ─▶ MediaRecorder ─▶ montage final .webm/.mp4
```

- **Rumeur de foule** : bruit rose stéréo filtré, modulé, dont le volume et la brillance suivent la courbe de « tension » du scénario (proximité du but, dénouement). Événements programmés à l'échantillon près sur l'horloge `AudioContext`.
- **Auto-ducking** : quand la voix dépasse un seuil, le bus stade descend à ~32 % (attaque 40 ms, relâche 450 ms) ; badge « Ducking actif ».
- **Indicateurs** : « CRIEZ PLUS FORT POUR LE BUT ! » si la voix est faible pendant le dénouement, « SATURATION ! » en cas d'écrêtage répété, rappel si silence prolongé.
- Les bips du compte à rebours ne sont pas enregistrés ; un pré-roll de 80 ms est compensé à la relecture pour une synchro voix/image exacte.

### Temps réel

- État du salon **autoritaire côté serveur**, diffusé à chaque changement (`room_state`). Minuteurs serveur pour chaque phase (préparation, enregistrement + marge d'envoi, diffusion, vote, résultats).
- Synchronisation d'horloge client/serveur (6 échantillons, plus petit aller-retour) pour démarrer le compte à rebours au même instant partout.
- Reconnexion automatique : identifiant client persistant, le joueur retrouve sa place (et l'hôte est réattribué s'il part).
- Prises et vidéos stockées **en mémoire** (purgées à chaque manche / fermeture du salon), servies avec support `Range`.

### Événements Socket.io

| Client → Serveur | Rôle |
|---|---|
| `create_room {name, clientId}` / `join_room {code, name, clientId}` / `leave_room` | salon |
| `set_mic {ok}` · `set_settings {rounds}` · `start_game` | vestiaire |
| `pick_clip {kind, scenarioId, seed, duration}` ou `{kind:'video', url, start, duration}` | choix de l'hôte |
| `clip_ready` · `upload_take {round, mime, data: ArrayBuffer}` | enregistrement |
| `react {type}` · `vote {stars}` | diffusion / vote |
| `host_skip` · `play_again` · `time` (synchro) | divers |

| Serveur → Client | |
|---|---|
| `room_state` | instantané complet (phase, joueurs, extrait, `startAt`, diffusion en cours, résultats, `deadline`) |
| `reaction` | réaction en direct d'un joueur |
| `room_closed` | salon fermé |

HTTP : `POST /api/rooms/:code/video?clientId=…` (corps brut, 150 Mo max, hôte uniquement), `GET /media/:id`, `GET /audio/:id`, `GET /api/health`.

---

## 🧩 Notes de compatibilité

- **Export vidéo** : WebM (VP9/VP8 + Opus) sur Chrome/Edge/Firefox, MP4 (H.264/AAC) sur Safari. La durée des WebM est corrigée automatiquement pour une barre de lecture correcte.
- **`.mov`** : lu seulement si le navigateur sait décoder le codec (H.264 oui ; HEVC souvent uniquement sur Safari). En cas d'échec, un message propose un `.mp4` H.264.
- Les données (prises, vidéos importées) vivent en mémoire du serveur : un redémarrage les efface, ce qui est voulu pour un jeu éphémère.
