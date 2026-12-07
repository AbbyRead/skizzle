'use strict';

// World state: the map, spatial grids, teams, inventory and the entity list.
(function (S) {
  const BS = S.BS;
  const NONE = S.ITEMS.none;

  // ---------- Map ----------
  class GameMap {
    constructor(rows) {
      this.w = rows.length;       // cells along x
      this.h = rows[0].length;    // cells along y
      this.cells = new Uint8Array(this.w * this.h);
      this.walls = new Map();     // cell key -> placed walls touching that cell
      this.wallCount = 0;
      for (let x = 0; x < this.w; x++)
        for (let y = 0; y < this.h; y++)
          this.cells[x * this.h + y] = rows[x].charCodeAt(y) - 48;
    }
    // Block at pixel position. Anything out of bounds (or NaN) is wall.
    blockAt(px, py) {
      const cx = Math.floor(px / BS), cy = Math.floor(py / BS);
      if (!(cx >= 0 && cx < this.w && cy >= 0 && cy < this.h)) return S.BLOCKS[0];
      return S.BLOCKS[this.cells[cx * this.h + cy]];
    }
    // Player-built walls (entities.js `Wall`) are registered here, bucketed per 500 px cell, so that
    // solidAt (used by bots, bullets, the player and animals) and the line-of-sight test see them.
    // Every wall is listed in each cell its rectangle touches.
    // `pass` = true for the player's team: a Gate (wall.gate) is not an obstacle to it (nor to its bullets).
    solidAt(px, py, pass) { return this.blockAt(px, py).solid || (this.wallCount > 0 && this.wallAt(px, py, pass) !== null); }
    _wallCells(wl, fn) {
      const cx0 = Math.floor((wl.x - wl.hw) / BS), cx1 = Math.floor((wl.x + wl.hw) / BS);
      const cy0 = Math.floor((wl.y - wl.hh) / BS), cy1 = Math.floor((wl.y + wl.hh) / BS);
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) fn(cx * 4096 + cy);
    }
    addWall(wl) {
      this._wallCells(wl, k => { const a = this.walls.get(k); if (a) a.push(wl); else this.walls.set(k, [wl]); });
      this.wallCount++;
    }
    removeWall(wl) {
      this._wallCells(wl, k => {
        const a = this.walls.get(k);
        if (!a) return;
        const i = a.indexOf(wl);
        if (i >= 0) a.splice(i, 1);
        if (!a.length) this.walls.delete(k);
      });
      this.wallCount--;
    }
    wallAt(px, py, pass) {
      if (!this.wallCount) return null;
      const a = this.walls.get(Math.floor(px / BS) * 4096 + Math.floor(py / BS));
      if (a) for (let i = 0; i < a.length; i++) { const w = a[i]; if (pass && w.gate) continue; if (Math.abs(px - w.x) <= w.hw && Math.abs(py - w.y) <= w.hh) return w; }
      return null;
    }
    // Any wall overlapping the box [x0,x1] x [y0,y1]?
    wallBox(x0, y0, x1, y1, pass) {
      if (!this.wallCount) return null;
      const cx0 = Math.floor(x0 / BS), cx1 = Math.floor(x1 / BS), cy0 = Math.floor(y0 / BS), cy1 = Math.floor(y1 / BS);
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
        const a = this.walls.get(cx * 4096 + cy);
        if (a) for (let i = 0; i < a.length; i++) {
          const w = a[i];
          if (pass && w.gate) continue;
          if (x1 >= w.x - w.hw && x0 <= w.x + w.hw && y1 >= w.y - w.hh && y0 <= w.y + w.hh) return w;
        }
      }
      return null;
    }
    // Does the segment A-B cross any wall? (exact test, so thin walls cannot be skipped)
    wallSeg(ax, ay, bx, by, pass) {
      if (!this.wallCount) return false;
      const dx = bx - ax, dy = by - ay, n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 100));
      let last = -1;
      for (let i = 0; i <= n; i++) {
        const k = Math.floor((ax + dx * i / n) / BS) * 4096 + Math.floor((ay + dy * i / n) / BS);
        if (k === last) continue;
        last = k;
        const a = this.walls.get(k);
        if (!a) continue;
        for (let j = 0; j < a.length; j++) {
          const w = a[j];
          if (pass && w.gate) continue;
          let t0 = 0, t1 = 1;                     // slab test of the segment against the rectangle
          for (let ax2 = 0; ax2 < 2; ax2++) {
            const o = ax2 ? ay : ax, d = ax2 ? dy : dx, lo = (ax2 ? w.y - w.hh : w.x - w.hw), hi = (ax2 ? w.y + w.hh : w.x + w.hw);
            if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 2; break; } }
            else {
              let u0 = (lo - o) / d, u1 = (hi - o) / d;
              if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
              if (u0 > t0) t0 = u0;
              if (u1 < t1) t1 = u1;
              if (t0 > t1) break;
            }
          }
          if (t0 <= t1) return true;
        }
      }
      return false;
    }
  }

  // ---------- Spatial grid ----------
  // Buckets entities by position so "who is near X" doesn't scan every bot.
  // Callers filter the candidates exactly; the grid only narrows them down.
  class Grid {
    constructor(cell, width, height) {
      this.cell = cell;
      this.cols = Math.ceil(width / cell);
      this.rows = Math.ceil(height / cell);
      this.buckets = new Array(this.cols * this.rows);
    }
    _cx(x) { return Math.min(Math.max(Math.floor(x / this.cell), 0), this.cols - 1); }
    _cy(y) { return Math.min(Math.max(Math.floor(y / this.cell), 0), this.rows - 1); }
    move(e) {                       // insert, or re-bucket after a position change
      const c = this._cy(e.y) * this.cols + this._cx(e.x);
      if (e._cell === c) return;
      this.remove(e);
      const arr = this.buckets[c] || (this.buckets[c] = []);
      e._slot = arr.length;
      arr.push(e);
      e._cell = c;
    }
    remove(e) {
      if (e._cell === undefined || e._cell < 0) return;
      const arr = this.buckets[e._cell];
      const last = arr.pop();
      if (last !== e) { arr[e._slot] = last; last._slot = e._slot; }
      e._cell = -1;
    }
    query(x0, y0, x1, y1, out) {
      out.length = 0;
      const cx0 = this._cx(x0), cx1 = this._cx(x1), cy0 = this._cy(y0), cy1 = this._cy(y1);
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const arr = this.buckets[cy * this.cols + cx];
          if (arr) for (let i = 0; i < arr.length; i++) out.push(arr[i]);
        }
      return out;
    }
  }

  // ---------- Teams ----------
  const hitScratch = [];

  class Team {
    constructor(name, mapW, mapH) {
      this.name = name;
      this.members = [];          // creation order; each member's `idx` is its position here
      this.mapW = mapW;
      this.mapH = mapH;
      this.grid = new Grid(250, mapW * BS, mapH * BS);
      this.enemy = null;
      this.homeBlock = name === 'blue' ? 4 : 3;     // map block id of this team's base (blue 4, red 3)
      this.nextNum = 0;           // numbers bots for the death log ("red bot 34")
    }
    add(f) {
      f.idx = this.members.length;
      this.members.push(f);
      this.grid.move(f);
    }
    // Put `f` on a random base corner of its team.
    spawn(f) {
      const a = Math.floor(Math.random() + 0.5) === 1;
      const left = 3 * BS + 10, right = (this.mapW - 4) * BS + 10;      // centres of the 5x5 corner bases
      const top = 3 * BS + 10, bottom = (this.mapH - 4) * BS + 10;
      if (this.name === 'blue') f.setPos(a ? left : right, a ? bottom : top);
      else                      f.setPos(a ? left : right, a ? top : bottom);
    }
    // Lowest-index member within `r` px of (x, y), or null.
    firstWithin(x, y, r) {
      this.grid.query(x - r, y - r, x + r, y + r, hitScratch);
      let best = null;
      for (let i = 0; i < hitScratch.length; i++) {
        const m = hitScratch[i];
        const dx = m.x - x, dy = m.y - y;
        if (Math.sqrt(dx * dx + dy * dy) <= r && (best === null || m.idx < best.idx)) best = m;
      }
      return best;
    }
    compact() {
      this.members = this.members.filter(m => !m.gone);
      this.members.forEach((m, i) => { m.idx = i; });
    }
  }

  // ---------- Inventory ----------
  class Inventory {
    constructor(size = S.INV_SIZE) {
      this.slots = [];
      this.grow(size);
      this.hotbar = 0;            // selected hotbar slot, 0..9
    }
    grow(n) { for (let i = 0; i < n; i++) this.slots.push({ item: NONE, count: 0 }); }   // backpack: more slots
    count(item) {
      let n = 0;
      for (const s of this.slots) if (s.item === item) n += s.count;
      return n;
    }
    has(item, n) { return this.count(item) >= n; }
    // Adds to an existing stack anywhere first, else the first empty slot. False if full.
    add(item, n) { return this.addAt(item, n) >= 0; }
    // Same as add, but returns the index of the slot used (-1 if full). Slots 0..HOTBAR_SIZE-1 are the hotbar.
    addAt(item, n) {
      for (let i = 0; i < this.slots.length; i++) { const s = this.slots[i]; if (s.item === item && s.count > 0) { s.count += n; return i; } }
      for (let i = 0; i < this.slots.length; i++) { const s = this.slots[i]; if (s.item === NONE) { s.item = item; s.count = n; return i; } }
      return -1;
    }
    // Takes from as many stacks as needed. All or nothing.
    remove(item, n) {
      if (!this.has(item, n)) return false;
      for (const s of this.slots) {
        if (s.item !== item) continue;
        const take = Math.min(s.count, n);
        s.count -= take;
        n -= take;
        if (n === 0) break;
      }
      this.normalize();
      return true;
    }
    swap(i, j) {
      const t = this.slots[i];
      this.slots[i] = this.slots[j];
      this.slots[j] = t;
    }
    normalize() {
      for (const s of this.slots) if (s.count <= 0) { s.item = NONE; s.count = 0; }
    }
    snapshot() { return this.slots.map(s => ({ item: s.item, count: s.count })); }
    restore(snap) { this.slots = snap.map(s => ({ item: s.item, count: s.count })); }
    selected() { return this.slots[this.hotbar]; }

    // Craft a recipe. All ingredients or nothing; refunds if the product doesn't fit.
    craft(recipe) {
      for (const [item, n] of recipe.ing) if (!this.has(item, n)) return false;
      const snap = this.snapshot();
      for (const [item, n] of recipe.ing) this.remove(item, n);
      if (!this.add(recipe.product[0], recipe.product[1])) { this.restore(snap); return false; }
      return true;
    }
  }

  // ---------- World ----------
  const critScratch = [];
  class World {
    constructor() {
      this.map = new GameMap(S.MAP_ROWS);
      this.time = Math.floor(Math.random() * 10000 + 0.5);
      this.entities = [];         // creation order = draw order = update order
      this.blue = new Team('blue', this.map.w, this.map.h);
      this.red = new Team('red', this.map.w, this.map.h);
      this.blue.enemy = this.red;
      this.red.enemy = this.blue;
      this.dirty = false;         // something was removed; compact at end of tick
      this.critters = [];         // wandering animals (not on a team); hit only by player / turret bullets
      this.critterGrid = new Grid(250, this.map.w * BS, this.map.h * BS);
      this.player = null;
      this.chestOpen = null;      // set by Chest.use, picked up by GameScreen.use
      this.bedUsed = false;       // set by Bed.use, picked up by GameScreen.use
      this.beacon = null;         // the one active Respawn Beacon (or null); see Player.die
      this.fireNear = 0;          // set by Campfire.use, read by raw food: 0 none, 1 lit fire in reach, 2 fire just relit
      this.upgradedText = '';
      this.build();
    }

    isDay() { return this.time < S.DAY_END; }
    add(e) { this.entities.push(e); return e; }

    randomSpawn(e) {
      do {      // not inside a wall
        e.x = Math.floor(Math.random() * BS * (this.map.w - 2) + 0.5) + BS;
        e.y = Math.floor(Math.random() * BS * (this.map.h - 2) + 0.5) + BS;
      } while (this.map.solidAt(e.x, e.y));
    }

    build() {
      const n = S.COUNTS;
      const player = new S.Player(this);
      this.player = player;
      this.add(player);
      this.blue.add(player);
      player.fillBullets(this);
      for (let i = 0; i < n.blueBots; i++) this.addBot(this.blue);
      for (let i = 0; i < n.redBots; i++) this.addBot(this.red);
      for (let i = 0; i < n.trees; i++) this.add(new S.Tree(this));
      for (let i = 0; i < n.rocks; i++) this.add(new S.Rock(this));
      for (let i = 0; i < n.lakes; i++) this.add(new S.Lake(this));
      for (let i = 0; i < n.bushes; i++) this.add(new S.Bush(this));
      for (const kind in S.CRITTERS)          // last, so nothing above changes
        for (let i = 0; i < S.CRITTERS[kind]; i++) { const c = new S.Critter(this, kind); this.critters.push(c); this.add(c); }
    }

    // Nearest living animal within r px of (x, y), or null.
    critterAt(x, y, r) {
      this.critterGrid.query(x - r, y - r, x + r, y + r, critScratch);
      let best = null, bd = r;
      for (let i = 0; i < critScratch.length; i++) {
        const c = critScratch[i], d = Math.sqrt((c.x - x) * (c.x - x) + (c.y - y) * (c.y - y));
        if (d <= bd) { bd = d; best = c; }
      }
      return best;
    }

    addBot(team) {
      const b = new S.Bot(team);
      b.num = ++team.nextNum;
      b.name = S.botName(team.name, b.num);       // draw / death log only
      const vip = S.vipFor(team.name, b.num);     // F3mboyPhoenix, ApolloX939, Spooky: name + look only
      if (vip) { b.name = vip.name; b.vip = vip.look; }
      team.spawn(b);
      this.add(b);
      team.add(b);
      b.fillBullets(this);
      return b;
    }

    // Item placement helpers (used by the item table)
    plantTree(x, y) { return this.add(new S.Sapling(x, y)); }
    placeCampfire(x, y) { this.add(new S.Campfire(x, y)); }
    placeTurret(x, y, tier) {
      const t = new S.Turret(this, x, y, tier);
      this.add(t);
      this.blue.add(t);
      t.fillBullets(this);
    }
    placeChest(x, y) { return this.add(new S.Chest(x, y)); }
    // Place a wall in front of the player, across the way they are looking (see S.wallPlan).
    // kind: undefined = stone wall, true / 'gate' = gate, 'wood' = wood wall, 'gold' = gold wall.
    placeWall(kind) {
      const pl = S.wallPlan(this);
      if (!pl.ok) return false;
      this.addWall(kind === true || kind === 'gate' ? new S.Gate(pl.x, pl.y, pl.vert, S.GATE.hp)
        : kind === 'wood' ? new S.WoodWall(pl.x, pl.y, pl.vert, S.WOOD_WALL.hp)
        : kind === 'gold' ? new S.GoldWall(pl.x, pl.y, pl.vert, S.GOLD_WALL.hp)
        : new S.Wall(pl.x, pl.y, pl.vert, S.WALL.hp));
      return true;
    }
    // Decoy: a turret-style target on the player's team that never shoots (Turret tier 3).
    placeDecoy(x, y) { this.placeTurret(x, y, 3); return true; }
    // Bed at the player's feet. Refused on rock, inside a wall or in the enemy base (your own base is fine).
    placeBed() {
      const p = this.player, cx = p.x + 16, cy = p.y + 16;
      const b = this.map.blockAt(cx, cy);
      if (b.solid || b.id === 3 || this.map.wallAt(cx, cy)) {
        S.deathLog.push([{ t: "Can't place that here", c: '#ffb36b' }]);
        return false;
      }
      this.add(new S.Bed(p.x, p.y));
      return true;
    }
    // Respawn beacon at the player's feet. One at a time; refused on rock, inside a wall or in either base.
    placeBeacon() {
      const p = this.player, cx = p.x + 16, cy = p.y + 16;
      const b = this.map.blockAt(cx, cy);
      if (this.beacon && !this.beacon.gone) {
        S.deathLog.push([{ t: 'You already have a beacon placed (F to pick it up)', c: '#ffb36b' }]);
        return false;
      }
      if (b.solid || b.id === 3 || b.id === 4 || this.map.wallAt(cx, cy)) {
        S.deathLog.push([{ t: "Can't place that here", c: '#ffb36b' }]);
        return false;
      }
      this.beacon = this.add(new S.Beacon(p.x, p.y));
      S.deathLog.push([{ t: 'Beacon set: you respawn here once', c: '#8fe3a0' }]);
      return true;
    }
    // Spike trap / landmine at the player's feet. Refused (item kept) on rock or inside a base.
    placeTrap(kind) {
      const p = this.player, cx = p.x + 16, cy = p.y + 16;
      const b = this.map.blockAt(cx, cy);
      if (b.solid || b.id === 3 || b.id === 4 || this.map.wallAt(cx, cy)) {
        S.deathLog.push([{ t: "Can't place that here", c: '#ffb36b' }]);
        return false;
      }
      this.add(kind === 'spike' ? new S.SpikeTrap(p.x, p.y) : new S.Landmine(p.x, p.y));
      return true;
    }
    addWall(wl) { this.map.addWall(wl); return this.add(wl); }
    placePad() {
      const target = S.Input.mouseWorld(this.player);
      if (this.map.solidAt(target.x, target.y)) return false;
      this.add(new S.TeleportPad(this.player.x, this.player.y, target));
      return true;
    }

    update() {
      const list = this.entities;
      for (let i = 0; i < list.length; i++) if (!list[i].gone) list[i].update(this);
      this.time++;
      if (this.time > S.DAY_LENGTH) this.time = 0;
      this.deathSweep();
      if (this.dirty) this.compact();
    }

    // Anything at 0 hp or below dies, whatever caused it. (Bullet kills are handled in
    // Bullet, where the shooter gets credit; this catches body damage, hunger, cold...)
    deathSweep() {
      for (const team of [this.blue, this.red]) {
        const m = team.members;
        for (let i = 0; i < m.length; i++)
          if (!m[i].gone && m[i].hp <= 0) {
            const f = m[i];
            if (f.lastHit && typeof f.lastHit === 'object' && S.deathLog.now - f.lastHitAt < 150) S.noteDeath(f, f.lastHit);   // grudges
            S.deathLog.death(f); f.die(this);
          }
      }
    }

    compact() {
      this.entities = this.entities.filter(e => !e.gone);
      this.blue.compact();
      this.red.compact();
      this.dirty = false;
    }
  }

  S.GameMap = GameMap;
  S.Grid = Grid;
  S.Team = Team;
  S.Inventory = Inventory;
  S.World = World;
})(Skizzle);
