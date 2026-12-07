'use strict';

// Bot brain: makes a Bot play like a person instead of a random walker.
//
// A bot roams the map exploring places it hasn't been for a while, stops at trees / rocks /
// lakes / bushes like it is gathering, spots enemies inside a screen-sized area, reacts after a
// human-ish delay, leads its shots with a little error, strafes and keeps its range, dodges
// incoming bullets, backs off or hides (caves hide a bot from other bots) when hurt, and chases
// what it lost sight of. Every bot has a stable personality derived from its team and number, so
// "red bot 34" behaves the same way every session. Nothing here is saved.
//
// This file only decides WHAT a bot does (where to step, when/where to launch a bullet). Every
// gameplay number (speed, damage, reload, hit radii...) still comes from the bot's upgrades and
// the existing Bullet / Fighter code. Hooks live in entities.js (Bot.update/awardKill/die and the
// non-lethal branch of Bullet.update).
(function (S) {
  const BS = S.BS;
  const SIGHT_X = 560, SIGHT_Y = 360;   // what a bot can see: about one screen around it
  const MAX_SHOT = 720;                 // never opens fire on something farther than this
  const AVOID_R = 110;                  // keeps this far from enemies it isn't deliberately ramming
  const GATHER_SCALE = 0.12;            // chance multiplier for choosing to gather instead of roam
  const ROAM_PULL = 40;                 // how many cells of walking a never-visited cell is worth
  const ROAM_HORIZON = 15000;           // ticks (5 min) until a cell counts as fully "stale"
  const FIELD_CAP = 2600;               // path fields kept in memory (about 35 KB each)
  const GRUDGE_TICKS = 18000;           // a bot remembers who killed it for 6 minutes (bots walk ~0.26 cells/s)
  const HUNT_CELLS = 250;               // it only goes hunting if the killer is within this many cells of walking
  const MAX_AVENGERS = 5;               // most bots that will hunt the same killer at once
  const HALF = 11;                      // body half-size used for wall checks (keeps the sprite inside)

  const ROAM = 0, IDLE = 1, GATHER = 2, ENGAGE = 3, CHASE = 4, FLEE = 5, NEED = 6;
  const STATE_NAMES = ['roam', 'idle', 'gather', 'engage', 'chase', 'flee', 'need'];

  const lerp = (a, b, t) => a + (b - a) * t;
  const between = (r, range) => lerp(range[0], range[1], r());

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Upgrade order: Speed, Max Health, Regen, Bullet Dmg, Bullet Speed, Bounces, Max Bullets,
  // Armor, Reload, Body Dmg. Bullet Speed is never picked: bullets already move 20 px/tick and
  // a hit needs a sample inside a 10 px radius, so faster bullets would skip over targets.
  const UPGRADE_CAP = [16, 400, 3, 40, 20, 6, 8, 5, 14, 14];
  const ARCHETYPES = [
    { name: 'rusher',    p: 0.16, aggr: [0.8, 1.0],  range: [110, 190], flee: [0.10, 0.22], curious: [0.05, 0.20], skill: [0.35, 0.80],
      build: [1.5, 1.5, 1.5, 1.5, 0, 0.3, 1.0, 2.0, 1.0, 2.5] },
    { name: 'sniper',    p: 0.18, aggr: [0.35, 0.6], range: [380, 480], flee: [0.30, 0.45], curious: [0.10, 0.30], skill: [0.60, 1.00],
      build: [1.0, 1.0, 1.5, 2.5, 0, 1.0, 1.5, 0.3, 2.5, 0.2] },
    { name: 'tank',      p: 0.14, aggr: [0.55, 0.8], range: [230, 320], flee: [0.10, 0.20], curious: [0.10, 0.25], skill: [0.30, 0.70],
      build: [0.5, 2.5, 2.0, 1.0, 0, 0.3, 1.0, 2.5, 1.0, 1.5] },
    { name: 'scavenger', p: 0.20, aggr: [0.15, 0.4], range: [300, 400], flee: [0.40, 0.60], curious: [0.45, 0.75], skill: [0.25, 0.65],
      build: [2.0, 1.5, 1.5, 1.0, 0, 0.5, 1.0, 0.8, 1.0, 0.5] },
    { name: 'balanced',  p: 0.32, aggr: [0.45, 0.8], range: [220, 360], flee: [0.20, 0.35], curious: [0.20, 0.40], skill: [0.30, 0.85],
      build: [1.0, 1.0, 1.3, 1.0, 0, 0.5, 1.0, 0.8, 1.0, 1.0] },
  ];

  // What a bot tries instead after its current style gets it killed.
  const SWITCH = {
    rammer: ['runner', '', 'camper', ''],
    camper: ['rammer', '', 'runner', ''],
    runner: ['camper', '', 'coward', ''],
    coward: ['runner', ''],
    '': ['camper', 'runner', 'coward', 'rammer'],
  };

  // ---------- Navigation ----------
  // Cell-level pathing. BFS distance fields are computed per goal cell on demand and cached
  // (the map never changes), so following a path is just "step to the neighbour with a lower
  // number". Cell ids use the same layout as GameMap.cells: id = cx * h + cy.
  class Nav {
    // `avoid` is a block id this nav treats as a wall (the enemy base), so bots never plan a route into it.
    constructor(map, avoid) {
      this.map = map;
      this.w = map.w;
      this.h = map.h;
      const n = this.w * this.h;
      this.ok = new Uint8Array(n);          // walkable
      this.walk = [];                       // ids of walkable cells
      this.caves = [];                      // ids of cave cells
      for (let id = 0; id < n; id++) {
        const blk = S.BLOCKS[map.cells[id]];
        if (!blk.solid && map.cells[id] !== avoid) { this.ok[id] = blk.cave ? 2 : 1; this.walk.push(id); if (blk.cave) this.caves.push(id); }
      }
      // base cells per team (block 4 = blue base, 3 = red base): warm shelter for cold bots
      this.homes = { blue: [], red: [] };
      this.base = new Uint8Array(n);        // 1 = blue base, 2 = red base
      for (const id of this.walk) {
        const blk = map.cells[id];
        if (blk === 4) { this.homes.blue.push(id); this.base[id] = 1; }
        else if (blk === 3) { this.homes.red.push(id); this.base[id] = 2; }
      }
      this.fields = new Array(n);
      this.nFields = 0;                     // cached fields; capped (see field) because the map is big
      this.stamp = 0;
      this.queue = new Int32Array(n);
      this.res = [];                        // gatherable resources standing on walkable ground
      this.bushes = []; this.lakes = []; this.fires = [];   // the same, by kind (bot needs); fires include unlit ones
      this.resIn = 0;
    }
    cellOf(x, y) {
      let cx = Math.floor(x / BS), cy = Math.floor(y / BS);
      if (cx < 0) cx = 0; else if (cx >= this.w) cx = this.w - 1;
      if (cy < 0) cy = 0; else if (cy >= this.h) cy = this.h - 1;
      return cx * this.h + cy;
    }
    cx(id) { return (Math.floor(id / this.h) + 0.5) * BS; }
    cy(id) { return ((id % this.h) + 0.5) * BS; }

    field(goal) {
      let f = this.fields[goal];
      if (f) { f.used = ++this.stamp; return f; }
      if (this.nFields >= FIELD_CAP) this.evict();
      const h = this.h, w = this.w, ok = this.ok, q = this.queue;
      f = new Int16Array(w * h).fill(-1);
      let head = 0, tail = 0;
      f[goal] = 0;
      q[tail++] = goal;
      while (head < tail) {
        const id = q[head++], d = f[id] + 1;
        const cx = Math.floor(id / h), cy = id - cx * h;
        if (cx > 0     && ok[id - h] && f[id - h] < 0) { f[id - h] = d; q[tail++] = id - h; }
        if (cx < w - 1 && ok[id + h] && f[id + h] < 0) { f[id + h] = d; q[tail++] = id + h; }
        if (cy > 0     && ok[id - 1] && f[id - 1] < 0) { f[id - 1] = d; q[tail++] = id - 1; }
        if (cy < h - 1 && ok[id + 1] && f[id + 1] < 0) { f[id + 1] = d; q[tail++] = id + 1; }
      }
      this.fields[goal] = f;
      this.nFields++;
      f.used = ++this.stamp;
      return f;
    }

    // Drop the least recently used 40% of the cached fields (they are cheap to rebuild).
    evict() {
      const have = [];
      for (let id = 0; id < this.fields.length; id++) if (this.fields[id]) have.push(id);
      have.sort((a, b) => this.fields[a].used - this.fields[b].used);
      const drop = Math.floor(have.length * 0.4);
      for (let i = 0; i < drop; i++) this.fields[have[i]] = undefined;
      this.nFields -= drop;
    }

    // Next cell on the way to the field's goal, or `from` if there is none. `rot` rotates the
    // neighbour order so different bots take different (equally short) routes.
    step(from, f, rot) {
      const cur = f[from];
      if (cur <= 0) return from;
      const h = this.h, w = this.w, ok = this.ok;
      const cx = Math.floor(from / h), cy = from - cx * h;
      for (let k = 0; k < 4; k++) {
        let nb = -1;
        switch ((k + rot) & 3) {
          case 0: if (cx > 0)     nb = from - h; break;
          case 1: if (cx < w - 1) nb = from + h; break;
          case 2: if (cy > 0)     nb = from - 1; break;
          default: if (cy < h - 1) nb = from + 1;
        }
        if (nb >= 0 && ok[nb] && f[nb] >= 0 && f[nb] < cur) return nb;
      }
      return from;
    }

    // Trees, rocks, lakes and bushes that stand on walkable ground. Refreshed now and then since
    // rocks respawn elsewhere and the player can plant trees.
    refresh(world) {
      if (--this.resIn > 0) return;
      this.resIn = 500;
      const out = [], bushes = [], lakes = [], fires = [];
      for (const e of world.entities) {
        if (e.gone || !e.usable) continue;
        const c = this.cellOf(e.x, e.y);
        if (!this.ok[c]) continue;
        if (e instanceof S.Campfire) { e._nc = c; fires.push(e); continue; }
        out.push(e);
        if (e instanceof S.Bush) { e._nc = c; bushes.push(e); }
        else if (e instanceof S.Lake) { e._nc = c; lakes.push(e); }
      }
      this.res = out;
      this.bushes = bushes; this.lakes = lakes; this.fires = fires;
    }
  }

  // One Nav per team: each keeps out of the enemy base (bullets vanish there and tanks burn).
  S.getNav = function (world, team) {
    if (!S._navs || S._navs.map !== world.map) S._navs = { map: world.map };
    const key = team ? team.name : 'all';
    return S._navs[key] || (S._navs[key] = new Nav(world.map, team ? team.enemy.homeBlock : 0));
  };

  // ---------- Brain ----------
  const SEP_R = 140;                    // teammates closer than this push each other apart
  const senseScratch = [];
  const sepScratch = [];
  // When each cell was last visited (or claimed as a roam goal) by anyone on the team, so bots
  // head for places their side hasn't been to lately instead of all crowding the same spots.
  const teamVisit = {};
  const friendScratch = [];
  const fleeScratch = [];
  const byScore = (a, b) => b.score - a.score;

  class BotBrain {
    constructor(bot) {
      this.bot = bot;
      this.ready = false;
    }

    init(w) {
      const b = this.bot;
      this.world = w;
      this.map = w.map;
      this.pass = b.team === w.blue;       // the player's team walks (and sees) through gates; red bots do not
      const nav = this.nav = S.getNav(w, b.team);
      this.visit = new Int32Array(nav.w * nav.h);
      this.tv = teamVisit[b.team.name] || (teamVisit[b.team.name] = new Int32Array(nav.w * nav.h));
      this.sepX = 0; this.sepY = 0;

      // personality: stable per (team, number)
      const r = mulberry32((Math.imul(b.num | 0, 2654435761) ^ (b.team.name === 'red' ? 0x9e3779b9 : 0x85ebca6b)) >>> 0);
      r(); r();
      let pick = r(), arch = ARCHETYPES[ARCHETYPES.length - 1];
      for (const a of ARCHETYPES) { if (pick < a.p) { arch = a; break; } pick -= a.p; }
      this.arch = arch;
      // Play style, on top of the personality: 1 in 10 rams, 2 camp, 2 run, 1 is a coward, 4 fight normally.
      const k = (b.num + (b.team.name === 'red' ? 0 : 5)) % 10;
      const style0 = k === 0 ? 'rammer' : k <= 2 ? 'camper' : k <= 4 ? 'runner' : k === 5 ? 'coward' : '';
      this.aggr = between(r, arch.aggr);
      this.range = between(r, arch.range);          // distance it likes to fight from
      this.fleeAt = between(r, arch.flee);          // hp fraction where it backs off
      this.curious = between(r, arch.curious);      // how often it goes gathering
      this.skill = between(r, arch.skill);
      this.build = arch.build;
      this.baseRange = this.range; this.baseFlee = this.fleeAt;
      // Grudges: the bot that killed us is remembered (kept across respawns, never saved). Bold bots
      // hold one; campers only shoot the killer on sight, the rest also go looking for it.
      this.deaths = 0;
      this.setStyle(style0);
      this.grudge = null; this.grudgeUntil = 0; this.huntAt = 0; this.hunting = false; this.revenge = false;
      this.openAt = 0; this.openV = false; this.pounceUntil = 0;
      const sk = this.skill;
      this.sigma = lerp(0.030, 0.007, sk);          // aim error, radians
      this.react = Math.round(lerp(32, 10, sk));    // ticks before it opens fire on a new target
      this.lead = lerp(0.55, 1.0, sk);              // how much of the needed lead it applies
      this.dodgeP = lerp(0.08, 0.60, sk);           // chance to dodge an incoming bullet
      this.turn = lerp(0.14, 0.35, sk);             // barrel turn speed, radians per tick
      this.gapMin = Math.round(lerp(18, 10, sk));   // ticks between shots
      this.gapVar = Math.round(lerp(26, 14, sk));
      this.maxFoes = Math.round(1 + this.aggr * 2 + sk * 0.6);   // how many at once it will take on
      this.rot = (b.num + (b.team.name === 'red' ? 1 : 2)) & 3;

      this.t = (b.num * 7) % 50;                    // so bots don't all think in lockstep
      this.cell = nav.cellOf(b.x + 5, b.y + 5);
      this.vx = 0; this.vy = 0;
      this.face = r() * Math.PI * 2;                // barrel direction
      this.lookAt = 0; this.lookTo = this.face;
      this.lx = 0; this.ly = 0;                     // lane offset inside corridors
      this.resetMind();
      this.ready = true;
      this.pickActivity(true);
    }

    // Forget everything transient (also used on respawn).
    resetMind() {
      this.state = IDLE;
      this.stateAt = 0;
      this.idleT = 0; this.useT = 0;
      this.goal = -1; this.gx = 0; this.gy = 0;
      this.target = null; this.los = false; this.acq = 0; this.foes = 0;
      this.rollUntil = 0; this.rollOk = false;
      this.tpx = 0; this.tpy = 0; this.tpt = 0; this.tvx = 0; this.tvy = 0;
      this.seenAt = -9999; this.lsx = 0; this.lsy = 0;
      this.chaseEnd = 0; this.fleeEnd = 0; this.noFlee = 0; this.shy = 0;
      this.alertAt = -1; this.alertX = 0; this.alertY = 0; this.hurtAt = -9999;
      this.fireCd = 0; this.strafe = 1; this.strafeT = 0;
      this.dodgeT = 0; this.dodgeCd = 0; this.dodgeX = 0; this.dodgeY = 0; this.ramTarget = null;
      this.dx = 0; this.dy = 0;                     // desired velocity this tick
      this.boost = 1; this.windup = 0; this.backoff = 0; this.touch = 0;
      this.hunting = false; this.pounceUntil = 0;
      this.stuckAt = 0; this.stuckX = 0; this.stuckY = 0; this.stuckN = 0; this.nudgeT = 0; this.nudgeX = 0; this.nudgeY = 0;
      this.near = [];
      this.nres = null; this.nkind = ''; this.gres = null; this.needCd = 0;   // what it is fetching / gathering
    }

    // Set the play style and everything derived from it (cowards fight from far and flee early;
    // cowards hold no grudge; campers hold one but never go hunting).
    setStyle(st) {
      this.style = st;
      const cow = st === 'coward';
      this.range = cow ? Math.max(this.baseRange, 380) : this.baseRange;
      this.fleeAt = cow ? Math.max(this.baseFlee, 0.35) : this.baseFlee;
      this.holds = this.aggr >= 0.4 && !cow;
      this.hunts = this.holds && st !== 'camper';
      if (!this.holds) this.grudge = null;
    }

    // Dying teaches a bot something: about 4 deaths in 10 it drops the style that just failed for
    // another one. Worked out from (number, death count), so no random calls and nothing saved.
    adapt() {
      const n = ++this.deaths, b = this.bot;
      const h = (Math.imul(b.num * 31 + n * 17 + (b.team.name === 'red' ? 7 : 3), 2654435761) >>> 0) / 4294967296;
      if (h >= 0.4) return;
      const opts = SWITCH[this.style];
      this.setStyle(opts[Math.floor(h / 0.4 * opts.length) % opts.length]);
      this.switchedAt = this.t;
    }

    respawn() {
      if (!this.ready) return;
      this.adapt();
      this.resetMind();
      this.vx = 0; this.vy = 0;
      this.cell = this.nav.cellOf(this.bot.x + 5, this.bot.y + 5);
      this.stuckX = this.bot.x; this.stuckY = this.bot.y;
      this.pickActivity(true);
    }

    // Called from Bullet.update when this bot survives a hit.
    onHit(shooter) {
      if (!this.ready) return;
      this.hurtAt = this.t;
      if (shooter && !shooter.gone) {
        this.alertAt = this.t;
        this.alertX = shooter.x;
        this.alertY = shooter.y;
      }
    }

    // This bot was just killed by `k` (called before it respawns).
    noteKiller(k) {
      if (!this.ready || !this.holds || !k || k === this.bot) return;
      if (!(k instanceof S.Bot || k instanceof S.Player)) return;
      let n = 0;                                   // not everyone piles onto the same killer
      const m = this.bot.team.members;
      for (let i = 0; i < m.length; i++) if (m[i].brain && m[i].brain.grudge === k) n++;
      if (n >= MAX_AVENGERS) return;
      this.grudge = k;
      this.grudgeUntil = this.t + GRUDGE_TICKS;
      this.huntAt = 0;
    }

    // This bot just killed `victim`: if it was the one it held a grudge against, that settles it.
    settled(victim) {
      this.revenge = this.grudge === victim;
      if (this.revenge) { this.grudge = null; this.hunting = false; }
    }

    // Peaceful bots with a grudge walk toward whoever killed them (re-aimed every 2 s).
    hunt() {
      const g = this.grudge, t = this.t, st = this.state;
      if (g.gone || t > this.grudgeUntil) { this.grudge = null; this.hunting = false; return; }
      if (!this.hunts) return;
      if (!(st === ROAM || st === IDLE || st === GATHER || (st === CHASE && this.hunting))) return;
      if (t < this.huntAt) return;
      this.huntAt = t + 100;
      const cell = this.nav.cellOf(g.x + 5, g.y + 5), d = this.nav.field(this.cell)[cell];
      if (d < 0 || d > HUNT_CELLS) { this.hunting = false; return; }   // lost the trail
      this.goal = cell; this.gx = g.x + 5; this.gy = g.y + 5;
      this.chaseEnd = t + 200;
      this.hunting = true;
      if (st !== CHASE) this.setState(CHASE);
    }

    // A coward only fights when it has an opening: the target is hurt, or a teammate is already
    // shooting at it, or it is busy shooting somebody else. Re-checked every 8 ticks.
    opening(tg) {
      const t = this.t;
      if (t < this.openAt) return this.openV;
      this.openAt = t + 8;
      let v = tg.hp < tg.upgrades[1] * 0.5;
      if (!v && tg.brain && tg.brain.state === ENGAGE && tg.brain.target && tg.brain.target !== this.bot) v = true;
      if (!v) {
        const out = this.bot.team.grid.query(tg.x - 500, tg.y - 500, tg.x + 500, tg.y + 500, friendScratch);
        for (let i = 0; i < out.length; i++) {
          const f = out[i];
          if (f !== this.bot && f.brain && f.brain.target === tg && f.brain.state === ENGAGE && f.brain.los) { v = true; break; }
        }
      }
      return this.openV = v;
    }

    // ----- upgrades -----
    pickUpgrade(w) {
      if (!this.ready) this.init(w);
      const u = this.bot.upgrades, bw = this.build;
      let total = 0;
      const wts = [];
      for (let i = 0; i < bw.length; i++) {
        const wt = u[i] >= UPGRADE_CAP[i] ? 0 : bw[i];
        wts.push(wt);
        total += wt;
      }
      let r = Math.random() * total;
      for (let i = 0; i < wts.length; i++) {
        if (r < wts[i]) return i;
        r -= wts[i];
      }
      return 1;
    }

    // ----- helpers -----
    free(x, y) {                          // can the body stand here?
      const m = this.map, cx = x + 5, cy = y + 5;
      const pass = this.pass;                // blue bots walk through gates
      return !(m.solidAt(cx - HALF, cy - HALF, pass) || m.solidAt(cx + HALF, cy - HALF, pass) ||
               m.solidAt(cx - HALF, cy + HALF, pass) || m.solidAt(cx + HALF, cy + HALF, pass));
    }
    clear(ax, ay, bx, by) {               // straight line free of walls?
      const dx = bx - ax, dy = by - ay;
      const n = Math.ceil(Math.sqrt(dx * dx + dy * dy) / 90);
      const m = this.map;
      for (let i = 1; i < n; i++) {
        if (m.solidAt(ax + dx * i / n, ay + dy * i / n, this.pass)) return false;
      }
      if (m.wallCount && m.wallSeg(ax, ay, bx, by, this.pass)) return false;       // placed walls block sight too
      return true;
    }
    setState(s) { this.state = s; this.stateAt = this.t; }
    go(tx, ty) {                          // desired velocity toward a point
      const b = this.bot, dx = tx - (b.x + 5), dy = ty - (b.y + 5);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0.001) { const sp = b.upgrades[0] / d; this.dx = dx * sp; this.dy = dy * sp; }
    }
    goDir(ux, uy) { const sp = this.bot.upgrades[0]; this.dx = ux * sp; this.dy = uy * sp; }

    // Follow the path to goal cell; heads for (gx, gy) once inside it. True when there.
    follow(goal, gx, gy) {
      const nav = this.nav, b = this.bot;
      let tx = gx, ty = gy;
      if (this.cell !== goal) {
        const nx = nav.step(this.cell, nav.field(goal), this.rot);
        if (nx !== this.cell) { tx = nav.cx(nx) + this.lx; ty = nav.cy(nx) + this.ly; }
      }
      this.go(tx, ty);
      if (this.cell !== goal) return false;
      const dx = gx - (b.x + 5), dy = gy - (b.y + 5);
      return dx * dx + dy * dy < 900;
    }

    // ----- choosing what to do -----
    // Pick the next peaceful activity: usually roam somewhere not visited lately, sometimes go
    // look at a resource.
    pickActivity(first) {
      const nav = this.nav, w = this.world;
      this.lx = (Math.random() - 0.5) * BS * 0.5;      // a spot inside the cell, not at its edge
      this.ly = (Math.random() - 0.5) * BS * 0.5;
      nav.refresh(w);
      // Roam legs are short now (nearest unexplored cell), so this is rolled far more often than
      // it used to be: GATHER_SCALE keeps the share of time spent gathering about what it was.
      // It heads for the closest of a few random resources, not one anywhere on the map.
      if (!first && nav.res.length && Math.random() < this.curious * GATHER_SCALE) {
        const here = nav.field(this.cell);
        this.gres = null;
        let e = null, ed = 1e9;
        for (let k = 0; k < 5; k++) {
          const c = nav.res[Math.floor(Math.random() * nav.res.length)], d = here[nav.cellOf(c.x, c.y)];
          if (d >= 0 && d < ed) { e = c; ed = d; }
        }
        if (e) {
          this.goal = nav.cellOf(e.x, e.y); this.gx = e.x; this.gy = e.y; this.useT = 0;
          this.gres = e;
          this.setState(GATHER);
          return;
        }
      }
      // roam = explore. Score every reachable cell by how far it is to walk (in cells) minus a
      // bonus for being somewhere the team has NEVER been, or hasn't been for a long time, and go
      // to the cheapest one. Picking the nearest unexplored cell (instead of a random far one) is
      // what makes bots sweep up side corridors and dead ends instead of all re-walking the same
      // long main routes. Claiming the goal (below) keeps teammates from choosing the same cell.
      const walk = nav.walk, visit = this.visit, tv = this.tv, fromHere = nav.field(this.cell), t = this.t;
      // the more teammates are bunched around us, the more we want to head out farther from them
      const me = this.bot, around = me.team.grid.query(me.x - 600, me.y - 600, me.x + 600, me.y + 600, friendScratch);
      const crowd = Math.min(around.length - 1, 12) / 12;
      const rusher = this.arch.name === 'rusher';
      let best = -1, bestCost = 1e9;
      for (let k = 0; k < walk.length; k++) {
        const id = walk[k], d = fromHere[id];
        if (d < 2) continue;                       // unreachable (-1), here, or right next door
        const teamAge = tv[id] === 0 ? 1.5 : Math.min(t - tv[id], ROAM_HORIZON) / ROAM_HORIZON;   // never visited tops the scale
        const selfAge = visit[id] === 0 ? 1 : Math.min(t - visit[id], ROAM_HORIZON) / ROAM_HORIZON;
        let cost = d - teamAge * ROAM_PULL - selfAge * 4 - crowd * Math.min(d, 20) * 0.3;
        if (rusher) cost -= 6 * this.nearEnemyBase(id);
        if (cost > bestCost + 3) continue;
        cost += Math.random() * 3;                 // ties and near-ties: each bot picks a different one
        if (cost < bestCost) { bestCost = cost; best = id; }
      }
      if (best < 0) { this.setState(IDLE); this.idleT = 30; return; }
      this.goal = best;
      this.tv[best] = t;              // claim it, so teammates look elsewhere
      this.gx = nav.cx(best) + this.lx;
      this.gy = nav.cy(best) + this.ly;
      this.setState(ROAM);
    }

    // 0..1, how close a cell is to the enemy's side of the map (rushers like to go there).
    nearEnemyBase(id) {
      const nav = this.nav;
      const ey = this.bot.team.name === 'red' ? 0.85 : 0.15;     // blue bases sit low on y, red high
      const cy = (id % nav.h) / (nav.h - 1);
      return 1 - Math.abs(cy - ey);
    }

    // Fight or keep away? Rolled when it first sees someone, then kept for a few seconds so it
    // doesn't flip a coin every tick.
    wantsFight(hpf) {
      if (this.t >= this.rollUntil) {
        let p = this.aggr * (0.35 + 0.65 * Math.min(hpf, 1));
        if (this.t < this.shy) p *= 0.5;
        p /= 1 + 0.6 * this.friendsFighting();     // people don't all pile onto one fight
        this.rollOk = Math.random() < p;
        this.rollUntil = this.t + 150;
      }
      return this.rollOk;
    }

    // How many teammates nearby are already in a fight.
    friendsFighting() {
      const b = this.bot, out = b.team.grid.query(b.x - 450, b.y - 450, b.x + 450, b.y + 450, friendScratch);
      let n = 0;
      for (let i = 0; i < out.length; i++) {
        const f = out[i];
        if (f !== b && f.brain && f.brain.state === ENGAGE) n++;
      }
      return n;
    }

    // ----- seeing -----
    sense(w) {
      const b = this.bot, nav = this.nav, near = this.near;
      near.length = 0;
      const out = b.team.enemy.grid.query(b.x - SIGHT_X, b.y - SIGHT_Y, b.x + SIGHT_X, b.y + SIGHT_Y, senseScratch);
      const mine = nav.cellOf(b.x, b.y);
      for (let i = 0; i < out.length; i++) {
        const e = out[i];
        if (e.gone) continue;
        const dx = e.x - b.x, dy = e.y - b.y;
        if (dx > SIGHT_X || dx < -SIGHT_X || dy > SIGHT_Y || dy < -SIGHT_Y) continue;
        // an enemy in a cave is hidden from everyone outside that cell (original rule)
        if (this.map.blockAt(e.x, e.y).cave && nav.cellOf(e.x, e.y) !== mine) continue;
        near.push(e);
      }

      let best = null, bestScore = 1e9, bestLos = false, foes = 0;
      const n = Math.min(near.length, 8);
      for (let i = 0; i < n; i++) {
        const e = near[i];
        const dx = e.x - b.x, dy = e.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const los = this.clear(b.x + 3, b.y + 3, e.x, e.y);
        if (los && d < 500) foes++;
        const score = d - (los ? 200 : 0) - (e.hp < 40 ? 60 : 0) - (e === this.target ? 150 : 0) - (e === this.grudge ? 300 : 0) - (e.decoy ? S.DECOY.pull : 0);
        if (score < bestScore) { bestScore = score; best = e; bestLos = los; }
      }
      this.foes = foes;

      if (!best) { this.target = null; this.los = false; return; }
      if (best !== this.target) {
        this.target = best;
        this.acq = this.t;
        this.tpx = best.x; this.tpy = best.y; this.tpt = this.t;
        this.tvx = 0; this.tvy = 0;
      } else {
        const dt = this.t - this.tpt;
        if (dt > 0 && dt <= 12) {            // estimate its velocity from how it moved
          this.tvx = this.tvx * 0.5 + 0.5 * (best.x - this.tpx) / dt;
          this.tvy = this.tvy * 0.5 + 0.5 * (best.y - this.tpy) / dt;
        }
        this.tpx = best.x; this.tpy = best.y; this.tpt = this.t;
      }
      this.los = bestLos;
      if (bestLos) { this.lsx = best.x; this.lsy = best.y; this.seenAt = this.t; }
    }

    // ----- main entry: movement (called from Bot.move) -----
    update(w) {
      if (!this.ready) this.init(w);
      const b = this.bot;
      this.t++;
      this.cell = this.nav.cellOf(b.x + 5, b.y + 5);
      this.visit[this.cell] = this.t;
      this.tv[this.cell] = this.t;
      if (((this.t + b.num) & 3) === 0) { this.sense(w); this.sepScan(); }
      if (this.target && this.target.gone) { this.target = null; this.los = false; }
      this.dx = 0; this.dy = 0;
      this.ramTarget = null;
      this.boost = 1;
      this.decide(w);
      if (S.BOT_NEEDS && ((this.t + b.num) & 15) === 0) this.needsCheck(w);
      this.act(w);
      // a camper holds its spot for 24 of every 30 s, unless fleeing or fetching food / water
      const sit = this.style === 'camper' && (this.state === ROAM || this.state === IDLE || this.state === GATHER) &&
        (this.t + b.num * 97) % 1500 > 300;
      if (sit) { this.dx = 0; this.dy = 0; }
      this.avoid();
      if (!sit) this.separate();
      this.dodge();
      this.unstick();
      this.applyMove();
    }

    decide(w) {
      const b = this.bot, t = this.t, tg = this.target;
      const hpf = b.hp / b.upgrades[1];
      if (this.grudge) this.hunt();

      // hit by something we can't see: turn on it or get away, once per hit
      if (this.alertAt >= 0) {
        this.alertAt = -1;
        if (!tg && this.state !== FLEE) {
          if (hpf < this.fleeAt + 0.1 || this.style === 'coward') this.startFlee(this.alertX, this.alertY);
          else if (Math.random() < this.aggr / (1 + 0.6 * this.friendsFighting())) {   // not everyone piles in
            this.goal = this.nav.cellOf(this.alertX, this.alertY);
            this.gx = this.alertX; this.gy = this.alertY;
            this.chaseEnd = t + 250;
            this.setState(CHASE);
          }
        }
      }

      const seen = tg && this.los;              // only a clear line counts as an engagement
      // rammers and campers commit to any fight they see
      if (seen && (this.style === 'rammer' || this.style === 'camper')) {
        if (this.state !== ENGAGE) { this.setState(ENGAGE); this.windup = 35; }
        return;
      }
      if (seen && this.style === 'coward') {
        if (hpf >= this.fleeAt && this.opening(tg)) {            // an opening: jump in for a while
          if (this.state !== ENGAGE) this.setState(ENGAGE);
          this.pounceUntil = t + 200;
        } else if (this.state === ENGAGE && t < this.pounceUntil && hpf >= this.fleeAt) {
          // keep shooting until the pounce runs out
        } else if (this.state !== FLEE && t > this.noFlee) this.startFlee(tg.x, tg.y);
        return;
      }
      if (seen) {
        const crowded = this.foes > this.maxFoes && t > this.noFlee;     // too many of them: nobody fights a mob
        const vend = tg === this.grudge, fa = this.fleeAt * (vend ? 0.4 : 1);   // revenge makes it braver
        if (this.state === ENGAGE) {
          if ((hpf < fa && t > this.noFlee) || crowded) this.startFlee(tg.x, tg.y);
        } else if (this.state !== FLEE) {
          if (!crowded && !(hpf < fa) && (vend || this.wantsFight(hpf))) this.setState(ENGAGE);
          else this.startFlee(tg.x, tg.y);
        } else if (t > this.noFlee && !crowded && hpf >= fa + 0.25 && t - this.stateAt > 90 && (vend || this.wantsFight(hpf))) {
          this.setState(ENGAGE);               // patched up enough, fight again
        }
      } else if (this.state === ENGAGE) {
        // lost the line: maybe go after it for a bit, otherwise carry on
        if (this.style !== 'coward' && t - this.seenAt < 200 && (Math.random() < 0.1 + this.aggr * 0.4 || tg === this.grudge) && hpf >= this.fleeAt) {
          this.goal = this.nav.cellOf(this.lsx, this.lsy);
          this.gx = this.lsx; this.gy = this.lsy;
          this.chaseEnd = t + 120;
          this.setState(CHASE);
        } else {
          this.idleT = 10 + Math.random() * 30;
          this.setState(IDLE);
        }
      }
    }

    // Run to somewhere away from (fx, fy); a cave is best because other bots can't target into it.
    startFlee(fx, fy) {
      const nav = this.nav, t = this.t;
      const threat = nav.cellOf(fx, fy);
      const tcx = Math.floor(threat / nav.h), tcy = threat % nav.h;
      const fMe = nav.field(this.cell), fTh = nav.field(threat);
      // Every spot within a short run that we can reach before they do, best first.
      const cands = fleeScratch;
      cands.length = 0;
      for (let i = 0; i < nav.walk.length; i++) {
        const id = nav.walk[i];
        const mine = fMe[id], theirs = fTh[id];
        if (mine < 2 || mine > 16 || theirs < mine) continue;
        const cx = Math.floor(id / nav.h), cy = id % nav.h;
        const away = Math.sqrt((cx - tcx) * (cx - tcx) + (cy - tcy) * (cy - tcy));
        cands.push({ id, score: (theirs - mine) + away * 0.5 - mine * 0.2 + (nav.ok[id] === 2 ? 3 : 0) + Math.random() * 1.5 });
      }
      cands.sort(byScore);
      let best = -1;
      const hx = this.bot.x - fx, hy = this.bot.y - fy;
      for (let i = 0; i < cands.length && i < 10; i++) {
        const nb = nav.step(this.cell, nav.field(cands[i].id), this.rot);      // the first step must lead away
        if (nb === this.cell) continue;
        const sx = nav.cx(nb) - fx, sy = nav.cy(nb) - fy;
        if (sx * sx + sy * sy < hx * hx + hy * hy) continue;
        best = cands[i].id;
        break;
      }
      if (best < 0) {                          // cornered: back off and shoot instead of running
        this.noFlee = t + 40;
        if (this.target && this.los) this.setState(ENGAGE);
        return;
      }
      this.goal = best;
      this.gx = nav.cx(best) + (Math.random() - 0.5) * 300;
      this.gy = nav.cy(best) + (Math.random() - 0.5) * 300;
      this.fleeEnd = t + 150 + Math.random() * 150;
      this.shy = t + 500;
      this.setState(FLEE);
    }

    act(w) {
      const b = this.bot, t = this.t;
      switch (this.state) {
        case IDLE:
          if (--this.idleT <= 0) this.pickActivity(false);
          break;

        case ROAM:
          if (this.follow(this.goal, this.gx, this.gy)) {
            if (Math.random() < 0.5) { this.idleT = 20 + Math.random() * 100; this.setState(IDLE); }
            else this.pickActivity(false);
          }
          break;

        case GATHER:
          if (this.useT > 0) {                  // "using" the resource
            this.useT--;
            this.lookTo = Math.atan2(this.gy - (b.y + 5), this.gx - (b.x + 5));
            if (this.useT === 0) {
              this.gatherTake();
              this.pickActivity(false);
            }
          } else if (this.follow(this.goal, this.gx, this.gy)) {
            this.useT = 50 + Math.random() * 130;
          }
          break;

        case NEED:
          this.needAct(w);
          break;

        case CHASE:
          if (this.follow(this.goal, this.gx, this.gy) || t > this.chaseEnd) {
            this.idleT = 20 + Math.random() * 40;
            this.setState(IDLE);
          }
          break;

        case FLEE:
          if (this.follow(this.goal, this.gx, this.gy)) {
            this.idleT = 100 + Math.random() * 160;     // hide a while
            this.setState(IDLE);
          } else if (t > this.fleeEnd) {
            this.pickActivity(false);
          } else if (this.target && this.stuckN > 0) {   // cornered: fight
            this.noFlee = t + 200;
            this.setState(ENGAGE);
          }
          break;

        case ENGAGE:
          this.engage();
          break;
      }
    }

    // ----- needs (hunger / thirst / warmth) -----
    // Ordinary gathering at a bush or lake now really takes from it.
    gatherTake() {
      const e = this.gres, n = this.bot.needs;
      this.gres = null;
      if (!S.BOT_NEEDS || !n || !e || e.gone || !(e.stock > 0)) return;
      if (n.take(e instanceof S.Lake ? 'water' : 'berry')) e.stock--;
    }

    // Standing in a cave or on its own team's base keeps a bot from losing warmth at night.
    sheltered() {
      const nav = this.nav, c = this.cell;
      return nav.ok[c] === 2 || nav.base[c] === (this.bot.team.name === 'blue' ? 1 : 2);
    }

    // Every 16 ticks while the bot is not busy fighting: head for what it needs most.
    needsCheck(w) {
      const st = this.state;
      if (st !== ROAM && st !== IDLE && st !== GATHER) return;
      const n = this.bot.needs, B = S.BN, t = this.t;
      if (!n || !n.inited || t < this.needCd) return;
      const inCave = this.sheltered();
      const cold = !w.isDay() && n.warmth < B.coldAt;
      let kind = '', low = 1e9;
      if (n.thirst < B.seekAt && n.water === 0) { kind = 'water'; low = n.thirst; }
      if (n.hunger < B.seekAt && n.berries === 0 && n.hunger < low) { kind = 'berry'; low = n.hunger; }
      if (cold && !inCave && n.warmth < low) kind = 'warm';
      if (!kind) {
        if (cold && inCave) {               // sheltering in a cave from the cold: stay put
          if (st !== IDLE) this.setState(IDLE);
          this.idleT = 40;
        }
        return;
      }
      if (!this.seek(kind)) this.needCd = t + 150;     // nothing reachable right now, try again later
    }

    // Choose the nearest source of `kind` (path distance) and go there. False if there is none.
    seek(kind) {
      const nav = this.nav, here = nav.field(this.cell);
      let best = null, bd = 1e9, cave = -1;
      if (kind === 'warm') {
        for (const f of nav.fires) {
          if (f.gone || !f.lit) continue;
          const d = here[f._nc];
          if (d >= 0 && d < bd) { bd = d; best = f; }
        }
        const homes = nav.homes[this.bot.team.name];
        for (let k = 0; k < 2; k++) {          // a cave or our own base stops the cold losing more warmth
          const ids = k ? homes : nav.caves;
          for (let i = 0; i < ids.length; i++) {
            const id = ids[i], d = here[id];
            if (d >= 0 && d < bd) { bd = d; best = null; cave = id; }
          }
        }
        if (!best && cave < 0) return false;
        this.nres = best;
        if (best) { this.goal = best._nc; this.gx = best.x + 40; this.gy = best.y + 16; }
        else { this.goal = cave; this.gx = nav.cx(cave); this.gy = nav.cy(cave); }
      } else {
        const list = kind === 'water' ? nav.lakes : nav.bushes;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (e.gone || !(e.stock > 0)) continue;
          const d = here[e._nc];
          if (d >= 0 && d < bd) { bd = d; best = e; }
        }
        if (!best) return false;
        this.nres = best;
        this.goal = best._nc; this.gx = best.x; this.gy = best.y;
      }
      this.nkind = kind;
      this.useT = 0;
      this.lx = 0; this.ly = 0;
      this.setState(NEED);
      return true;
    }

    needAct(w) {
      const b = this.bot, n = b.needs, B = S.BN, r = this.nres, kind = this.nkind;
      if (!S.BOT_NEEDS || !n) { this.pickActivity(false); return; }
      if (kind === 'warm') {
        if (this.useT > 0) {                 // warming up / sheltering
          this.useT--;
          if ((n.thirst < B.seekAt && n.water === 0) || (n.hunger < B.seekAt && n.berries === 0)) {
            this.pickActivity(false); return;            // thirsty or hungry beats cold: needsCheck re-targets
          }
          if (this.useT === 0) {
            const keep = r ? (r.lit && !w.isDay() && n.warmth < 90) : !w.isDay();
            if (keep) this.useT = 30; else this.pickActivity(false);
          }
        } else if (this.follow(this.goal, this.gx, this.gy)) this.useT = 30;
        else if (r && (r.gone || !r.lit)) { this.needCd = 0; this.pickActivity(false); }   // fire went out
        return;
      }
      // water / berries
      if (!r || r.gone || !(r.stock > 0)) { this.needCd = 0; this.pickActivity(false); return; }
      if (this.useT > 0) {
        this.useT--;
        this.lookTo = Math.atan2(this.gy - (b.y + 5), this.gx - (b.x + 5));
        if (this.useT === 0) {
          const got = n.take(kind);
          if (got) r.stock--;
          const full = kind === 'water' ? n.thirst > B.takeBelow && n.water >= B.stockUp : n.hunger > B.takeBelow && n.berries >= B.stockUp;
          if (got && !full && r.stock > 0) this.useT = B.takeTicks;
          else this.pickActivity(false);
        }
      } else if (this.follow(this.goal, this.gx, this.gy)) this.useT = B.takeTicks;
    }

    engage() {
      const b = this.bot, tg = this.target, u = b.upgrades;
      if (!tg) return;
      const dx = tg.x - b.x, dy = tg.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const ux = dx / d, uy = dy / d;

      if (!this.los) return;                    // lost the line: decide() sends it after the target or lets it go

      if (this.style === 'camper') return;      // stands its ground and shoots
      if (this.style === 'rammer') {
        if (this.windup > 0) { this.windup--; return; }               // warning before the charge
        if (this.backoff > 0) { this.backoff--; this.goDir(-ux, -uy); return; }
        this.ramTarget = tg; this.boost = 1.8; this.goDir(ux, uy);
        // hit and bounce off, so one charge hurts but doesn't kill
        if (d < 20 && ++this.touch >= 2) { this.touch = 0; this.backoff = 50; }
        return;
      }
      if (this.style === 'runner') {
        if (this.t - this.stateAt > 200) { this.startFlee(tg.x, tg.y); return; }   // a few shots, then gone
        this.boost = 1.7;
        const mx = -uy * this.strafe + ux * (d > this.range ? 0.5 : -0.3), my = ux * this.strafe + uy * (d > this.range ? 0.5 : -0.3);
        const l = Math.sqrt(mx * mx + my * my) || 1;
        if (!this.free(b.x + mx / l * u[0] * 6, b.y + my / l * u[0] * 6)) this.strafe = -this.strafe;
        this.goDir(mx / l, my / l);
        return;
      }

      // Finish off something nearly dead by ramming it (body damage is the big hitter here),
      // but only if we'd walk away healthy: ~7 ticks of contact is all it should take.
      const dmgOut = Math.max(0, u[9] - tg.upgrades[7]);
      const dmgIn = Math.max(0, tg.upgrades[9] - u[7]);
      const ram = dmgOut > 0 && d < 250 && tg.hp / dmgOut <= 7 && b.hp - 7 * dmgIn > 40;
      if (ram) { this.ramTarget = tg; this.goDir(ux, uy); return; }

      if (--this.strafeT <= 0) {
        this.strafe = Math.random() < 0.5 ? 1 : -1;
        this.strafeT = (12 + Math.random() * 40) * S.BOT_STRAFE_HOLD;
      }
      const R = this.range;
      let mx, my;
      if (d > R * 1.3) { mx = ux; my = uy; }                  // too far: close in
      else if (d < R * 0.65 || d < 100) { mx = -ux * 0.8 - uy * this.strafe * 0.4; my = -uy * 0.8 + ux * this.strafe * 0.4; }   // too close: back off
      else { mx = -uy * this.strafe + ux * 0.15; my = ux * this.strafe + uy * 0.15; }                                   // strafe
      // bounce the strafe off walls
      const look = u[0] * 6;
      const l = Math.sqrt(mx * mx + my * my) || 1;
      if (!this.free(b.x + mx / l * look, b.y + my / l * look)) {
        this.strafe = -this.strafe;
        this.strafeT = (12 + Math.random() * 30) * S.BOT_STRAFE_HOLD;
        mx = -uy * this.strafe; my = ux * this.strafe;
      }
      this.goDir(mx / l, my / l);
    }

    // Touching an enemy hurts (5 per tick), so nobody walks into one on purpose: push away from
    // any enemy that gets close, whatever else the bot is doing.
    avoid() {
      const near = this.near;
      if (!near.length) return;
      const b = this.bot, sp = b.upgrades[0];
      let rx = 0, ry = 0;
      for (let i = 0; i < near.length; i++) {
        const e = near[i];
        if (e.gone || e === this.ramTarget) continue;
        const dx = b.x - e.x, dy = b.y - e.y, d2 = dx * dx + dy * dy;
        if (d2 > AVOID_R * AVOID_R || d2 < 1) continue;
        const d = Math.sqrt(d2), k = (AVOID_R - d) / AVOID_R;
        rx += dx / d * k; ry += dy / d * k;
      }
      const mag = Math.sqrt(rx * rx + ry * ry);
      if (mag < 0.001) return;
      const k = Math.min(1, mag * 1.6);
      this.dx = this.dx * (1 - k) + rx / mag * sp * k;
      this.dy = this.dy * (1 - k) + ry / mag * sp * k;
    }

    // Spot enemy bullets heading our way and sidestep them.
    dodge() {
      const b = this.bot, u = b.upgrades;
      if (this.dodgeT > 0) {
        this.dodgeT--;
        this.dx = this.dodgeX * u[0];
        this.dy = this.dodgeY * u[0];
        return;
      }
      if (this.dodgeCd > 0) { this.dodgeCd--; return; }
      const near = this.near;
      if (!near.length) return;
      const px = b.x, py = b.y;
      for (let i = 0; i < near.length; i++) {
        const bl = near[i].bullets;
        for (let j = 0; j < bl.length; j++) {
          const bu = bl[j];
          if (!bu.fire) continue;
          const sp2 = bu.vx * bu.vx + bu.vy * bu.vy;
          if (sp2 < 1) continue;
          const rx = px - bu.x, ry = py - bu.y;
          const tca = (rx * bu.vx + ry * bu.vy) / sp2;         // ticks until it passes us
          if (tca < 1 || tca > 22) continue;
          const cx = rx - bu.vx * tca, cy = ry - bu.vy * tca;   // offset from the bullet line at closest approach
          const thr = (near[i].range || 10) + 20;                 // their bullet hit radius + a margin
          if (cx * cx + cy * cy > thr * thr) continue;
          this.dodgeCd = 25;                                    // one decision per incoming shot
          if (Math.random() < this.dodgeP * S.BOT_DODGE) {
            const sp = Math.sqrt(sp2);
            let nx = -bu.vy / sp, ny = bu.vx / sp;
            if (nx * cx + ny * cy < 0) { nx = -nx; ny = -ny; }   // step to the side we are already on
            if (!this.free(px + nx * u[0] * 8, py + ny * u[0] * 8)) { nx = -nx; ny = -ny; }
            this.dodgeX = nx; this.dodgeY = ny;
            this.dodgeT = 6 + Math.floor(Math.random() * 5);
            this.dx = nx * u[0]; this.dy = ny * u[0];
          }
          return;
        }
      }
    }

    // Look for teammates crowding us (every few ticks) and remember which way is away from them.
    sepScan() {
      const b = this.bot;
      const out = b.team.grid.query(b.x - SEP_R, b.y - SEP_R, b.x + SEP_R, b.y + SEP_R, sepScratch);
      let rx = 0, ry = 0;
      const n = Math.min(out.length, 16);
      for (let i = 0; i < n; i++) {
        const f = out[i];
        if (f === b || f.gone || !(f.brain || f instanceof S.Player)) continue;   // the player is a teammate too
        const dx = b.x - f.x, dy = b.y - f.y, d2 = dx * dx + dy * dy;
        if (d2 >= SEP_R * SEP_R) continue;
        if (d2 < 1) {                                   // exactly on top of each other (spawn): each picks its own way out
          const a = b.num * 2.399963;
          rx += Math.cos(a); ry += Math.sin(a);
        } else {
          const d = Math.sqrt(d2), k = (SEP_R - d) / SEP_R;
          rx += dx / d * k; ry += dy / d * k;
        }
      }
      this.sepX = rx; this.sepY = ry;
    }

    // Drift away from crowding teammates while not fighting.
    separate() {
      if (this.state === ENGAGE) return;
      const m = Math.sqrt(this.sepX * this.sepX + this.sepY * this.sepY);
      if (m < 0.001) return;
      const sp = this.bot.upgrades[0], k = Math.min(1, m * 1.2) * 0.7;
      this.dx = this.dx * (1 - k) + this.sepX / m * sp * k;
      this.dy = this.dy * (1 - k) + this.sepY / m * sp * k;
    }

    // Wedged in a corner or against something? Back out sideways and pick a new plan.
    unstick() {
      const b = this.bot, t = this.t;
      if (this.nudgeT > 0) {
        this.nudgeT--;
        this.dx = this.nudgeX; this.dy = this.nudgeY;
        return;
      }
      if (t - this.stuckAt < 30) return;
      const mx = b.x - this.stuckX, my = b.y - this.stuckY;
      const moved = Math.sqrt(mx * mx + my * my);
      this.stuckAt = t; this.stuckX = b.x; this.stuckY = b.y;
      const wantsMove = this.dx * this.dx + this.dy * this.dy > 1;
      if (wantsMove && moved < 60 * S.BOT_SPEED) {
        this.stuckN++;
        const a = Math.random() * Math.PI * 2;
        this.nudgeX = Math.cos(a) * b.upgrades[0];
        this.nudgeY = Math.sin(a) * b.upgrades[0];
        this.nudgeT = 12;
        if (this.stuckN >= 2 && this.state !== ENGAGE) this.pickActivity(false);
      } else if (moved > 200 * S.BOT_SPEED) {
        this.stuckN = 0;
      }
    }

    applyMove() {
      // S.BOT_SPEED slows every bot walk (roam, chase, flee, strafe, dodge) the same way.
      const b = this.bot, u = b.upgrades, k = S.BOT_SPEED * this.boost, sp = u[0] * k;
      this.vx += (this.dx * k - this.vx) * 0.45;
      this.vy += (this.dy * k - this.vy) * 0.45;
      const v = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
      if (v > sp) { this.vx *= sp / v; this.vy *= sp / v; }
      if (v < 0.05) return;
      let x = b.x, y = b.y;
      // already overlapping a wall margin (e.g. after a teleport)? then only the point test applies
      const inside = this.free(x, y);
      const nx = x + this.vx;
      if (inside ? this.free(nx, y) : !this.map.solidAt(nx, y, this.pass)) x = nx; else this.vx = 0;
      const ny = y + this.vy;
      if (inside ? this.free(x, ny) : !this.map.solidAt(x, ny, this.pass)) y = ny; else this.vy = 0;
      if (x !== b.x || y !== b.y) b.setPos(x, y);
    }

    // ----- shooting and looking (called from Bot.fight) -----
    fight(w) {
      const b = this.bot;
      if (!this.ready) return;
      if (this.fireCd > 0) this.fireCd--;
      const tg = this.target;
      let want;
      if (tg && !tg.gone && this.state !== GATHER && this.state !== NEED) {
        // where to aim: lead the target by how far it will travel while the bullet flies
        const s = b.upgrades[4];
        const bx = b.x + 3, by = b.y + 3;
        const vx = this.tvx * this.lead, vy = this.tvy * this.lead;
        let ax = tg.x, ay = tg.y, tt = Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)) / s;
        for (let k = 0; k < 3; k++) {
          ax = tg.x + vx * tt; ay = tg.y + vy * tt;
          tt = Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)) / s;
        }
        want = Math.atan2(ay - by, ax - bx);
        const dist = Math.sqrt((tg.x - bx) * (tg.x - bx) + (tg.y - by) * (tg.y - by));
        this.face = S.sprites.turn(this.face, want, this.turn);
        let diff = want - this.face;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (this.los && this.style !== 'rammer' && this.fireCd <= 0 && dist <= MAX_SHOT && Math.abs(diff) < 0.12 &&
            this.t - this.acq >= this.react && b.reload >= 20 - b.upgrades[8] &&
            this.clear(bx, by, tg.x, tg.y)) {
          const bullet = b.firstFreeBullet();
          if (bullet) {
            // aim from where the bullet really starts, plus a bit of human error
            const ang = Math.atan2(ay - bullet.y, ax - bullet.x) + (Math.random() + Math.random() - 1) * this.sigma;
            if (bullet.launch({ x: bullet.x + Math.cos(ang) * 1000, y: bullet.y + Math.sin(ang) * 1000 })) {
              this.fireCd = this.gapMin + Math.floor(Math.random() * this.gapVar);
            }
          }
        }
      } else {
        // nothing to shoot: look where we are going, glance around when standing still
        const sp2 = this.vx * this.vx + this.vy * this.vy;
        if (sp2 > 4) this.lookTo = Math.atan2(this.vy, this.vx);
        else if (this.state !== GATHER && this.state !== NEED && this.t >= this.lookAt) {
          this.lookTo = this.face + (Math.random() - 0.5) * 2.6;
          this.lookAt = this.t + 40 + Math.random() * 80;
        }
        this.face = S.sprites.turn(this.face, this.lookTo, 0.12);
      }
      b.bodyDamage();
    }
  }

  S.BotBrain = BotBrain;
  S.BOT_STATE_NAMES = STATE_NAMES;

  // A fighter died. Call BEFORE victim.die(): the victim remembers its killer, and a killer that
  // was holding a grudge against the victim gets its revenge (the death log shows it).
  S.noteDeath = function (victim, killer) {
    if (victim.brain) victim.brain.noteKiller(killer);
    if (killer && killer.brain) killer.brain.settled(victim);
  };
})(Skizzle);
