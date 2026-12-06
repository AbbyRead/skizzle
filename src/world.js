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
    solidAt(px, py) { return this.blockAt(px, py).solid; }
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
    constructor() {
      this.slots = [];
      for (let i = 0; i < S.INV_SIZE; i++) this.slots.push({ item: NONE, count: 0 });
      this.hotbar = 0;            // selected hotbar slot, 0..9
    }
    count(item) {
      let n = 0;
      for (const s of this.slots) if (s.item === item) n += s.count;
      return n;
    }
    has(item, n) { return this.count(item) >= n; }
    // Adds to an existing stack anywhere first, else the first empty slot. False if full.
    add(item, n) {
      for (const s of this.slots) if (s.item === item && s.count > 0) { s.count += n; return true; }
      for (const s of this.slots) if (s.item === NONE) { s.item = item; s.count = n; return true; }
      return false;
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
      this.player = null;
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
    }

    addBot(team) {
      const b = new S.Bot(team);
      b.num = ++team.nextNum;
      team.spawn(b);
      this.add(b);
      team.add(b);
      b.fillBullets(this);
      return b;
    }

    // Item placement helpers (used by the item table)
    plantTree(x, y) { const t = new S.Tree(this); t.x = x; t.y = y; this.add(t); }
    placeCampfire(x, y) { this.add(new S.Campfire(x, y)); }
    placeTurret(x, y) {
      const t = new S.Turret(this, x, y);
      this.add(t);
      this.blue.add(t);
      t.fillBullets(this);
    }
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
          if (!m[i].gone && m[i].hp <= 0) { S.deathLog.death(m[i]); m[i].die(this); }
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
