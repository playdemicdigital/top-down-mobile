// Every tuning number in one place. Bump BUILD (and VERSION in sw.js) on each change.
export const BUILD = '0.3.0';
export const SAVE_KEY = 'cinder-gulch-save-1';

export const TILE = 2;              // world units per map cell

// ---------------------------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------------------------
export const PLAYER = {
  height: 2.0,                      // model height in world units
  radius: 0.42,
  speed: 5.7,
  hp: 100,
  dashSpeed: 16,
  dashTime: 0.2,
  dashCooldown: 1.5,
  shieldDelay: 3.5,                 // seconds without damage before the vest recharges
  shieldRate: 28,                   // points per second
  pickupRadius: 1.25,
  magnetRadius: 3.2,                // coins fly to the player from this far
  medkitHeal: 0.55,                 // share of max health a carried medkit restores
  dynamite: { range: 8.5, fuse: 0.75, radius: 4.2, damage: 150 },
};

// ---------------------------------------------------------------------------------------------
// Weapons.  dmg is per pellet, rate in shots per second, spread in degrees (half angle),
// range in world units, speed of the bullet in units per second.
// ---------------------------------------------------------------------------------------------
export const WEAPONS = {
  revolver: {
    name: 'Trail Revolver', model: 'revolver', price: 0, kind: 'Sidearm',
    blurb: 'Standard Warden issue. Never runs dry.',
    dmg: 24, rate: 3.1, mag: 6, reload: 1.2, spread: 1.4, pellets: 1, range: 20, speed: 52,
    reserve: Infinity, len: 0.62, tracer: 0xffd98a, kick: 0.25, sound: 'shot_revolver',
  },
  smg: {
    name: 'Rattler', model: 'smg', price: 400, kind: 'Submachine gun',
    blurb: 'Sprays the street. Burns through its drum fast.',
    dmg: 11, rate: 11.5, mag: 34, reload: 1.6, spread: 5.5, pellets: 1, range: 16, speed: 48,
    reserve: 204, len: 0.8, tracer: 0xffe3a0, kick: 0.12, sound: 'shot_smg',
  },
  shotgun: {
    name: 'Gulch Scattergun', model: 'shotgun', price: 700, kind: 'Shotgun',
    blurb: 'Two barrels. Clears a doorway, useless across the yard.',
    dmg: 12, rate: 2.3, mag: 2, reload: 1.15, spread: 15, pellets: 8, range: 9.5, speed: 44,
    reserve: 36, len: 0.85, tracer: 0xffc070, kick: 0.6, sound: 'shot_shotgun',
  },
  rifle: {
    name: 'Mile-9 Repeater', model: 'rifle', price: 1000, kind: 'Rifle',
    blurb: 'Lever action. Each round goes through one man and into the next.',
    dmg: 40, rate: 2.7, mag: 8, reload: 1.7, spread: 0.7, pellets: 1, range: 27, speed: 62,
    reserve: 64, pierce: 1, len: 1.25, tracer: 0xfff0b0, kick: 0.35, sound: 'shot_rifle',
  },
  longrifle: {
    name: 'Longshadow', model: 'longrifle', price: 1600, kind: 'Sharpshooter rifle',
    blurb: 'One slow, heavy shot that keeps going.',
    dmg: 135, rate: 0.95, mag: 4, reload: 2.1, spread: 0, pellets: 1, range: 36, speed: 85,
    reserve: 24, pierce: 4, len: 1.45, tracer: 0xbff4ff, kick: 0.8, sound: 'shot_longrifle',
  },
  launcher: {
    name: 'Boilermaker', model: 'launcher', price: 2400, kind: 'Launcher',
    blurb: 'Lobs a riveted shell. Stand back.',
    dmg: 120, rate: 0.85, mag: 3, reload: 2.4, spread: 1, pellets: 1, range: 15, speed: 22,
    reserve: 12, explode: 3.4, len: 0.95, tracer: 0xff8a3a, kick: 0.9, sound: 'shot_launcher',
  },
  sunforged: {
    name: 'Sunforged Repeater', model: 'rifle', price: -1, kind: 'Relic rifle', tint: 0xffc24a,
    blurb: 'Cast from the lost medallions of the Gulch. Only found, never sold.',
    dmg: 52, rate: 3.6, mag: 12, reload: 1.4, spread: 0.5, pellets: 1, range: 30, speed: 70,
    reserve: 96, pierce: 2, len: 1.25, tracer: 0xffd040, kick: 0.35, sound: 'shot_rifle',
  },
};
export const WEAPON_ORDER = ['revolver', 'smg', 'shotgun', 'rifle', 'longrifle', 'launcher', 'sunforged'];

