// The player's progress: scrip, owned weapons and upgrades, gear, stars, medallions, options.
// Kept in localStorage (one browser on one device) with the page's hot snapshot as a second copy.
import { SAVE_KEY, WEAPONS, GEAR, RELIC_TIERS, REWARD, upgradeCost } from './config.js';
import { MISSIONS, RELICS_PER_MISSION } from './missions.js';

function fresh() {
  return {
    v: 1,
    scrip: 0,
    weapons: { revolver: { power: 0, action: 0, capacity: 0 } },   // owned weapons and their upgrade levels
    slots: ['revolver', null],
    gear: {},                     // gear id -> level
    stars: {},                    // mission id -> [bool, bool, bool]
    relics: {},                   // mission id -> [bool, bool, bool]
    cleared: {},                  // mission id -> times finished
    best: {},                     // mission id -> best time in seconds
    claims: [],                   // indices of relic tiers already claimed
    perks: {},                    // perk id -> true
    daily: { last: '', streak: 0 },
    opts: { sfx: 1, music: 1, quality: 'auto', hints: true },
    stats: { kills: 0, scrip: 0, runs: 0 },
    seenIntro: false,
  };
}

let state = fresh();
const listeners = new Set();

function merge(base, data) {
  if (!data || typeof data !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (!(k in data)) continue;
    const b = base[k], d = data[k];
    if (b && typeof b === 'object' && !Array.isArray(b) && d && typeof d === 'object' && !Array.isArray(d)) {
      base[k] = Object.keys(b).length ? merge(b, d) : { ...d };
    } else if (typeof b === typeof d || b === null) base[k] = d;
  }
  return base;
}

export function load(hot) {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { stored = null; }
  // the hot snapshot is used only when it is the richer of the two (e.g. storage was cleared)
  const hotSave = hot && hot.save && hot.save.v === 1 ? hot.save : null;
  const pick = stored && hotSave ? ((hotSave.stats?.scrip || 0) > (stored.stats?.scrip || 0) ? hotSave : stored) : (stored || hotSave);
  state = merge(fresh(), pick);
  // keep the loadout valid
  if (!state.weapons.revolver) state.weapons.revolver = { power: 0, action: 0, capacity: 0 };
  state.slots = [0, 1].map((i) => (state.slots[i] && state.weapons[state.slots[i]] && WEAPONS[state.slots[i]] ? state.slots[i] : null));
  if (!state.slots[0]) state.slots[0] = state.slots[1] || 'revolver';
  if (state.slots[1] === state.slots[0]) state.slots[1] = null;
  try { window.claude?.hot?.snapshot(() => ({ save: state })); } catch { /* no hot reload here */ }
  return state;
}

export function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { /* storage may be unavailable */ }
  for (const fn of listeners) fn(state);
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function get() { return state; }

export function reset() {
  const opts = state.opts;
  state = fresh();
  state.opts = opts;
  save();
}

// ---- scrip ---------------------------------------------------------------------------------
export function scripMultiplier() {
  return (1 + 0.1 * (state.gear.magnet || 0)) * (state.perks.lucky ? 1.25 : 1);
}
export function addScrip(n) {
  n = Math.round(n);
  state.scrip += n;
  if (n > 0) state.stats.scrip += n;
  save();
}
export function spend(n) {
  if (state.scrip < n) return false;
  state.scrip -= n;
  save();
  return true;
}

// ---- weapons -------------------------------------------------------------------------------
export function owns(id) { return !!state.weapons[id]; }
export function buyWeapon(id) {
  const w = WEAPONS[id];
  if (!w || owns(id) || w.price < 0 || !spend(w.price)) return false;
  state.weapons[id] = { power: 0, action: 0, capacity: 0 };
  if (!state.slots[1]) state.slots[1] = id;
  save();
  return true;
}
export function grantWeapon(id) {
  if (!owns(id)) state.weapons[id] = { power: 0, action: 0, capacity: 0 };
  if (!state.slots[1]) state.slots[1] = id;
  save();
}
export function upgradeWeapon(id, track, max) {
  const up = state.weapons[id];
  if (!up) return false;
  const level = up[track] || 0;
  if (level >= max) return false;
  if (!spend(upgradeCost(id, track, level))) return false;
  up[track] = level + 1;
  save();
  return true;
}
export function equip(id, slot) {
  if (!owns(id)) return false;
  const other = 1 - slot;
  if (state.slots[other] === id) state.slots[other] = state.slots[slot];   // swap
  state.slots[slot] = id;
  if (!state.slots[0]) { state.slots[0] = state.slots[1]; state.slots[1] = null; }
  save();
  return true;
}

// ---- gear ----------------------------------------------------------------------------------
export function gearLevel(id) { return state.gear[id] || 0; }
export function buyGear(id) {
  const g = GEAR[id], level = gearLevel(id);
  if (!g || level >= g.cost.length || !spend(g.cost[level])) return false;
  state.gear[id] = level + 1;
  save();
  return true;
}

