// Sound. Recorded effects and music listed in assets/audio/manifest.json are used when present;
// every effect also has a synthesised stand-in, so the game is never silent without them.
//   sfx('shot_revolver', { vol, pan, rate })
//   music('menu' | 'combat' | 'boss' | null)
let ctx = null, master = null, sfxGain = null, noiseBuf = null;
let unlocked = false;
const buffers = new Map();          // name -> [{ buffer, lead }] recorded variants
const lastPlayed = new Map();
const tracks = {};                  // name -> HTMLAudioElement
let manifest = { sfx: {}, music: {} };
let volume = { sfx: 1, music: 1 };
let wanted = null, current = null, windNode = null;

export function setVolumes(v) {
  volume = { ...volume, ...v };
  if (sfxGain) sfxGain.gain.value = volume.sfx;
  for (const el of Object.values(tracks)) el.volume = 0.55 * volume.music;
  if (windNode) windNode.gain.gain.value = 0.05 * volume.music;
  if (volume.music <= 0 && current) { tracks[current]?.pause(); } else if (unlocked) music(wanted, true);
}

/** Load the manifest and decode the recorded effects. Safe to call before the first tap. */
export async function initAudio(dir = 'assets/audio/') {
  try {
    const res = await fetch(`${dir}manifest.json`);
    if (res.ok) manifest = { sfx: {}, music: {}, ...(await res.json()) };
  } catch { /* no recorded audio: the synth covers everything */ }
  for (const [name, file] of Object.entries(manifest.music || {})) {
    const el = new Audio();
    el.src = dir + file; el.loop = true; el.preload = 'auto'; el.volume = 0.55 * volume.music;
    tracks[name] = el;
  }
  pendingDir = dir;
  if (ctx) decodeAll();
}
let pendingDir = null, decoding = false;
async function decodeAll() {
  if (decoding || !pendingDir || !ctx) return;
  decoding = true;
  const dir = pendingDir;
  await Promise.all(Object.entries(manifest.sfx || {}).map(async ([name, files]) => {
    const list = Array.isArray(files) ? files : [files];
    const out = [];
    for (const f of list) {
      try {
        const res = await fetch(dir + f);
        if (!res.ok) continue;
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        // skip the few silent milliseconds an MP3 starts with, so shots sound on the frame they fire
        const d = buffer.getChannelData(0), max = Math.min(d.length, Math.floor(buffer.sampleRate * 0.12));
        let i = 0;
        while (i < max && Math.abs(d[i]) < 0.03) i++;
        out.push({ buffer, lead: i >= max ? 0 : Math.max(0, i / buffer.sampleRate - 0.003) });
      } catch { /* a file that will not decode falls back to the synth */ }
    }
    if (out.length) buffers.set(name, out);
  }));
}

/** Must run inside a tap or key handler: browsers only start audio from one. */
export function unlockAudio() {
  if (unlocked && ctx && ctx.state === 'running') return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createDynamicsCompressor();
      master.threshold.value = -14; master.ratio.value = 6; master.attack.value = 0.003; master.release.value = 0.2;
      master.connect(ctx.destination);
      sfxGain = ctx.createGain(); sfxGain.gain.value = volume.sfx; sfxGain.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    unlocked = true;
    decodeAll();
    music(wanted, true);
  } catch { /* audio refused: play on silently */ }
}