// Upgrade tracks every weapon has. Each level multiplies the listed stats.
export const WEAPON_UPGRADES = {
  power: { name: 'Power', max: 4, text: '+15% damage', dmg: 0.15 },
  action: { name: 'Action', max: 4, text: '+8% fire rate, -9% reload', rate: 0.08, reload: -0.09 },
  capacity: { name: 'Capacity', max: 3, text: '+25% magazine and spare rounds', mag: 0.25 },
};
export function upgradeCost(weaponId, track, level) {
  const base = 110 + Math.max(0, WEAPONS[weaponId].price) * 0.16;
  const k = track === 'capacity' ? 0.85 : 1;
  return Math.round((base * (1 + level * 0.8) * k) / 10) * 10;
}

/** A weapon's stats with its upgrade levels applied. */
export function weaponStats(id, up = {}, gear = {}) {
  const w = WEAPONS[id];
  const p = up.power || 0, a = up.action || 0, c = up.capacity || 0;
  const band = 1 + 0.25 * (gear.bandolier || 0);
  return {
    ...w,
    id,
    dmg: w.dmg * (1 + WEAPON_UPGRADES.power.dmg * p),
    rate: w.rate * (1 + WEAPON_UPGRADES.action.rate * a),
    reload: w.reload * Math.max(0.4, 1 + WEAPON_UPGRADES.action.reload * a),
    mag: Math.max(1, Math.round(w.mag * (1 + WEAPON_UPGRADES.capacity.mag * c))),
    reserve: w.reserve === Infinity ? Infinity : Math.round(w.reserve * (1 + WEAPON_UPGRADES.capacity.mag * c) * band),
  };
}

// ---------------------------------------------------------------------------------------------
// Gear bought at the outfitter. cost[i] is the price of level i + 1.
// ---------------------------------------------------------------------------------------------
export const GEAR = {
  vest: { name: 'Plated vest', cost: [250, 500, 900, 1400], text: 'A recharging shield of 25 points per level.', unit: (l) => `${l * 25} shield` },
  canteen: { name: 'Canteen', cost: [200, 400, 700, 1100], text: '+20 health per level.', unit: (l) => `${100 + l * 20} health` },
  boots: { name: 'Trail boots', cost: [300, 600, 1000], text: 'Dash recovers faster and you run a little quicker.', unit: (l) => `${(1.5 - l * 0.2).toFixed(1)} s dash` },
  bandolier: { name: 'Bandolier', cost: [200, 450, 800], text: '+25% spare rounds for every weapon per level.', unit: (l) => `+${l * 25}% rounds` },
  satchel: { name: 'Powder satchel', cost: [250, 500, 900], text: 'Carry one more stick of dynamite per level.', unit: (l) => `${2 + l} dynamite` },
  fieldkit: { name: 'Field kit', cost: [350, 800], text: 'Carry one more medkit per level.', unit: (l) => `${1 + l} medkits` },
  magnet: { name: "Prospector's eye", cost: [300, 600, 1000], text: 'Scrip jumps to you from further away and is worth 10% more per level.', unit: (l) => `+${l * 10}% scrip` },
};
export const GEAR_ORDER = ['vest', 'canteen', 'boots', 'bandolier', 'satchel', 'fieldkit', 'magnet'];

