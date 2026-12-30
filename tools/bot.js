// A simple robot player for tests. Loaded into the page by a test script, then:
//   startBot({ god: false })   plays the current mission through the game's own controls
// It walks the level's flow field to the nearest thing the objective needs, shoots what it can
// see, backs off when hurt and uses its medkits. It is not clever; it shows that every mission
// can be finished and roughly how hard each one is.
window.startBot = function startBot(opts = {}) {
  const c = window.cinder.controls, v = window.cinder.view;
  let field = null, goalKey = '', fieldT = 0, strafe = 1, strafeT = 0, swapT = 0;
  const log = { medkits: 0, dashes: 0 };
  window.botLog = log;
  c.script = (s) => {
    const m = window.cinder.mission;
    if (!m || m.ended) { s.move.x = 0; s.move.y = 0; s.fire = false; s.aim.active = false; return; }
    const p = m.player, lvl = m.level, kind = m.mission.objective.kind;
    if (opts.god) { p.hp = p.maxHp; }
    const dist = (o) => Math.hypot(o.x - p.x, o.z - p.z);
    const alive = m.enemies.filter((e) => !e.dead);
    const seen = alive.filter((e) => dist(e) < 17 && lvl.clearLine(p.x, p.z, e.x, e.z)).sort((a, b) => dist(a) - dist(b));
    const nearest = (list) => list.slice().sort((a, b) => dist(a) - dist(b))[0] || null;

    // what to walk toward
    let goal = null, shootAt = null;
    if (m.phase === 'exit') goal = lvl.spawns.exit;
    else if (kind === 'collect') goal = nearest(m.pickups.filter((q) => q.kind === 'box'));
    else if (kind === 'destroy') { goal = nearest(lvl.breakables.filter((b) => b.objective !== undefined && !b.col.dead)); if (goal && dist(goal) < 9) shootAt = goal; }
    else if (kind === 'rescue') goal = nearest(m.miners.filter((q) => q.state === 'tied'));
    else if (kind === 'survive') goal = dist(lvl.spawns.player) > 6 ? lvl.spawns.player : null;
    if (!goal || (kind === 'clear' || kind === 'boss')) goal = goal || nearest(alive);
    // grab bandages when hurt
    if (p.hp < p.maxHp * 0.5) { const h = nearest(m.pickups.filter((q) => q.kind === 'health')); if (h && dist(h) < 14) goal = h; }

    let mx = 0, mz = 0;
    if (goal) {
      const key = `${Math.round(goal.x)},${Math.round(goal.z)}`;
      fieldT -= 1 / 30;
      if (key !== goalKey || fieldT <= 0) { field = lvl.flowField(goal.x, goal.z, field || undefined); goalKey = key; fieldT = 0.5; }
      const d = lvl.flowDir(field, p.x, p.z);
      mx = d.x; mz = d.z;
      const near = shootAt ? 6.5 : (goal.state === 'tied' ? 1.6 : 0.6);
      if (dist(goal) < near) { mx = 0; mz = 0; }
    }
    // fight what is in view: hold ground and sidestep, back away when close or hurt
    const target = seen[0];
    if (target) {
      const d = dist(target), ax = (target.x - p.x) / d, az = (target.z - p.z) / d;
      strafeT -= 1 / 30; if (strafeT <= 0) { strafe = -strafe; strafeT = 0.6 + Math.random() * 1.2; }
      const range = m.player.weapons[m.player.cur].stats.range;
      if (d < 5 || p.hp < p.maxHp * 0.35) { mx = -ax + az * strafe * 0.6; mz = -az - ax * strafe * 0.6; }
      else if (d < range * 0.8 && m.phase !== 'exit' && kind !== 'collect' && kind !== 'rescue') { mx = az * strafe; mz = -ax * strafe; }
      else { mx = mx * 0.8 + az * strafe * 0.5; mz = mz * 0.8 - ax * strafe * 0.5; }
    }
    const aimAt = target || shootAt;
    if (aimAt) {
      const d = dist(aimAt) || 1, ax = (aimAt.x - p.x) / d, az = (aimAt.z - p.z) / d;
      s.aim.x = ax * v.rightX + az * v.rightZ; s.aim.y = -(ax * v.fwdX + az * v.fwdZ);
      s.aim.active = true; s.aim.mag = 1;
      s.fire = d < m.player.weapons[m.player.cur].stats.range + 1;
    } else { s.aim.active = false; s.fire = false; }
    const len = Math.hypot(mx, mz) || 1;
    s.move.x = (mx * v.rightX + mz * v.rightZ) / len; s.move.y = -(mx * v.fwdX + mz * v.fwdZ) / len;
    if (!mx && !mz) { s.move.x = 0; s.move.y = 0; }

    log.goal = goal ? [goal.x, goal.z, goal.kind || goal.type || ''] : null; log.move = [mx, mz]; log.target = target ? target.type : null;
    if (p.hp < p.maxHp * 0.4 && p.medkits > 0) { s.pressed.add('medkit'); log.medkits++; }
    // out of rounds for this weapon: change to the other
    const w = p.weapons[p.cur];
    swapT -= 1 / 30;
    if (w.mag === 0 && w.reserve <= 0 && p.weapons.length > 1 && swapT <= 0) { s.pressed.add('swap'); swapT = 1; }
    if (target && p.dashCd <= 0 && (target.windT > 0 || dist(target) < 3)) { s.pressed.add('dash'); log.dashes++; }
    if (target && opts.dynamite && p.dynamite > 0 && dist(target) < 8 && Math.random() < 0.01) s.pressed.add('dynamite');
  };
};
