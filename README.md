# Cinder Gulch

**Play it:** https://playdemicdigital.github.io/top-down-mobile/ (on a phone, add it to the home screen to install it).

A 3D top-down twin-stick shooter for phones. You are a warden of the Copperline railway, sent
up a frontier canyon to take six places back from the Jackal gang. It is its own game: its own
name, world, characters and missions.

- **Six missions**, each with its own objective and time of day: clear a depot, recover two
  strongboxes, burn three fuel caches at night, free three miners, hold a station for 100
  seconds, and fight Foreman Krail.
- **Rewards**: every mission pays a fee and up to three stars (finish it, meet its extra
  condition, find its medallions). Enemies and crates drop scrip.
- **Collectables**: three brass medallions are hidden on every map (18 in all). Collecting them
  unlocks six rewards at the outfitter, among them a rifle that cannot be bought.
- **Outfitter**: six weapons to buy, three upgrade tracks per weapon (power, action, capacity),
  and seven pieces of gear (shield vest, health, dash, spare rounds, dynamite, medkits, scrip).
- **Daily supply drop** on the title screen, growing over a seven-day streak.

## Controls

Phone: the left half of the screen is a floating move stick, the right half a floating aim
stick that fires while it is pushed (with a little aim help). Buttons: dash (a short dodge that
bullets pass through), reload, swap weapon, dynamite, medkit, pause. Works in portrait and
landscape.

Keyboard and mouse: WASD or arrows, the mouse aims, left button fires, R reload, Q or the wheel
swaps, Space dashes, G throws dynamite, E uses a medkit, Esc pauses.

## Running it

A static site with no build step. Serve the folder over http(s) and open `index.html`:

    python3 -m http.server 8080

Served from a normal https origin it is an installable PWA (`manifest.webmanifest`, `sw.js`,
`icons/`): on iPhone use Share > Add to Home Screen. Inside a Claude artifact the page runs in a
frame where service workers are not allowed, so there it is a normal web page. After changing
any file, bump `BUILD` in `js/config.js` and `VERSION` in `sw.js`.

Progress (scrip, weapons, upgrades, gear, stars, medallions, options) is saved to the browser's
local storage under `cinder-gulch-save-1`. That save lives in one browser on one device.

## How it is built

| File | What it does |
| --- | --- |
| `js/config.js` | every tuning number: player, weapons, upgrades, gear, enemies, rewards, quality levels |
| `js/missions.js` | the six missions: character maps (legend at the top of the file), moods, objectives, waves |
| `js/save.js` | the saved progress and everything that changes it (buying, equipping, stars, medallions, daily drop) |
| `js/level.js` | builds a mission's world from its map (ground, canyon rock, plank walls, buildings, props, rails, lights) and answers spatial questions: collisions, ray casts, the flow field enemies follow |
| `js/game.js` | one mission being played: player, enemy behaviour, the boss, bullets, explosions, pickups, objectives |
| `js/units.js` | a character on screen: rigged model, animation, weapon in hand, ring, health bar, see-through silhouette |
| `js/fx.js` | pooled effects: particles, muzzle flashes, bullets, decals, floating numbers, screen shake |
| `js/textures.js` | textures painted in code: cracked ground, rock strata, planks, glow and ring sprites |
| `js/controls.js` | touch sticks, action buttons, keyboard and mouse |
| `js/ui.js`, `css/game.css`, `index.html` | in-mission display, menus, mission tickets, outfitter, pay slip |
| `js/icons.js` | renders the weapon pictures for the menus from the 3D models |
| `js/audio.js` | sound: recorded files listed in `assets/audio/manifest.json` when present, synthesised stand-ins otherwise |
| `js/models.js` | loader for the model files |
| `js/main.js` | boot, renderer, camera, lights, frame loop, automatic quality steps |

- Maps are drawn one character per 2 x 2 m cell. `level.js` turns `#` into canyon rock with
  tilted facets, `w` into plank walls, rectangles of `H` / `D` into buildings, and single
  characters into props, enemies, pickups and objectives.
