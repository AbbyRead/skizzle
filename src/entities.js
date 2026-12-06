'use strict';

// Everything that lives in the world. Each entity has update(world) and draw(g, view);
// resources and fires also have use(world), called when the player presses R nearby.
(function (S) {
  const BS = S.BS;
  const view = S.gfx.view;
  const byIdx = S.byIdx;

  function cellOf(v) { return Math.floor(v / BS); }

  // Stat colour used by the HUD and the hp bars.
  S.riskColor = function (v) {
    if (v > 100) return 'blue';
    if (v < 0) return 'black';
    if (v < 25) return 'red';
    if (v < 50) return 'orange';
    if (v < 75) return 'yellow';
    return 'green';
  };

  class Entity {
    constructor(x, y) { this.x = x; this.y = y; this.gone = false; }
    update(w) {}
    draw(g, v) {}
    use(w) {}
  }

  // ---------- Bullets ----------
  class Bullet extends Entity {
    constructor(shooter) {
      super(shooter.x, shooter.y);
      this.s = shooter;
      this.fire = false;
      this.bounces = 0;
      this.vx = 0;
      this.vy = 0;
    }

    // Launch toward `target` ({x, y}). Needs the shooter's reload to be ready.
    launch(target) {
      const s = this.s;
      if (s.reload < 20 - s.upgrades[8]) return false;
      const dx = target.x - this.x, dy = target.y - this.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (!(len > 0)) return false;
      const k = s.upgrades[4] / len;
      this.vx = dx * k;
      this.vy = dy * k;
      s.reload = 0;
      this.fire = true;
      this.bounces = 0;
      return true;
    }

    recall() {
      this.fire = false;
      this.x = this.s.x + 3;
      this.y = this.s.y + 3;
    }

    update(w) {
      const s = this.s;
      if (s.gone) { this.gone = true; w.dirty = true; return; }
      if (!this.fire) { this.x = s.x + 3; this.y = s.y + 3; return; }

      this.x += this.vx;
      this.y += this.vy;
      if (!(Number.isFinite(this.x) && Number.isFinite(this.y))) { this.recall(); return; }

      // Hit the first enemy within the shooter's range; one bullet hits one target.
      const t = s.team.enemy.firstWithin(this.x, this.y, s.range);
      if (t) {
        t.hp -= s.upgrades[3];
        this.fire = false;
        if (t.hp <= 0) {
          const vx = t.x, vy = t.y;            // where it died, before it respawns
          t.die(w);
          const up = s.awardKill(w);
          S.deathLog.kill(t, s, up, vx, vy);
        } else {
          t.lastHit = s; t.lastHitAt = S.deathLog.now;
          if (t.brain) t.brain.onHit(s);       // bots react to being shot
        }
        return;
      }

      if (w.map.solidAt(this.x, this.y)) {
        const mx = this.x % BS, my = this.y % BS;
        if (mx < BS / 4 || mx > BS - BS / 4) this.vx = -this.vx;
        if (my < BS / 4 || my > BS - BS / 4) this.vy = -this.vy;
        this.bounces++;
        if (this.bounces >= s.upgrades[5]) this.recall();
      }
    }

    draw(g, v) {
      if (!this.fire) return;
      g.sprite(S.sprites.bullet(this.s.team.name), this.x + v.ox + 1.5, this.y + v.oy + 1.5);
    }
  }

  // ---------- Fighters (player, bots, turrets) ----------
  const fightScratch = [];
  const bodyScratch = [];

  class Fighter extends Entity {
    constructor(team) {
      super(0, 0);
      this.team = team;
      this.hp = 100;
      this.upgrades = S.newUpgrades();
      this.bullets = [];
      this.reload = 0;
      this.range = 10;     // bullet hit radius for this shooter's bullets
      this.idx = -1;       // index in team.members once registered
      this._cell = -1;
      this._slot = 0;
    }

    setPos(x, y) {
      this.x = x;
      this.y = y;
      if (this.idx >= 0) this.team.grid.move(this);
    }

    fillBullets(w, n = 3) {
      for (let i = 0; i < n; i++) this.newBullet(w);
    }
    newBullet(w) {
      const b = new Bullet(this);
      this.bullets.push(b);
      w.add(b);
    }
    addBullet(w) {
      if (this.bullets.length < this.upgrades[6]) this.newBullet(w);
    }
    firstFreeBullet() {
      for (const b of this.bullets) if (!b.fire) return b;
      return null;
    }
    regen() {
      const u = this.upgrades;
      if (this.hp < u[1]) this.hp = Math.min(this.hp + u[2], u[1]);
    }

    // Anything of the other team within 20 px takes damage each tick (minus its armor).
    bodyDamage() {
      const enemy = this.team.enemy;
      enemy.grid.query(this.x - 20, this.y - 20, this.x + 20, this.y + 20, bodyScratch);
      for (let i = 0; i < bodyScratch.length; i++) {
        const t = bodyScratch[i];
        const dx = this.x - t.x, dy = this.y - t.y;
        if (Math.sqrt(dx * dx + dy * dy) < 20) {
          const dmg = Math.max(0, this.upgrades[9] - t.upgrades[7]);
          t.hp -= dmg;
          if (dmg > 0) { t.lastHit = this; t.lastHitAt = S.deathLog.now; }   // for the death log
        }
      }
    }

    // Enemies inside the screen-sized rectangle around this fighter, lowest index first.
    enemiesOnScreen() {
      const hw = view.w / 2, hh = view.h / 2;
      const x0 = this.x - hw, x1 = this.x + hw, y0 = this.y - hh, y1 = this.y + hh;
      const out = this.team.enemy.grid.query(x0, y0, x1, y1, fightScratch);
      let n = 0;
      for (let i = 0; i < out.length; i++) {
        const t = out[i];
        if (t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1) out[n++] = t;
      }
      out.length = n;
      if (n > 1) out.sort(byIdx);
      return out;
    }

    awardKill(w) {}
    die(w) {}
  }

  // ---------- Player ----------
  class Player extends Fighter {
    constructor(w) {
      super(w.blue);
      this.range = S.PLAYER_HIT_RADIUS;
      this.hunger = 10000;
      this.thirst = 10000;
      this.warmth = 5000;
      this.kills = 2;        // unspent upgrade points
      this.totalKills = 0;
      this.autofire = false;
      this.inv = new S.Inventory();
      this.team.spawn(this);
    }

    update(w) {
      this.reload++;
      this.regen();
      this.addBullet(w);
      this.thirst -= 0.1;
      if (!w.isDay()) this.warmth--;
      else this.warmth = Math.min(this.warmth + 1, 5000);
      this.inv.normalize();
      if (this.warmth < 0) { this.hp--; this.warmth = 0; }
      if (this.thirst < 0) { this.hp--; this.thirst = 0; }
      if (this.hunger < 0) { this.hp--; this.hunger = 0; }
      this.bodyDamage();
    }

    spendPoint(w, n) {
      if (this.kills <= 0) return;
      w.upgradedText = S.UPGRADES[n].name;
      this.upgrades[n]++;
      this.kills--;
    }

    awardKill() { this.kills++; this.totalKills++; }

    die() {
      this.hp = 100;
      this.hunger = 100;
      this.thirst = 100;
      this.warmth = 100;
      this.upgrades = S.newUpgrades();
      this.team.spawn(this);
    }

    draw(g, v) {
      const cx = this.x + v.ox + 5, cy = this.y + v.oy + 5;
      g.sprite(S.sprites.tank(this.team.name, true), cx, cy);
      const m = S.Input.mouse;      // barrel follows the mouse (draw only); mouse is in screen px, cx/cy are zoomed
      S.sprites.drawTankTop(g.ctx, cx, cy, Math.atan2(m.y / v.zoom - cy, m.x / v.zoom - cx));
    }
  }

  // ---------- Bots ----------
  // A bot only owns its tick order and stats; what it does lives in brain.js (S.BotBrain).
  class Bot extends Fighter {
    constructor(team) {
      super(team);
      this.brain = new S.BotBrain(this);
      this.needs = new S.BotNeeds(this);
    }

    update(w) {
      this.move(w);
      const nd = S.BOT_NEEDS ? this.needs : null;
      if (nd) nd.update(w);
      if (!(nd && nd.starving)) this.regen();     // no healing while starving or freezing
      this.fight(w);
      this.addBullet(w);
      this.reload++;
    }

    move(w) { this.brain.update(w); }

    // Aim and shoot (brain), then touch damage as before.
    fight(w) { this.brain.fight(w); }

    awardKill(w) {
      const n = this.brain.pickUpgrade(w);   // the bot's build decides, not a dice roll
      this.upgrades[n]++;
      return n;            // which upgrade it picked, for the death log
    }

    die() {
      this.upgrades = S.newUpgrades();
      this.hp = 100;
      this.team.spawn(this);
      this.needs.reset();
      this.brain.respawn();
    }

    draw(g, v) {
      if (!v.visible(this.x, this.y, 20)) return;
      const cx = this.x + v.ox + 5, cy = this.y + v.oy + 5;
      g.sprite(S.sprites.tank(this.team.name, false), cx, cy);
      // Barrel: the brain's facing (at its target, else the way it walks). The brain eases it,
      // so the barrel swings instead of snapping.
      S.sprites.drawTankTop(g.ctx, cx, cy, this.brain.ready ? this.brain.face : 0);
      const hp = Math.min(this.hp, 101);
      g.color('rgba(0,0,0,0.55)');
      g.rect(Math.round(cx - 11), Math.round(cy - 15), 22, 4);
      g.color(S.riskColor(hp));
      g.rect(Math.round(cx - 10), Math.round(cy - 14), Math.max(0, hp / 5), 2);
      if (S.dev.botInfo && S.BOT_NEEDS) this.drawInfo(g, cx, cy);
    }

    // Dev overlay: state, hunger / thirst / warmth and what it carries (draw only).
    drawInfo(g, cx, cy) {
      const n = this.needs, ctx = g.ctx;
      const st = S.BOT_STATE_NAMES[this.brain.state] || '?';
      ctx.font = '8px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const l1 = st + (this.brain.nkind && this.brain.state === 6 ? ':' + this.brain.nkind : '');
      const l2 = 'H' + Math.round(n.hunger) + ' T' + Math.round(n.thirst) + ' W' + Math.round(n.warmth) + ' b' + n.berries + ' w' + n.water;
      const bw = Math.ceil(Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width)) + 6;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(Math.round(cx - bw / 2), Math.round(cy - 37), bw, 19);
      ctx.fillStyle = '#fff';
      ctx.fillText(l1, cx, cy - 29);
      ctx.fillStyle = n.hunger < 45 || n.thirst < 45 ? '#ffb454' : '#bde8bd';
      ctx.fillText(l2, cx, cy - 20);
      ctx.textAlign = 'left'; ctx.font = '10px sans-serif';
    }
  }

  // ---------- Turret ----------
  class Turret extends Fighter {
    constructor(w, x, y) {
      super(w.blue);
      this.x = x;
      this.y = y;
      this.upgrades = [0, 1000, 0, 3, 20, 3, 3, 0, 0, 0];
      this.hp = this.upgrades[1];
      this.range = 50;
      this.bulletCount = w.player.upgrades[6];
    }

    fillBullets(w) { super.fillBullets(w, this.bulletCount); }

    update(w) {
      if (this.reload > 20 - this.upgrades[8]) {
        const free = this.firstFreeBullet();
        if (free) {
          const targets = this.enemiesOnScreen();
          if (targets.length) {
            free.launch(targets[0]);
            this.reload = 0;
            return;
          }
        }
      }
      this.reload++;
    }

    awardKill(w) { w.player.kills++; }

    die(w) {
      this.gone = true;
      this.team.grid.remove(this);
      for (const b of this.bullets) b.gone = true;
      w.dirty = true;
    }

    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      g.sprite(S.sprites.turretBase(), sx, sy);
      // aim the barrel along whichever of its bullets is in flight
      let aim = this.aim || -Math.PI / 2;
      for (const b of this.bullets) if (b.fire) { aim = Math.atan2(b.vy, b.vx); break; }
      this.aim = aim;          // draw-only memory so the barrel keeps its last heading
      S.sprites.drawTurretTop(g.ctx, sx, sy, aim);
    }
  }

  // ---------- Resources ----------
  class Resource extends Entity {
    constructor(w) {
      super(0, 0);
      this.usable = true;
      w.randomSpawn(this);
    }
  }

  class Tree extends Resource {
    use(w) { w.player.inv.add(S.ITEMS[S.rollLoot(S.TREE_LOOT)], 1); }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 20)) return;
      g.sprite(S.sprites.tree(this.x, this.y), this.x + v.ox, this.y + v.oy);
    }
  }

  class Rock extends Resource {
    constructor(w) { super(w); this.size = 11; }
    use(w) {
      this.size--;
      if (this.size === 0) {
        w.randomSpawn(this);
        this.size = 11;
      } else {
        w.player.inv.add(S.ITEMS[S.rollLoot(S.ROCK_LOOT)], 1);
      }
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 20)) return;
      g.sprite(S.sprites.rock(this.size, this.x, this.y), this.x + v.ox, this.y + v.oy);
    }
  }

  // Lakes and bushes have a stock that only BOTS draw down (the player's use() is unchanged and
  // unlimited). It refills slowly with a plain counter, so there is no randomness here.
  class Stocked extends Resource {
    constructor(w, max, every) {
      super(w);
      this.max = max; this.stock = max; this.every = every; this.regrow = 0;
    }
    update(w) {
      if (this.stock >= this.max) return;
      if (++this.regrow >= this.every) { this.regrow = 0; this.stock++; }
    }
    drawStocked(g, v, img) {
      if (!v.visible(this.x, this.y, 20)) return;
      const ctx = g.ctx, low = S.BOT_NEEDS && this.stock <= 0;
      if (low) ctx.globalAlpha = 0.4;      // used up: faded until it refills
      g.sprite(img, this.x + v.ox, this.y + v.oy);
      if (low) ctx.globalAlpha = 1;
    }
  }

  class Lake extends Stocked {
    constructor(w) { super(w, S.BN.lakeStock, S.BN.lakeRegrow); }
    use(w) { w.player.inv.add(S.ITEMS.water, 1); }
    draw(g, v) { this.drawStocked(g, v, S.sprites.lake()); }
  }

  class Bush extends Stocked {
    constructor(w) { super(w, S.BN.bushStock, S.BN.bushRegrow); }
    use(w) { w.player.inv.add(S.ITEMS.berry, 1); }
    draw(g, v) { this.drawStocked(g, v, S.sprites.bush()); }
  }

  // ---------- Placed objects ----------
  class Campfire extends Entity {
    constructor(x, y) {
      super(x, y);
      this.usable = true;
      this.lit = true;
      this.timer = 0;
    }
    use() { this.lit = true; }     // relight
    update(w) {
      if (this.timer >= 1000) { this.lit = false; this.timer = 0; }
      else this.timer++;
      const p = w.player;
      if (this.lit && p.warmth < 5000) {
        const d = S.dist(this, p);
        if (d < 10) { p.hp--; p.lastHit = 'campfire'; p.lastHitAt = S.deathLog.now; }
        else if (d < 100) p.warmth += 10;
      }
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      g.sprite(S.sprites.campfire(this.lit, S.sprites.frame(3, this.x * 0.013)), sx, sy);
    }
  }

  const padScratch = [];

  class TeleportPad extends Entity {
    constructor(x, y, target) {
      super(x, y);
      this.target = { x: target.x, y: target.y };
    }
    update(w) {
      for (const team of [w.blue, w.red]) {
        team.grid.query(this.x - 30, this.y - 30, this.x + 30, this.y + 30, padScratch);
        const hit = padScratch.filter(f => S.dist(this, f) <= 30);
        for (const f of hit) f.setPos(this.target.x, this.target.y);
      }
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      g.sprite(S.sprites.pad(S.sprites.frame(4, 0)), sx, sy);
    }
  }

  Object.assign(S, { Entity, Bullet, Fighter, Player, Bot, Turret, Tree, Rock, Lake, Bush, Campfire, TeleportPad });
})(Skizzle);
