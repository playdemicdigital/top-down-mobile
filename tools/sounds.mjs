// Generates the game's sound effects and music with the ElevenLabs API and writes
// assets/audio/<name>.mp3 plus assets/audio/manifest.json (which js/audio.js reads).
//   node tools/sounds.mjs <raw-dir> [name…]        only the named sounds, or all that are missing
// Raw downloads are kept in <raw-dir>; each is then trimmed, levelled and re-encoded with ffmpeg.
// API calls go through curl so a cloud session's proxy (which adds the API key) is used. Outside
// such a session set ELEVENLABS_API_KEY. Needs: curl, ffmpeg.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const outDir = path.join(here, '..', 'assets', 'audio');
const [rawDir, ...only] = process.argv.slice(2);
if (!rawDir) { console.log('usage: sounds.mjs <raw-dir> [name…]'); process.exit(1); }
const KEY = process.env.ELEVENLABS_API_KEY || 'proxy-injected';
const API = 'https://api.elevenlabs.io';

// name: [prompt, seconds, variants, options]
// options: gain (dB after levelling), keep (do not trim the start), influence (0..1, how literally the prompt is followed)
const SFX = {
  shot_revolver: ['Single heavy revolver gunshot, punchy dry western six-shooter, close microphone, short tail', 0.7, 2],
  shot_smg: ['One single short submachine gun shot, tight and snappy, dry, close microphone', 0.5, 2, { gain: -6 }],
  shot_shotgun: ['Double-barrel shotgun blast, deep booming, close microphone, short tail', 0.9, 2],
  shot_rifle: ['Lever-action rifle shot, sharp loud crack, outdoors in a canyon, short echo', 0.9, 2],
  shot_longrifle: ['Powerful long-range sniper rifle shot, huge crack with a long rolling canyon echo', 1.6, 1, { gain: -2 }],
  shot_launcher: ['Grenade launcher firing, hollow metallic thump of a wide tube, pop', 0.7, 1],
  enemy_shot: ['Single pistol gunshot at medium distance, outdoors, slightly muffled', 0.5, 2, { gain: -4 }],
  enemy_heavy: ['Single rifle gunshot at a distance with a short echo, outdoors', 0.8, 1, { gain: -3 }],
  reload: ['Revolver reload, cylinder clicks open, rounds slide in, cylinder snaps shut, quick mechanical clicks', 1.0, 1, { gain: -3 }],
  empty: ['Gun dry fire, empty chamber click, small metallic', 0.5, 1, { gain: -6 }],
  hit: ['Bullet hitting a body, dull fleshy thud with cloth, short', 0.5, 2, { gain: -4 }],
  wall: ['Bullet ricochet off rock, sharp ping and whine, short', 0.6, 2, { gain: -7 }],
  explode: ['Big explosion of a fuel barrel, deep heavy boom with fire whoosh and falling debris', 2.2, 2, { gain: -1 }],
  crate: ['Wooden crate smashed apart, planks cracking and splintering', 0.8, 2, { gain: -2 }],
  coin: ['One single bright metallic coin pickup chime, short and clean, game sound', 0.5, 1, { gain: -8 }],
  pickup: ['Short item pickup, leather pouch grabbed with a soft bright chime, game sound', 0.6, 1, { gain: -5 }],
  relic: ['Golden treasure discovered, sparkling rising magical chime, rewarding, game sound', 1.6, 1, { gain: -3 }],
  heal: ['Soft warm healing sound, gentle rising shimmering tone, game sound', 1.0, 1, { gain: -5 }],
  dash: ['Quick whoosh of cloth and boots sliding on dusty ground, dodge roll', 0.5, 1, { gain: -5 }],
  hurt: ['Short male grunt of pain, getting hit, gritty', 0.5, 2, { gain: -3 }],
  die: ['Male bandit death grunt, then body falls onto dirt', 1.0, 2, { gain: -3 }],
  alert: ['Short tense two-note alert sting, enemy has spotted you, stealth game sound, western twang', 0.7, 1, { gain: -6 }],
  fuse: ['Dynamite fuse burning, fast sizzling sparking hiss', 1.0, 1, { gain: -6, keep: true }],
  boss: ['Deep menacing metallic roar of a huge armored brute, furnace rumble and steam hiss', 1.8, 1],
  whistle: ['Steam locomotive train whistle, two blasts, in the distance, canyon echo', 2.2, 1, { gain: -6 }],
  win: ['Short triumphant western victory fanfare, twangy guitar and brass, upbeat, ends cleanly', 3.2, 1, { gain: -4, keep: true }],
  lose: ['Short sad western defeat sting, slow descending lonely guitar notes, ends cleanly', 2.8, 1, { gain: -4, keep: true }],
  ui_tap: ['Soft wooden click, user interface button tap, short', 0.5, 1, { gain: -10 }],
  ui_buy: ['Old cash register cha-ching with a few coins dropping, short', 1.0, 1, { gain: -5 }],
  star: ['Bright star award ding with a small sparkle, game reward sound, short', 0.7, 1, { gain: -5 }],
};
// name: [prompt, seconds]
const MUSIC = {
  menu: ['Slow dusty spaghetti western theme: lone twangy baritone guitar, distant harmonica, soft shaker and warm desert wind. Lonesome, cinematic, unhurried. Instrumental.', 60],
  combat: ['Driving western action music: galloping drums and stomps, gritty twangy electric guitar riff, low brass stabs, tambourine. Tense and urgent, steady tempo around 130 bpm. Instrumental.', 75],
  boss: ['Heavy menacing western boss battle music: pounding war drums, anvil hits, distorted baritone guitar, dark brass and church bell. Relentless, around 140 bpm. Instrumental.', 75],
};