// ---- synth building blocks -------------------------------------------------------------------
function env(g, t, a, peak, d) {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function out(vol, pan) {
  const g = ctx.createGain();
  g.gain.value = vol;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p); p.connect(sfxGain);
  } else g.connect(sfxGain);
  return g;
}
function noise(dest, t, { dur = 0.12, type = 'bandpass', f0 = 1800, f1 = 600, q = 1, peak = 0.6, attack = 0.002 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loopStart = Math.random(); src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain();
  env(g, t, attack, peak, dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random()); src.stop(t + dur + attack + 0.05);
}
function tone(dest, t, { type = 'sine', f0 = 440, f1 = 440, dur = 0.12, peak = 0.4, attack = 0.003, delay = 0 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t + delay);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + delay + dur);
  env(g, t + delay, attack, peak, dur);
  o.connect(g); g.connect(dest);
  o.start(t + delay); o.stop(t + delay + dur + attack + 0.05);
}
function gun(d, t, { body = 0.13, crack = 2600, thump = 150, level = 1 }) {
  noise(d, t, { dur: body, f0: crack, f1: crack * 0.25, q: 0.7, peak: 0.9 * level });
  noise(d, t, { dur: body * 1.9, type: 'lowpass', f0: 900, f1: 120, q: 0.4, peak: 0.5 * level });
  tone(d, t, { type: 'triangle', f0: thump * 1.6, f1: thump * 0.4, dur: body * 1.2, peak: 0.7 * level });
}