// ---------------------------------------------------------------------------------------------
// Enemies.  Numbers are for mission 1; missions scale hp and damage.
// ---------------------------------------------------------------------------------------------
export const ENEMIES = {
  jackal: {
    name: 'Jackal', rig: 'jackal', height: 1.95, radius: 0.42, hp: 62, speed: 3.3, weapon: 'revolver',
    dmg: 8, bulletSpeed: 15, spread: 5, burst: [2, 3], burstGap: 0.26, rest: [1.1, 2.0], windup: 0.35,
    near: 5.5, far: 10.5, sight: 15, scrip: [4, 8], ring: 0xe0452f,
  },
  bruiser: {
    name: 'Bruiser', rig: 'bruiser', height: 2.45, radius: 0.6, hp: 210, speed: 3.9, weapon: 'shotgun',
    dmg: 7, pellets: 6, bulletSpeed: 14, spread: 14, burst: [1, 1], burstGap: 0.2, rest: [1.5, 2.2], windup: 0.55,
    near: 2.5, far: 5.5, sight: 14, scrip: [10, 16], ring: 0xe0452f, range: 8,
  },
  sharpshooter: {
    name: 'Sharpshooter', rig: 'sharpshooter', height: 2.1, radius: 0.4, hp: 70, speed: 2.9, weapon: 'longrifle',
    dmg: 34, bulletSpeed: 40, spread: 0, burst: [1, 1], burstGap: 0.2, rest: [1.6, 2.4], windup: 1.15, laser: true,
    near: 10, far: 19, sight: 24, scrip: [8, 14], ring: 0xe0452f,
  },
  foreman: {
    name: 'Foreman Krail', rig: 'foreman', height: 3.2, radius: 0.95, hp: 2100, speed: 2.5, weapon: 'launcher',
    dmg: 12, bulletSpeed: 14, spread: 4, burst: [5, 7], burstGap: 0.12, rest: [1.2, 1.8], windup: 0.5,
    near: 5, far: 11, sight: 40, scrip: [120, 160], ring: 0xff7a1a, boss: true,
  },
};

// Props that can be shot apart.
export const BREAKABLE = {
  crate: { hp: 45, scrip: [3, 9], loot: 0.3 },
  barrel: { hp: 22, explode: { radius: 4.4, damage: 130 } },
  cache: { hp: 170, explode: { radius: 5, damage: 150 } },
};

// ---------------------------------------------------------------------------------------------
// Rewards
// ---------------------------------------------------------------------------------------------
export const REWARD = {
  star: 75,                 // first time a mission star is earned
  relic: 40,                // first time a relic is picked up
  replay: 0.4,              // share of the mission fee paid on a repeat run
  daily: [120, 150, 180, 220, 260, 320, 500],     // day 1..7 of a streak
};

// Collecting relics unlocks these in order.
export const RELIC_TIERS = [
  { need: 3, kind: 'scrip', amount: 250, name: 'Finder\'s fee', text: '250 scrip' },
  { need: 6, kind: 'perk', perk: 'brass', name: 'Brass-jacketed rounds', text: '+10% damage with every weapon' },
  { need: 9, kind: 'scrip', amount: 600, name: 'Assay bonus', text: '600 scrip' },
  { need: 12, kind: 'weapon', weapon: 'sunforged', name: 'Sunforged Repeater', text: 'A rifle cast from the medallions' },
  { need: 15, kind: 'perk', perk: 'lucky', name: 'Lucky strike', text: '+25% scrip from everything' },
  { need: 18, kind: 'perk', perk: 'ironhide', name: 'Ironhide', text: '+30 health, for good' },
];

export const QUALITY = {
  high: { pixelRatio: 2, shadow: 2048, shadows: true, particles: 1 },
  medium: { pixelRatio: 1.5, shadow: 1024, shadows: true, particles: 0.7 },
  low: { pixelRatio: 1, shadow: 0, shadows: false, particles: 0.45 },
};