function post(urlPath, body, file) {
  const out = execFileSync('curl', ['-sS', '-m', '300', '-o', file, '-w', '%{http_code}', '-X', 'POST', `${API}${urlPath}`,
    '-H', `xi-api-key: ${KEY}`, '-H', 'Content-Type: application/json', '-d', JSON.stringify(body)], { encoding: 'utf8' });
  if (out.trim() !== '200') {
    const msg = fs.readFileSync(file, 'utf8').slice(0, 400);
    fs.rmSync(file);
    throw new Error(`ElevenLabs answered ${out.trim()}: ${msg}`);
  }
}
function ffmpeg(args) { execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]); }
/** Loudest sample of a file in dB below full scale (the raw clips come back very quiet). */
function peakDb(file) {
  const out = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
  const m = /max_volume: (-?[\d.]+) dB/.exec(out);
  return m ? Number(m[1]) : 0;
}

fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
const manifestFile = path.join(outDir, 'manifest.json');
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
manifest.sfx = manifest.sfx || {}; manifest.music = manifest.music || {};
const wanted = (name) => !only.length || only.includes(name);
const forced = (name) => only.includes(name);

for (const [name, [text, seconds, variants = 1, opt = {}]] of Object.entries(SFX)) {
  if (!wanted(name)) continue;
  const files = [];
  for (let v = 0; v < variants; v++) {
    const file = variants > 1 ? `${name}_${v + 1}.mp3` : `${name}.mp3`;
    const raw = path.join(rawDir, file), done = path.join(outDir, file);
    if (!fs.existsSync(raw) || forced(name)) {
      try { post('/v1/sound-generation?output_format=mp3_44100_128', { text, duration_seconds: seconds, prompt_influence: opt.influence ?? 0.45 }, raw); }
      catch (err) { console.log(name, 'failed:', err.message); continue; }
    }
    // bring the loudest peak up to just under full scale, trim the silent lead-in, fade the tail, mono
    const trim = opt.keep ? '' : 'silenceremove=start_periods=1:start_threshold=-36dB:start_silence=0.004,';
    const boost = (-1.5 - peakDb(raw)).toFixed(1);
    const fade = Math.max(0.05, Math.min(0.25, seconds * 0.2));
    ffmpeg(['-i', raw, '-af', `volume=${boost}dB,${trim}areverse,afade=t=in:d=${fade},areverse,volume=${opt.gain || 0}dB`, '-ac', '1', '-ar', '44100', '-b:a', '96k', done]);
    files.push(file);
    console.log(file, (fs.statSync(done).size / 1024).toFixed(0), 'KB');
  }
  if (files.length) manifest.sfx[name] = files;
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
}

for (const [name, [prompt, seconds]] of Object.entries(MUSIC)) {
  if (!wanted(name)) continue;
  const file = `music_${name}.mp3`, raw = path.join(rawDir, file), done = path.join(outDir, file);
  if (!fs.existsSync(raw) || forced(name)) {
    try { post('/v1/music?output_format=mp3_44100_128', { prompt, music_length_ms: seconds * 1000, force_instrumental: true }, raw); }
    catch (err) { console.log(name, 'music failed:', err.message); continue; }
  }
  // quiet bed under the effects; short fades so the loop point is not a click
  ffmpeg(['-i', raw, '-af', `afade=t=in:d=0.6,areverse,afade=t=in:d=1.2,areverse,loudnorm=I=-20:TP=-2:LRA=9`, '-ac', '2', '-ar', '44100', '-b:a', '96k', done]);
  manifest.music[name] = file;
  console.log(file, (fs.statSync(done).size / 1024).toFixed(0), 'KB');
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
}
console.log('manifest:', Object.keys(manifest.sfx).length, 'effects,', Object.keys(manifest.music).length, 'music tracks');