- Enemies see with a ray cast and a view cone, hear gunfire and explosions, and chase along a
  flow field that is recomputed from the player's position three times a second.
- The camera looks down at 54 degrees, turned 19 degrees, and backs off until 11.5 m fits
  across a tall screen or 12 m up a wide one. A teal silhouette shows the warden through walls.
- At night the warden carries a lantern; lamps and campfires share four pooled point lights
  (the four nearest) plus painted light pools on the ground.
- `window.cinder` exposes the running game for tests: `cinder.start(i)`, `cinder.mission`,
  `cinder.step(n)` (advance without drawing), `cinder.save`.

## Models and art

All 3D models were generated with Tripo (`text_to_model`, version `v3.0-20250812`, texture and
PBR on): six characters, 19 props, buildings and pickups, six weapons. The characters were
rigged and animated by Tripo (`animate_rig`, then `animate_retarget` with the presets idle, run,
walk and shoot). Prompts and poses are in `tools/assets.config.mjs`, every task id in
`tools/tasks.json`.

| Tool | What it does |
| --- | --- |
| `tools/tripo.mjs` | talks to the Tripo API: submit, status, wait, fetch, balance, `models` (submit every asset) |
| `tools/pipeline.mjs` | follows every task to the end, runs the rig and animation chain, downloads the GLB files |
| `tools/convert-models.mjs` | turns the GLB files into `assets/models/<name>.mesh.json` or `.rig.json` plus `.color.jpg`, and writes `manifest.json` |
| `tools/preview.html`, `tools/shoot.cjs` | show every model and animation clip from several sides to check poses |
| `tools/make-icons.mjs` | cuts the app icons from `tools/icon-art.jpg` |
| `tools/play.cjs`, `tools/bot.js` | open the game in headless Chromium, and a robot player that finishes missions through the game's own controls |

Models are plain JSON and JPEG on purpose: artifact pages serve binary model files such as
`.glb` only to their owner, so a shared link could not load them. Each model is normalised
(standing on the origin, facing +Z, its fitted extent 1 unit). The shoot clips were built in
the converter from Tripo's shoot preset (upper body) over idle, run and walk legs.

The icon art (`tools/icon-art.jpg`) was drawn by Tripo's image generator. The tools need
`npm i three@0.170.0 @gltf-transform/core @gltf-transform/extensions sharp` and, for the
previews and tests, Playwright with Chromium.

three.js 0.170.0 (MIT) loads from jsDelivr through the import map in `index.html`.

## Pictures

The title pictures (`assets/art/title.jpg` for tall screens, `title-wide.jpg` for wide ones) and
one picture per mission (`assets/art/<mission id>.jpg`, shown on the mission tickets and the
briefing) were generated with the Higgsfield API, model `bytedance/seedream/v5.0/pro/text-to-image`.
`tools/art.mjs` holds the prompts and does the work (`submit`, `status`, `fetch`); request ids
are in `tools/art-tasks.json`. The game reads `assets/art/manifest.json` to know which pictures
exist, so a missing one is simply not shown. Finished pictures are served from a CloudFront
host that a cloud session's network settings must allow before `fetch` can download them.

## Sound

All sound was generated with the ElevenLabs API by `tools/sounds.mjs`: 30 effects (44 files,
some with two takes) from the sound-effects endpoint and three music tracks (menu, combat,
boss) from the music endpoint. The tool keeps the raw downloads, then uses ffmpeg to bring each
effect's loudest peak up to full scale (the raw clips come back very quiet), trim the silent
lead-in, fade the tail and encode mono MP3. Prompts, lengths and per-sound level trims are in
the tables at the top of that file.

`js/audio.js` plays a recorded file for an effect when `assets/audio/manifest.json` lists one
and a synthesised sound otherwise (footsteps, the shield hit, the sharpshooter's laser and the
"denied" buzz are still synthesised). Effect names are the keys of `SYNTH` in that file; music
names are `menu`, `combat` and `boss`. Sound starts on the first tap, as browsers require.