// ---- missions ------------------------------------------------------------------------------
export function isUnlocked(index) {
  return index === 0 || (state.cleared[MISSIONS[index - 1].id] || 0) > 0;
}
export function starsOf(id) { return state.stars[id] || [false, false, false]; }
export function relicsOf(id) { return state.relics[id] || new Array(RELICS_PER_MISSION).fill(false); }
export function totalStars() { return Object.values(state.stars).reduce((n, s) => n + s.filter(Boolean).length, 0); }
export function totalRelics() { return Object.values(state.relics).reduce((n, s) => n + s.filter(Boolean).length, 0); }

/** Record a medallion the moment it is picked up, so it is kept even if the run fails. */
export function foundRelic(missionId, index) {
  const list = relicsOf(missionId).slice();
  if (list[index]) return false;
  list[index] = true;
  state.relics[missionId] = list;
  state.scrip += REWARD.relic;
  state.stats.scrip += REWARD.relic;
  save();
  return true;
}

/**
 * Bank a finished mission.
 * @returns the pay slip shown on the results screen
 */
export function completeMission(mission, run) {
  const first = !(state.cleared[mission.id] > 0);
  const mult = scripMultiplier();
  const fee = Math.round(mission.fee * (first ? 1 : REWARD.replay));
  const before = starsOf(mission.id);
  const earned = [true, !!run.star2, relicsOf(mission.id).every(Boolean)];
  const stars = before.map((b, i) => b || earned[i]);
  const newStars = stars.filter((s, i) => s && !before[i]).length;
  const starBonus = newStars * REWARD.star;
  const loot = Math.round(run.scrip);                    // already multiplied when picked up
  const total = fee + starBonus + loot;
  state.stars[mission.id] = stars;
  state.cleared[mission.id] = (state.cleared[mission.id] || 0) + 1;
  if (!state.best[mission.id] || run.time < state.best[mission.id]) state.best[mission.id] = run.time;
  state.scrip += total;
  state.stats.scrip += total;
  state.stats.kills += run.kills;
  state.stats.runs += 1;
  save();
  return { first, fee, loot, starBonus, newStars, earned, stars, total, mult };
}

/** A failed run still keeps the scrip that was picked up, at half value. */
export function failMission(run) {
  const loot = Math.round(run.scrip * 0.5);
  state.scrip += loot;
  state.stats.scrip += loot;
  state.stats.kills += run.kills;
  state.stats.runs += 1;
  save();
  return { loot };
}

// ---- medallion rewards ---------------------------------------------------------------------
export function claimable() {
  const have = totalRelics();
  return RELIC_TIERS.map((t, i) => ({ ...t, index: i, reached: have >= t.need, claimed: state.claims.includes(i) }));
}
export function claimTier(index) {
  const t = RELIC_TIERS[index];
  if (!t || state.claims.includes(index) || totalRelics() < t.need) return false;
  state.claims.push(index);
  if (t.kind === 'scrip') { state.scrip += t.amount; state.stats.scrip += t.amount; }
  if (t.kind === 'perk') state.perks[t.perk] = true;
  if (t.kind === 'weapon') { state.weapons[t.weapon] = state.weapons[t.weapon] || { power: 0, action: 0, capacity: 0 }; if (!state.slots[1]) state.slots[1] = t.weapon; }
  save();
  return true;
}

// ---- daily supply drop ---------------------------------------------------------------------
function dayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export function dailyStatus() {
  const today = dayKey();
  const yesterday = dayKey(new Date(Date.now() - 864e5));
  const ready = state.daily.last !== today;
  const streak = state.daily.last === yesterday ? state.daily.streak : (state.daily.last === today ? state.daily.streak : 0);
  const day = ready ? (streak % REWARD.daily.length) : ((streak - 1 + REWARD.daily.length) % REWARD.daily.length);
  return { ready, day, amount: REWARD.daily[day] };
}
export function claimDaily() {
  const s = dailyStatus();
  if (!s.ready) return 0;
  const yesterday = dayKey(new Date(Date.now() - 864e5));
  state.daily.streak = state.daily.last === yesterday ? state.daily.streak + 1 : 1;
  state.daily.last = dayKey();
  state.scrip += s.amount;
  state.stats.scrip += s.amount;
  save();
  return s.amount;
}

/** Health and shield totals with gear and perks applied. */
export function playerTotals() {
  return {
    hp: 100 + 20 * gearLevel('canteen') + (state.perks.ironhide ? 30 : 0),
    shield: 25 * gearLevel('vest'),
    dashCooldown: 1.5 - 0.2 * gearLevel('boots'),
    speedMul: 1 + 0.03 * gearLevel('boots'),
    dynamite: 2 + gearLevel('satchel'),
    medkits: 1 + gearLevel('fieldkit'),
    magnet: 1 + 0.35 * gearLevel('magnet'),
    damageMul: state.perks.brass ? 1.1 : 1,
  };
}
