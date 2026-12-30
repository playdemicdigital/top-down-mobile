// Everything drawn with HTML: the in-mission display, the menus, the outfitter, the pay slip.
import { BUILD, TILE, WEAPONS, WEAPON_ORDER, WEAPON_UPGRADES, GEAR, GEAR_ORDER, RELIC_TIERS, upgradeCost, weaponStats } from './config.js';
import { MISSIONS, TOTAL_RELICS } from './missions.js';
import * as save from './save.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const COIN = '<svg viewBox="0 0 24 24" width="15" height="15" style="vertical-align:-2px"><circle cx="12" cy="12" r="9" fill="currentColor"/></svg>';

/**
 * @param handlers { deploy(index), resume(), restart(), quit(), options(opts), title() }
 * @param view     { fwdX, fwdZ, rightX, rightZ } the camera's ground axes, for the minimap
 */
export function createUI(handlers, view) {
  const screens = ['title', 'missions', 'brief', 'outfit', 'pause', 'settings', 'result'];
  let current = null, briefIndex = 0, outfitTab = 'weapons', outfitFrom = 'title', settingsFrom = 'title';
  let icons = {};
  const tap = () => sfx('ui_tap');
  // pictures are optional: assets/art/manifest.json lists the ones that exist
  const artOk = {};
  let artList = { title: 'title.jpg' };
  const artReady = fetch('assets/art/manifest.json').then((r) => (r.ok ? r.json() : null)).then((list) => {
    if (!list) return;
    artList = list;
    for (const m of MISSIONS) artOk[m.id] = !!list[m.id];
    if (current === 'missions') renderTickets();
  }).catch(() => {});

  function show(name) {
    for (const s of screens) $(`s-${s}`).hidden = s !== name;
    current = name;
    if (name === 'title') renderTitle();
    if (name === 'missions') renderTickets();
    if (name === 'brief') renderBrief();
    if (name === 'outfit') renderOutfit();
    if (name === 'settings') renderSettings();
    refreshPurse();
  }
  function refreshPurse() {
    for (const n of document.querySelectorAll('.scrip-total')) n.textContent = fmt(save.get().scrip);
  }
  save.onChange(() => { refreshPurse(); });

  // ------------------------------------------------------------------ title
  function renderTitle() {
    const d = save.dailyStatus();
    $('btn-daily').hidden = !d.ready;
    $('daily-amount').textContent = `${d.amount} scrip`;
    $('build').textContent = `Build ${BUILD}`;
    const cleared = Object.keys(save.get().cleared).length;
    $('btn-play').textContent = cleared ? 'Ride out' : 'Start';
  }
  $('btn-play').addEventListener('click', () => { tap(); show('missions'); });
  $('btn-outfit').addEventListener('click', () => { tap(); outfitFrom = 'title'; show('outfit'); });
  $('btn-settings').addEventListener('click', () => { tap(); settingsFrom = 'title'; show('settings'); });
  $('btn-daily').addEventListener('click', () => {
    const got = save.claimDaily();
    if (got) { sfx('ui_buy'); $('btn-daily').querySelector('span').textContent = 'Supply drop claimed'; setTimeout(renderTitle, 1400); }
  });
  for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => { tap(); show(b.dataset.go); });

  // ------------------------------------------------------------------ missions
  const starRow = (flags, cls = 'stars') => { const s = el('span', cls); for (const f of flags) s.appendChild(el('i', f ? 'on' : '')); return s; };
  function renderTickets() {
    const list = $('tickets');
    list.textContent = '';
    MISSIONS.forEach((m, i) => {
      const open = save.isUnlocked(i), done = (save.get().cleared[m.id] || 0) > 0;
      const li = el('li', `ticket${open ? '' : ' locked'}${done ? ' done' : ''}`);
      if (open && artOk[m.id]) { const art = el('div', 'art'); art.style.backgroundImage = `url("assets/art/${artList[m.id]}")`; li.appendChild(art); }
      li.appendChild(el('div', 'stub', String(i + 1).padStart(2, '0')));
      const body = el('div', 'body');
      body.appendChild(el('h3', '', m.name));
      body.appendChild(el('div', 'where', open ? `${m.place} · ${m.moodDef.label}` : `Clear “${MISSIONS[i - 1].name}” first`));
      const meta = el('div', 'meta');
      const left = el('span');
      left.appendChild(starRow(save.starsOf(m.id)));
      left.appendChild(document.createTextNode('  '));
      left.appendChild(starRow(save.relicsOf(m.id), 'medals'));
      meta.appendChild(left);
      meta.appendChild(el('span', 'fee', `${done ? Math.round(m.fee * 0.4) : m.fee} scrip`));
      body.appendChild(meta);
      li.appendChild(body);
      if (open) {
        li.tabIndex = 0; li.setAttribute('role', 'button');
        const go = () => { tap(); briefIndex = i; show('brief'); };
        li.addEventListener('click', go);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(); });
      }
      list.appendChild(li);
    });
  }

  function slotCard(label, id) {
    const d = el('div', `slot${id ? '' : ' empty'}`);
    if (id) { const img = el('img'); img.alt = ''; if (icons[id]) img.src = icons[id]; d.appendChild(img); } else d.appendChild(el('i'));
    const t = el('div');
    t.appendChild(el('span', '', label));
    t.appendChild(el('b', '', id ? WEAPONS[id].name : 'Empty'));
    d.appendChild(t);
    return d;
  }
  function renderBrief() {
    const m = MISSIONS[briefIndex], s = save.get();
    $('brief-name').textContent = m.name;
    $('brief-place').textContent = `${m.place} · ${m.moodDef.label}`;
    $('brief-body').textContent = m.brief;
    const stars = save.starsOf(m.id), list = $('brief-stars');
    list.textContent = '';
    [m.objective.text, m.star2.text, 'Find all three medallions'].forEach((t, i) => list.appendChild(el('li', stars[i] ? 'on' : '', t)));
    const lo = $('brief-loadout');
    lo.textContent = '';
    lo.appendChild(slotCard('Carried', s.slots[0]));
    lo.appendChild(slotCard('Second', s.slots[1]));
    drawSurvey($('brief-map'), m);
    const art = $('brief-art');
    art.hidden = !artOk[m.id];
    if (artOk[m.id]) art.src = `assets/art/${artList[m.id]}`;
  }
  $('brief-outfit').addEventListener('click', () => { tap(); outfitFrom = 'brief'; show('outfit'); });
  $('brief-go').addEventListener('click', () => { handlers.deploy(briefIndex); });

  /** The mission's map as a surveyor's sketch. Medallions are not marked. */
  function drawSurvey(canvas, m) {
    const g = canvas.getContext('2d'), W = m.map[0].length, H = m.map.length;
    const c = Math.floor(Math.min(canvas.width / W, canvas.height / H));
    const ox = Math.floor((canvas.width - W * c) / 2), oy = Math.floor((canvas.height - H * c) / 2);
    g.fillStyle = '#1c1511'; g.fillRect(0, 0, canvas.width, canvas.height);
    const pal = m.moodDef.ground;
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      const ch = m.map[z][x];
      let col = pal[(x * 7 + z * 13) % 5 === 0 ? 1 : 0];
      if (ch === '#') col = (x + z) % 2 ? '#3b2c23' : '#35271f';
      else if (ch === 'w') col = '#6e3b2c';
      else if (ch === 'H' || ch === 'D') col = '#8f4a38';
      else if (ch === ',') col = pal[1];
      else if (ch === '=' || ch === 'm') col = '#6b6460';
      else if ('cCbkoTAWtd>sS'.includes(ch)) col = pal[3];
      g.fillStyle = col; g.fillRect(ox + x * c, oy + z * c, c, c);
    }
    const mark = (ch, colour, draw) => {
      for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (m.map[z][x] === ch) { g.fillStyle = colour; g.strokeStyle = colour; draw(ox + (x + 0.5) * c, oy + (z + 0.5) * c); }
    };
    g.lineWidth = 2.5;
    mark('O', '#e6ac3c', (x, y) => { g.fillRect(x - c * 0.55, y - c * 0.55, c * 1.1, c * 1.1); g.strokeStyle = '#1c1511'; g.strokeRect(x - c * 0.55, y - c * 0.55, c * 1.1, c * 1.1); });
    mark('B', '#ff6a2b', (x, y) => { g.beginPath(); g.arc(x, y, c * 0.9, 0, 7); g.fill(); });
    mark('X', '#6dffa0', (x, y) => { g.beginPath(); g.moveTo(x - c * 0.6, y - c * 0.6); g.lineTo(x + c * 0.6, y + c * 0.6); g.moveTo(x + c * 0.6, y - c * 0.6); g.lineTo(x - c * 0.6, y + c * 0.6); g.stroke(); });
    mark('P', '#35c2b0', (x, y) => { g.beginPath(); g.arc(x, y, c * 0.65, 0, 7); g.fill(); g.strokeStyle = '#0c2a26'; g.stroke(); });
  }

  // ------------------------------------------------------------------ outfitter
  $('outfit-back').addEventListener('click', () => { tap(); show(outfitFrom); });
  for (const b of $('outfit-tabs').querySelectorAll('button')) b.addEventListener('click', () => { tap(); outfitTab = b.dataset.tab; renderOutfit(); });

  function buyButton(label, cost, onBuy, cls = '') {
    const b = el('button', `btn small ${cls}`);
    b.innerHTML = `${label} <span class="cost">${COIN} ${fmt(cost)}</span>`;
    const can = save.get().scrip >= cost;
    if (!can) b.classList.add('ghost');
    b.addEventListener('click', () => {
      if (onBuy()) { sfx('ui_buy'); renderOutfit(); } else { sfx('ui_deny'); b.animate([{ translate: '-4px 0' }, { translate: '4px 0' }, { translate: '0 0' }], { duration: 160 }); }
    });
    return b;
  }
  function levelPips(level, max) { const s = el('span', 'lv'); for (let i = 0; i < max; i++) s.appendChild(el('i', i < level ? 'on' : '')); return s; }

  function renderOutfit() {
    for (const b of $('outfit-tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === outfitTab);
    const body = $('outfit-body'), keep = body.scrollTop;
    body.textContent = '';
    if (outfitTab === 'weapons') body.appendChild(weaponCards());
    else if (outfitTab === 'gear') body.appendChild(gearCards());
    else body.appendChild(relicPanel());
    body.scrollTop = keep;
    refreshPurse();
  }

  function weaponCards() {
    const s = save.get(), wrap = el('div', 'cards');
    const maxes = { dmg: 140, rate: 12, range: 36, mag: 36 };
    for (const id of WEAPON_ORDER) {
      const w = WEAPONS[id], owned = save.owns(id);
      if (w.price < 0 && !owned) continue;                    // the relic rifle shows up once earned
      const st = weaponStats(id, s.weapons[id] || {}, s.gear);
      const slot = s.slots.indexOf(id);
      const card = el('article', `wcard${slot >= 0 ? ' equipped' : ''}${owned ? '' : ' locked'}`);
      const head = el('header');
      const img = el('img'); img.alt = ''; if (icons[id]) img.src = icons[id];
      head.appendChild(img);
      const t = el('div');
      t.appendChild(el('div', 'kind', slot >= 0 ? `${w.kind} · ${slot === 0 ? 'carried' : 'second'}` : w.kind));
      t.appendChild(el('h3', '', w.name));
      head.appendChild(t);
      card.appendChild(head);
      card.appendChild(el('p', 'blurb', w.blurb));
      const stats = el('div', 'stats');
      const rows = [['Damage', st.dmg * st.pellets, maxes.dmg, Math.round(st.dmg * st.pellets)], ['Rate', st.rate, maxes.rate, `${st.rate.toFixed(1)}/s`], ['Range', st.range, maxes.range, `${st.range} m`], ['Rounds', st.mag, maxes.mag, st.reserve === Infinity ? `${st.mag} / ∞` : `${st.mag} / ${st.reserve}`]];
      for (const [name, v, max, text] of rows) {
        stats.appendChild(el('span', '', name));
        const meter = el('div', 'meter'); const fill = el('i'); fill.style.width = `${Math.min(100, (v / max) * 100)}%`; meter.appendChild(fill);
        stats.appendChild(meter);
        stats.appendChild(el('b', '', String(text)));
      }
      card.appendChild(stats);
      if (!owned) {
        card.appendChild(buyButton('Buy', w.price, () => save.buyWeapon(id), 'primary'));
      } else {
        const row = el('div', 'row');
        for (const sl of [0, 1]) {
          const b = el('button', `btn small${slot === sl ? ' primary' : ''}`, slot === sl ? (sl === 0 ? 'Carried' : 'Second') : (sl === 0 ? 'Carry' : 'Take as second'));
          b.disabled = slot === sl;
          b.addEventListener('click', () => { save.equip(id, sl); sfx('reload'); renderOutfit(); });
          row.appendChild(b);
        }
        card.appendChild(row);
        const ups = el('div', 'ups');
        for (const [track, u] of Object.entries(WEAPON_UPGRADES)) {
          const level = s.weapons[id][track] || 0;
          const line = el('div', 'up');
          const name = el('div', 'name', u.name);
          name.appendChild(levelPips(level, u.max));
          name.appendChild(el('small', '', u.text));
          line.appendChild(name);
          if (level < u.max) line.appendChild(buyButton('Upgrade', upgradeCost(id, track, level), () => save.upgradeWeapon(id, track, u.max)));
          else line.appendChild(el('span', 'kind', 'Maxed'));
          ups.appendChild(line);
        }
        card.appendChild(ups);
      }
      wrap.appendChild(card);
    }
    return wrap;
  }

  function gearCards() {
    const wrap = el('div', 'cards');
    for (const id of GEAR_ORDER) {
      const g = GEAR[id], level = save.gearLevel(id), max = g.cost.length;
      const card = el('article', 'gcard');
      const h = el('h3', '', g.name); h.appendChild(levelPips(level, max));
      card.appendChild(h);
      card.appendChild(el('p', '', g.text));
      card.appendChild(el('p', 'now', `Now: ${g.unit(level)}`));
      if (level < max) card.appendChild(buyButton(level ? 'Upgrade' : 'Buy', g.cost[level], () => save.buyGear(id)));
      else card.appendChild(el('span', 'kind', 'Maxed'));
      wrap.appendChild(card);
    }
    return wrap;
  }

  function relicPanel() {
    const wrap = el('div');
    const head = el('div', 'relic-head');
    head.appendChild(el('strong', '', `${save.totalRelics()}/${TOTAL_RELICS}`));
    head.appendChild(el('span', '', 'Brass medallions of the old Copperline. Three are hidden on every job. Each one pays 40 scrip, and the collection unlocks the rewards below.'));
    wrap.appendChild(head);
    const tiers = el('div', 'tiers');
    for (const t of save.claimable()) {
      const row = el('div', `tier${t.claimed ? ' claimed' : ''}`);
      row.appendChild(el('div', 'need', String(t.need)));
      const mid = el('div'); mid.appendChild(el('h3', '', t.name)); mid.appendChild(el('p', '', t.text));
      row.appendChild(mid);
      if (t.claimed) row.appendChild(el('span', 'kind', 'Claimed'));
      else if (t.reached) {
        const b = el('button', 'btn small primary', 'Claim');
        b.addEventListener('click', () => { if (save.claimTier(t.index)) { sfx('relic'); renderOutfit(); } });
        row.appendChild(b);
      } else row.appendChild(el('span', 'kind', `${t.need - save.totalRelics()} to go`));
      tiers.appendChild(row);
    }
    wrap.appendChild(tiers);
    return wrap;
  }

  // ------------------------------------------------------------------ pause, settings
  $('pause-resume').addEventListener('click', () => { tap(); handlers.resume(); });
  $('pause-restart').addEventListener('click', () => { tap(); handlers.restart(); });
  $('pause-quit').addEventListener('click', () => { tap(); handlers.quit(); });
  $('pause-settings').addEventListener('click', () => { tap(); settingsFrom = 'pause'; show('settings'); });
  function renderSettings() {
    const o = save.get().opts;
    $('opt-sfx').checked = o.sfx > 0; $('opt-music').checked = o.music > 0; $('opt-hints').checked = !!o.hints; $('opt-quality').value = o.quality;
    $('reset-confirm').hidden = true;
    $('settings-reset').hidden = settingsFrom !== 'title';
  }
  const applyOptions = () => {
    const o = save.get().opts;
    o.sfx = $('opt-sfx').checked ? 1 : 0; o.music = $('opt-music').checked ? 1 : 0; o.hints = $('opt-hints').checked; o.quality = $('opt-quality').value;
    save.save();
    handlers.options(o);
  };
  for (const id of ['opt-sfx', 'opt-music', 'opt-hints', 'opt-quality']) $(id).addEventListener('change', applyOptions);
  $('settings-done').addEventListener('click', () => { tap(); show(settingsFrom); });
  $('settings-reset').addEventListener('click', () => { $('reset-confirm').hidden = false; });
  $('reset-no').addEventListener('click', () => { $('reset-confirm').hidden = true; });
  $('reset-yes').addEventListener('click', () => { save.reset(); sfx('ui_deny'); show('title'); });

  // ------------------------------------------------------------------ results
  function showResult({ result, mission, run, slip, index }) {
    const card = $('s-result').querySelector('.card');
    card.classList.toggle('failed', result !== 'done');
    $('result-place').textContent = `${mission.place} · ${clock(run.time)}`;
    $('result-title').textContent = result === 'done' ? 'Job done' : 'Warden down';
    const stars = $('result-stars');
    stars.hidden = result !== 'done';
    const list = $('result-list'); list.textContent = '';
    const table = $('result-slip'); table.textContent = '';
    const line = (label, value, cls = '') => { const tr = el('tr', cls); tr.appendChild(el('td', '', label)); tr.appendChild(el('td', '', value)); table.appendChild(tr); };
    if (result === 'done') {
      [...stars.children].forEach((s, i) => {
        s.className = '';
        if (slip.stars[i]) setTimeout(() => { s.className = 'on'; sfx('star'); }, 350 + i * 320);
      });
      [mission.objective.text, mission.star2.text, 'Find all three medallions'].forEach((t, i) => list.appendChild(el('li', slip.stars[i] ? 'on' : '', t)));
      line(slip.first ? 'Mission fee' : 'Mission fee (repeat run)', `+${fmt(slip.fee)}`);
      line(`Scrip picked up${slip.mult > 1 ? ` (x${slip.mult.toFixed(2)})` : ''}`, `+${fmt(slip.loot)}`);
      if (slip.starBonus) line(`New stars x${slip.newStars}`, `+${fmt(slip.starBonus)}`);
      line('Paid out', `${fmt(slip.total)} scrip`, 'total');
    } else {
      list.appendChild(el('li', '', `${run.kills} Jackals put down before you fell`));
      line('Scrip salvaged (half)', `+${fmt(slip.loot)}`, 'total');
    }
    const buttons = $('result-buttons'); buttons.textContent = '';
    const add = (label, cls, fn) => { const b = el('button', `btn ${cls}`, label); b.addEventListener('click', () => { tap(); fn(); }); buttons.appendChild(b); };
    const next = index + 1;
    if (result === 'done' && next < MISSIONS.length) add('Next job', 'primary', () => { briefIndex = next; show('brief'); handlers.title(); });
    if (result !== 'done') add('Try again', 'primary', () => handlers.deploy(index));
    add('Outfitter', '', () => { outfitFrom = 'missions'; show('outfit'); handlers.title(); });
    if (result === 'done') add('Run it again', '', () => handlers.deploy(index));
    add('All jobs', 'ghost', () => { show('missions'); handlers.title(); });
    show('result');
  }

  // ------------------------------------------------------------------ in-mission display
  const hudEl = $('hud');
  const cache = {};
  const set = (key, value, apply) => { if (cache[key] !== value) { cache[key] = value; apply(value); } };
  let mapBase = null, mapLevel = null, hurtTimer = 0;
  const mapCanvas = $('minimap'), mg = mapCanvas.getContext('2d');

  const hud = {
    show(on) { hudEl.hidden = !on; if (!on) { $('hurt').className = ''; $('hurt').style.opacity = 0; } for (const k of Object.keys(cache)) delete cache[k]; },
    setHealth(hp, max, shield, maxShield) {
      set('hp', Math.ceil(hp), (v) => { $('hp-text').textContent = v; });
      set('hpf', Math.round((hp / max) * 100), (v) => { $('hp-fill').style.transform = `scaleX(${v / 100})`; $('hp-fill').parentElement.classList.toggle('hurt', v < 35); $('hurt').classList.toggle('low', v > 0 && v < 28); });
      set('shmax', maxShield, (v) => { $('sh-bar').hidden = v <= 0; });
      if (maxShield > 0) set('shf', Math.round((shield / maxShield) * 100), (v) => { $('sh-fill').style.transform = `scaleX(${v / 100})`; });
    },
    setWeapon(w) {
      if (!w) { delete cache.wid; delete cache.ammo; return; }
      set('wid', w.id, (id) => { $('weapon-name').textContent = w.name; const img = $('weapon-icon'); if (icons[id]) { img.src = icons[id]; img.hidden = false; } else img.hidden = true; });
      set('ammo', `${w.mag}/${w.reserve}`, () => { const b = $('weapon-ammo'); b.textContent = `${w.mag} / ${w.reserve === Infinity ? '∞' : w.reserve}`; b.classList.toggle('dry', w.mag === 0); });
      set('reload', w.reload < 0 ? -1 : Math.round(w.reload * 50), (v) => { $('reload-fill').style.transform = `scaleX(${v < 0 ? 0 : v / 50})`; });
      set('other', w.other || '', (v) => { $('act-swap').hidden = !v; });
    },
    setCounts(dynamite, medkits, dash) {
      set('dyn', dynamite, (v) => { $('dynamite-count').textContent = v; $('act-dynamite').classList.toggle('empty', v <= 0); });
      set('med', medkits, (v) => { $('medkit-count').textContent = v; $('act-medkit').classList.toggle('empty', v <= 0); });
      set('dash', Math.round(dash * 25), (v) => { $('dash-cool').style.transform = `scaleY(${1 - v / 25})`; });
    },
    setScrip(n) { set('scrip', n, (v) => { $('hud-scrip').textContent = fmt(v); }); },
    setObjective(text, count) { set('goal', `${text}|${count}`, () => { $('goal-text').textContent = text; $('goal-count').textContent = count; $('pause-goal').textContent = text; }); },
    setRelics(flags) { [...$('relic-pips').children].forEach((p, i) => p.classList.toggle('on', !!flags[i])); },
    toast(text, cls = '') {
      const box = $('toasts');
      while (box.children.length >= 2) box.firstChild.remove();
      const t = el('div', `toast ${cls}`, text);
      box.appendChild(t);
      setTimeout(() => t.remove(), cls === 'hint' ? 6500 : 4200);
    },
    bossBar(name, frac) {
      if (name === null) { $('boss').hidden = true; return; }
      $('boss').hidden = false; $('boss-name').textContent = name;
      $('boss-fill').style.transform = `scaleX(${Math.max(0, frac)})`;
    },
    setTimer(seconds) {
      if (seconds === null) { $('timer').hidden = true; return; }
      $('timer').hidden = false;
      set('timer', Math.ceil(seconds), (v) => { $('timer').textContent = clock(v); });
    },
    setArrow(on, angle = 0, dist = 0, cls = '') {
      const a = $('arrow');
      a.hidden = !on;
      if (!on) return;
      a.className = cls;
      a.style.setProperty('--a', `${angle.toFixed(3)}rad`);
      a.style.setProperty('--r', `${Math.round(Math.min(innerWidth, innerHeight) * 0.4)}px`);
      $('arrow-dist').textContent = `${dist} m`;
    },
    hurt(amount) {
      const h = $('hurt');
      h.style.transition = 'none'; h.style.opacity = String(0.35 + amount * 0.5);
      clearTimeout(hurtTimer);
      hurtTimer = setTimeout(() => { h.style.transition = ''; h.style.opacity = ''; }, 60);
    },
    /** Round map centred on the player, turned to match the camera. */
    drawMap(level, player, enemies, targets, exit, pickups) {
      if (mapLevel !== level) {
        mapLevel = level;
        mapBase = document.createElement('canvas');
        mapBase.width = level.W * 4; mapBase.height = level.H * 4;
        const g = mapBase.getContext('2d');
        for (let z = 0; z < level.H; z++) for (let x = 0; x < level.W; x++) {
          const ch = level.map[z][x];
          g.fillStyle = ch === '#' ? 'rgba(20,14,11,0.9)' : ch === 'w' ? '#5a3226' : (ch === 'H' || ch === 'D') ? '#7a4132' : 'rgba(214,180,128,0.55)';
          g.fillRect(x * 4, z * 4, 4, 4);
        }
      }
      const S = mapCanvas.width, half = S / 2, scale = half / 24;
      mg.setTransform(1, 0, 0, 1, 0, 0);
      mg.clearRect(0, 0, S, S);
      mg.save();
      mg.beginPath(); mg.arc(half, half, half, 0, 7); mg.clip();
      mg.fillStyle = 'rgba(20,14,11,0.75)'; mg.fillRect(0, 0, S, S);
      // world (x, z) -> map: right axis across, forward axis up
      mg.setTransform(view.rightX * scale, -view.fwdX * scale, view.rightZ * scale, -view.fwdZ * scale, half, half);
      mg.translate(-player.x, -player.z);
      mg.imageSmoothingEnabled = false;
      mg.drawImage(mapBase, 0, 0, level.W * TILE, level.H * TILE);
      const dot = (x, z, r, colour) => { mg.fillStyle = colour; mg.beginPath(); mg.arc(x, z, r, 0, 7); mg.fill(); };
      for (const p of pickups) if (p.kind === 'health' || p.kind === 'ammo') dot(p.x, p.z, 0.8, p.kind === 'health' ? '#ff8a7a' : '#b8f07a');
      for (const t of targets) dot(t.x, t.z, 1.5, '#e6ac3c');
      if (exit) dot(exit.x, exit.z, 1.8, '#6dffa0');
      for (const e of enemies) if (!e.dead && (e.state !== 'idle' || e.canSee)) dot(e.x, e.z, e.def.boss ? 2 : 1.2, '#ff4a35');
      mg.restore();
      mg.setTransform(1, 0, 0, 1, half, half);
      // the player: an arrowhead in the direction faced, in screen terms
      const fx = Math.sin(player.face), fz = Math.cos(player.face);
      const a = Math.atan2(fx * view.rightX + fz * view.rightZ, fx * view.fwdX + fz * view.fwdZ);
      mg.rotate(a);
      mg.fillStyle = '#5ff0dc'; mg.strokeStyle = '#06211d'; mg.lineWidth = 2;
      mg.beginPath(); mg.moveTo(0, -9); mg.lineTo(6.5, 7); mg.lineTo(0, 3.5); mg.lineTo(-6.5, 7); mg.closePath(); mg.stroke(); mg.fill();
      mg.setTransform(1, 0, 0, 1, 0, 0);
    },
  };

  return {
    show, hud, showResult,
    setIcons(map) { icons = map; },
    get current() { return current; },
    hideMenus() { for (const s of screens) $(`s-${s}`).hidden = true; current = null; },
    setLoading(frac, text) { $('load-fill').style.transform = `scaleX(${frac})`; if (text) $('load-text').textContent = text; },
    hideLoading() { $('loading').classList.add('gone'); setTimeout(() => { $('loading').hidden = true; }, 500); },
    /** Title picture: a tall one, and a wide one for landscape when the manifest lists it. */
    setTitleArt() {
      artReady.then(() => {
        const box = $('title-art');
        // absolute addresses: a url() inside a custom property is otherwise resolved against the stylesheet
        const abs = (file) => `url("${new URL(`assets/art/${file}`, document.baseURI).href}")`;
        box.style.setProperty('--tall', abs(artList.title));
        box.style.setProperty('--wide', abs(artList['title-wide'] || artList.title));
      });
    },
    setVignette(v) { $('shade').style.setProperty('--vignette', String(v)); },
  };
}