const SYNTH = {
  shot_revolver: (d, t) => gun(d, t, { body: 0.14, crack: 2400, thump: 170 }),
  shot_smg: (d, t) => gun(d, t, { body: 0.07, crack: 3200, thump: 210, level: 0.7 }),
  shot_shotgun: (d, t) => gun(d, t, { body: 0.24, crack: 1500, thump: 95, level: 1.2 }),
  shot_rifle: (d, t) => gun(d, t, { body: 0.19, crack: 2900, thump: 130, level: 1.05 }),
  shot_longrifle: (d, t) => { gun(d, t, { body: 0.3, crack: 3400, thump: 85, level: 1.25 }); noise(d, t + 0.05, { dur: 0.5, f0: 1400, f1: 300, q: 2, peak: 0.12 }); },
  shot_launcher: (d, t) => { tone(d, t, { type: 'sine', f0: 190, f1: 60, dur: 0.22, peak: 0.9 }); noise(d, t, { dur: 0.16, type: 'lowpass', f0: 700, f1: 150, peak: 0.6 }); },
  enemy_shot: (d, t) => gun(d, t, { body: 0.1, crack: 1900, thump: 140, level: 0.55 }),
  enemy_heavy: (d, t) => gun(d, t, { body: 0.22, crack: 3000, thump: 90, level: 0.9 }),
  reload: (d, t) => { noise(d, t, { dur: 0.03, f0: 3800, f1: 2200, q: 3, peak: 0.4 }); noise(d, t + 0.16, { dur: 0.04, f0: 2600, f1: 1400, q: 3, peak: 0.5 }); tone(d, t + 0.16, { type: 'square', f0: 240, f1: 160, dur: 0.03, peak: 0.12 }); },
  empty: (d, t) => noise(d, t, { dur: 0.025, f0: 4200, f1: 3000, q: 5, peak: 0.35 }),
  hit: (d, t) => { noise(d, t, { dur: 0.05, type: 'lowpass', f0: 1200, f1: 300, peak: 0.55 }); tone(d, t, { type: 'triangle', f0: 320, f1: 140, dur: 0.05, peak: 0.25 }); },
  wall: (d, t) => { noise(d, t, { dur: 0.04, f0: 5200, f1: 2400, q: 4, peak: 0.3 }); tone(d, t, { type: 'sine', f0: 2600 + Math.random() * 1400, f1: 900, dur: 0.12, peak: 0.07 }); },
  explode: (d, t) => { noise(d, t, { dur: 0.9, type: 'lowpass', f0: 1800, f1: 60, q: 0.3, peak: 1.3, attack: 0.004 }); tone(d, t, { type: 'sine', f0: 140, f1: 30, dur: 0.7, peak: 1.1 }); noise(d, t + 0.02, { dur: 0.25, f0: 3000, f1: 500, q: 0.5, peak: 0.5 }); },
  crate: (d, t) => { noise(d, t, { dur: 0.14, f0: 1500, f1: 400, q: 1.2, peak: 0.7 }); tone(d, t, { type: 'square', f0: 180, f1: 70, dur: 0.09, peak: 0.2 }); },
  coin: (d, t) => { tone(d, t, { type: 'triangle', f0: 1568, f1: 1568, dur: 0.07, peak: 0.22 }); tone(d, t, { type: 'triangle', f0: 2093, f1: 2093, dur: 0.12, peak: 0.2, delay: 0.05 }); },
  pickup: (d, t) => [523, 659, 784].forEach((f, i) => tone(d, t, { type: 'triangle', f0: f, f1: f, dur: 0.1, peak: 0.22, delay: i * 0.055 })),
  relic: (d, t) => [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(d, t, { type: 'sine', f0: f, f1: f, dur: 0.28, peak: 0.2, delay: i * 0.07 })),
  heal: (d, t) => { tone(d, t, { type: 'sine', f0: 392, f1: 784, dur: 0.35, peak: 0.25, attack: 0.03 }); tone(d, t, { type: 'sine', f0: 587, f1: 1175, dur: 0.35, peak: 0.14, attack: 0.03, delay: 0.06 }); },
  dash: (d, t) => noise(d, t, { dur: 0.22, f0: 500, f1: 3200, q: 1.5, peak: 0.35, attack: 0.03 }),
  hurt: (d, t) => { tone(d, t, { type: 'sawtooth', f0: 200, f1: 70, dur: 0.16, peak: 0.4 }); noise(d, t, { dur: 0.1, type: 'lowpass', f0: 900, f1: 200, peak: 0.5 }); },
  shield: (d, t) => { tone(d, t, { type: 'sine', f0: 900, f1: 500, dur: 0.1, peak: 0.25 }); noise(d, t, { dur: 0.06, f0: 5000, f1: 2500, q: 3, peak: 0.2 }); },
  die: (d, t) => { tone(d, t, { type: 'sawtooth', f0: 260, f1: 60, dur: 0.3, peak: 0.25 }); noise(d, t, { dur: 0.2, type: 'lowpass', f0: 700, f1: 150, peak: 0.35 }); },
  alert: (d, t) => { tone(d, t, { type: 'square', f0: 660, f1: 660, dur: 0.07, peak: 0.14 }); tone(d, t, { type: 'square', f0: 990, f1: 990, dur: 0.1, peak: 0.14, delay: 0.09 }); },
  laser: (d, t) => tone(d, t, { type: 'sine', f0: 1200, f1: 2400, dur: 0.9, peak: 0.07, attack: 0.2 }),
  fuse: (d, t) => noise(d, t, { dur: 0.6, type: 'highpass', f0: 5000, f1: 7000, peak: 0.12, attack: 0.05 }),
  ui_tap: (d, t) => tone(d, t, { type: 'triangle', f0: 620, f1: 480, dur: 0.05, peak: 0.2 }),
  ui_buy: (d, t) => { [659, 880, 1319].forEach((f, i) => tone(d, t, { type: 'triangle', f0: f, f1: f, dur: 0.11, peak: 0.24, delay: i * 0.06 })); noise(d, t, { dur: 0.05, f0: 6000, f1: 3000, q: 2, peak: 0.15 }); },
  ui_deny: (d, t) => { tone(d, t, { type: 'square', f0: 180, f1: 150, dur: 0.09, peak: 0.16 }); tone(d, t, { type: 'square', f0: 150, f1: 120, dur: 0.12, peak: 0.16, delay: 0.1 }); },
  star: (d, t) => [1047, 1319, 1568].forEach((f, i) => tone(d, t, { type: 'triangle', f0: f, f1: f, dur: 0.22, peak: 0.24, delay: i * 0.05 })),
  win: (d, t) => [392, 523, 659, 784, 1047].forEach((f, i) => tone(d, t, { type: 'triangle', f0: f, f1: f, dur: 0.3, peak: 0.26, delay: i * 0.11 })),
  lose: (d, t) => [392, 349, 294, 220].forEach((f, i) => tone(d, t, { type: 'sawtooth', f0: f, f1: f * 0.97, dur: 0.34, peak: 0.16, delay: i * 0.18 })),
  whistle: (d, t) => { tone(d, t, { type: 'sine', f0: 880, f1: 860, dur: 1.2, peak: 0.2, attack: 0.08 }); tone(d, t, { type: 'sine', f0: 1108, f1: 1090, dur: 1.2, peak: 0.16, attack: 0.08 }); },
  boss: (d, t) => { tone(d, t, { type: 'sawtooth', f0: 80, f1: 50, dur: 1.1, peak: 0.5, attack: 0.1 }); noise(d, t, { dur: 1.0, type: 'lowpass', f0: 400, f1: 80, peak: 0.5, attack: 0.1 }); },
  step: (d, t) => noise(d, t, { dur: 0.05, type: 'lowpass', f0: 500, f1: 150, peak: 0.12 }),
};

/**
 * Play an effect.
 * @param {string} name
 * @param {{vol?: number, pan?: number, rate?: number}} [o]
 */
export function sfx(name, o = {}) {
  if (!ctx || !unlocked || volume.sfx <= 0 || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const last = lastPlayed.get(name) || 0;
  if (now - last < 0.035) return;                 // do not stack the same sound in one frame
  lastPlayed.set(name, now);
  const vol = o.vol ?? 1;
  if (vol <= 0.02) return;
  const variants = buffers.get(name);
  try {
    const dest = out(vol, o.pan || 0);
    if (variants) {
      const pick = variants[(Math.random() * variants.length) | 0];
      const src = ctx.createBufferSource();
      src.buffer = pick.buffer;
      src.playbackRate.value = (o.rate || 1) * (0.96 + Math.random() * 0.08);
      src.connect(dest);
      src.start(now, pick.lead);
    } else if (SYNTH[name]) SYNTH[name](dest, now + 0.001);
  } catch { /* never let a sound break the frame */ }
}

/** Which recorded effects are loaded (for the settings panel and for tests). */
export function audioInfo() {
  return { unlocked, recorded: [...buffers.keys()], music: Object.keys(tracks), state: ctx?.state || 'none' };
}

// ---- music -----------------------------------------------------------------------------------
function wind(on) {
  if (!ctx) return;
  if (on && !windNode) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6;
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 0.09; lg.gain.value = 260; lfo.connect(lg); lg.connect(f.frequency);
    const gain = ctx.createGain(); gain.gain.value = 0.05 * volume.music;
    src.connect(f); f.connect(gain); gain.connect(master);
    src.start(); lfo.start();
    windNode = { src, lfo, gain };
  } else if (!on && windNode) {
    try { windNode.src.stop(); windNode.lfo.stop(); } catch { /* already stopped */ }
    windNode = null;
  }
}

/** Switch the looping music. Without recorded tracks a quiet desert wind plays instead. */
export function music(name, force = false) {
  wanted = name;
  if (!unlocked) return;
  if (name === current && !force) return;
  for (const [n, el] of Object.entries(tracks)) if (n !== name) { el.pause(); }
  current = name;
  const el = name ? (tracks[name] || (name === 'boss' ? tracks.combat : null)) : null;
  if (el && volume.music > 0) {
    wind(false);
    if (el.paused) { try { el.currentTime = 0; } catch { /* not seekable yet */ } }
    el.volume = 0.55 * volume.music;
    el.play().catch(() => {});
  } else wind(!!name && volume.music > 0);
}

export function pauseAudio(paused) {
  if (!ctx) return;
  if (paused) { ctx.suspend().catch(() => {}); for (const el of Object.values(tracks)) el.pause(); }
  else { ctx.resume().catch(() => {}); music(wanted, true); }
}
