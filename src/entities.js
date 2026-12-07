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

      // The enemy's base is a safe zone: a bullet that gets in is destroyed (returned to its shooter).
      if (w.map.blockAt(this.x, this.y).id === s.team.enemy.homeBlock) { this.recall(); return; }

      // A placed wall: the bullet bounces back out (it counts as a bounce) and wears the wall down.
      const own = s.team === w.blue;                 // the player's team shoots straight through its own gates
      const pw = w.map.wallAt(this.x, this.y, own);
      if (pw) {
        pw.hurt(w, s.upgrades[3]);
        const px = this.x - this.vx, py = this.y - this.vy;          // where it was before entering
        if (Math.abs(px - pw.x) > pw.hw) this.vx = -this.vx; else this.vy = -this.vy;   // came in through a side face -> flip x, else flip y
        this.x = px; this.y = py;
        this.bounces++;
        if (this.bounces >= s.upgrades[5]) this.recall();
        return;
      }

      // Hit the first enemy within the shooter's range; one bullet hits one target.
      const t = s.team.enemy.firstWithin(this.x, this.y, s.range);
      if (t) {
        t.hp -= s.upgrades[3];
        this.fire = false;
        if (t.hp <= 0) {
          const vx = t.x, vy = t.y;            // where it died, before it respawns
          S.noteDeath(t, s);                   // grudges: victim remembers, killer may settle one
          t.die(w);
          const up = s.awardKill(w);
          S.deathLog.kill(t, s, up, vx, vy);
        } else {
          t.lastHit = s; t.lastHitAt = S.deathLog.now;
          if (t.brain) t.brain.onHit(s);       // bots react to being shot
        }
        return;
      }

      // Wandering animals: only the player's and turrets' bullets hit them (bots ignore them).
      if (s instanceof Player || s instanceof Turret) {
        const c = w.critterAt(this.x, this.y, s.range);
        if (c) { this.fire = false; c.hurt(w, s.upgrades[3], s); return; }
      }

      if (w.map.solidAt(this.x, this.y, own)) {
        const mx = this.x % BS, my = this.y % BS;
        if (mx < BS / 4 || mx > BS - BS / 4) this.vx = -this.vx;
        if (my < BS / 4 || my > BS - BS / 4) this.vy = -this.vy;
        this.bounces++;
        if (this.bounces >= s.upgrades[5]) this.recall();
      }
    }

    draw(g, v) {
      if (!this.fire) return;
      g.sprite(this.s instanceof Player ? S.sprites.playerBullet() : S.sprites.bullet(this.s.team.name), this.x + v.ox + 1.5, this.y + v.oy + 1.5);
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
      if (this.hp < u[1]) this.hp = Math.min(this.hp + u[2] * S.REGEN_PER_SEC * S.TICK_MS / 1000, u[1]);
    }

    // Standing in the ENEMY base costs BASE_BURN of max health per second, ignoring armor, and stops
    // regeneration. Returns true while burning (callers skip regen then). Turrets never call this.
    baseBurn(w) {
      if (w.map.blockAt(this.x, this.y).id !== this.team.enemy.homeBlock) return false;
      this.hp -= this.upgrades[1] * S.BASE_BURN * S.TICK_MS / 1000;
      this.lastBurn = S.deathLog.now;
      return true;
    }
    burning() { return this.lastBurn !== undefined && S.deathLog.now - this.lastBurn < 3; }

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

    // Enemies inside the screen-sized rectangle around this fighter, lowest index first. `k` widens
    // the rectangle (a gold turret sees further); 1 = the plain screen.
    enemiesOnScreen(k = 1) {
      const hw = view.w / 2 * k, hh = view.h / 2 * k;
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
      this.hunger = S.STAT_MAX;
      this.thirst = S.STAT_MAX;
      this.warmth = 5000;
      this.kills = 2;        // unspent upgrade points
      this.totalKills = 0;
      this.autofire = false;
      this.inv = new S.Inventory();
      this.gear = { boots: false, pack: false };   // worn for good (saved); not reset on death
      this.team.spawn(this);
    }

    // Boots / backpack: used from the hotbar with E. Returns true when the item is used up.
    equip(kind) {
      const G = this.gear, note = (t, c) => S.deathLog.push([{ t, c }]);
      if (kind === 'boots') {
        if (G.boots) { note('You already wear boots', '#ffb36b'); return false; }
        G.boots = true; note('Boots on: a little faster', '#8fe3a0'); return true;
      }
      if (G.pack) { note('You already wear a backpack', '#ffb36b'); return false; }
      G.pack = true; this.inv.grow(S.GEAR.backpackSlots);
      note('Backpack on: +' + S.GEAR.backpackSlots + ' slots', '#8fe3a0'); return true;
    }

    update(w) {
      this.reload++;
      if (!this.baseBurn(w)) this.regen();
      this.addBullet(w);
      this.thirst -= S.THIRST_PER_TICK;
      if (!w.isDay()) this.warmth -= 1 - (S.toolTier(w, 'torch') ? S.TORCH.warmth : 0);     // a held torch slows the night cold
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

    die(w) {
      this.hp = 100;
      this.hunger = S.STAT_MAX;     // full bars, same as a fresh start
      this.thirst = S.STAT_MAX;
      this.warmth = 5000;
      this.upgrades = S.newUpgrades();
      w = w || S.world;
      const b = w && w.beacon;
      if (b && !b.gone) {           // respawn at the beacon instead of base, and it breaks
        this.setPos(b.x, b.y);
        b.gone = true; w.dirty = true; w.beacon = null;
        S.deathLog.push([{ t: 'Your respawn beacon broke', c: '#ffb36b' }]);
      } else this.team.spawn(this);
    }

    draw(g, v) {
      const cx = this.x + v.ox + 5, cy = this.y + v.oy + 5;
      g.sprite(S.sprites.tank(this.team.name, true), cx, cy);
      const m = S.Input.mouse;      // barrel follows the mouse (draw only); mouse is in screen px, cx/cy are zoomed
      S.sprites.drawTankTop(g.ctx, cx, cy, Math.atan2(m.y / v.zoom - cy, m.x / v.zoom - cx));
      S.drawBurn(g.ctx, cx, cy, this);
    }
  }

  // Held torch at night (draw only): a soft warm glow around the player and a small flame by the tank. The
  // flicker uses the clock, never Math.random(). Called from GameScreen.draw inside the zoomed world window.
  S.drawTorchLight = function (g, w, v) {
    const p = w.player;
    if (w.isDay() || !S.toolTier(w, 'torch')) return;
    const ctx = g.ctx, cx = p.x + v.ox + 5, cy = p.y + v.oy + 5, tm = performance.now();
    const fl = 1 + 0.05 * Math.sin(tm / 90) + 0.03 * Math.sin(tm / 37), r = S.TORCH.light * fl;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    gr.addColorStop(0, 'rgba(255,190,90,0.34)'); gr.addColorStop(0.6, 'rgba(255,150,50,0.14)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const fx = cx + 10, fy = cy - 9, f = 1 + 0.18 * Math.sin(tm / 70);                      // the flame itself
    ctx.fillStyle = '#5a3a1a'; ctx.fillRect(fx - 1, fy, 2, 6);
    ctx.fillStyle = '#ff8a1c'; ctx.beginPath(); ctx.ellipse(fx, fy - 1, 2.6, 3.6 * f, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.ellipse(fx, fy, 1.3, 2 * f, 0, 0, Math.PI * 2); ctx.fill();
  };

  // Pulsing red ring while a tank is burning in the enemy base (draw only).
  S.drawBurn = function (ctx, cx, cy, f) {
    if (!f.burning()) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,60,40,' + (0.55 + 0.35 * Math.sin(performance.now() / 60)) + ')'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  };

  // Health bar markers (draw only): silver frame + shield = Armor, green + = Regeneration,
  // each with its number of points. (cx, cy) is the tank's centre.
  S.drawBarBadges = function (ctx, cx, cy, armor, regen) {
    if (!(armor > 0 || regen > 0)) return;
    const x = Math.round(cx), y = Math.round(cy) - 13;
    ctx.save();
    ctx.font = 'bold 8px monospace'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round';
    const num = (n, nx, align) => { ctx.textAlign = align; ctx.strokeText(n, nx, y + 0.5); ctx.fillText(n, nx, y + 0.5); };
    if (armor > 0) {
      ctx.lineWidth = 1; ctx.strokeStyle = '#e8eef8'; ctx.strokeRect(x - 11.5, y - 2.5, 23, 5);
      ctx.fillStyle = '#e8eef8'; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.moveTo(x - 19, y - 4); ctx.lineTo(x - 13, y - 4); ctx.lineTo(x - 13, y);
      ctx.lineTo(x - 16, y + 4); ctx.lineTo(x - 19, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2.5; num(armor, x - 21, 'right');
    }
    if (regen > 0) {
      ctx.fillStyle = '#000'; ctx.fillRect(x + 12, y - 2, 8, 4); ctx.fillRect(x + 14, y - 4, 4, 8);
      ctx.fillStyle = '#6dff8a'; ctx.fillRect(x + 13, y - 1, 6, 2); ctx.fillRect(x + 15, y - 3, 2, 6);
      num(regen, x + 21, 'left');
    }
    ctx.restore();
  };

  // Personality look (draw only): each type has its own hull and barrel (sprites.js `tank` /
  // `drawTankTop` take the archetype name): arrowhead hull + short orange cannon = rusher, slim hull + long
  // scoped barrel = sniper, wide treaded hull + thick barrel = tank, brass barrel = scavenger,
  // teal-trimmed cube = balanced. The player keeps the plain cube with the white rim.

  // Play style markings (draw only): yellow spikes = rammer, sandbag ring = camper,
  // white speed stripes = runner, white flag = coward.
  S.drawStyle = function (ctx, cx, cy, style) {
    ctx.save();
    if (style === 'rammer') {
      ctx.fillStyle = '#ffd400';
      for (let i = 0; i < 4; i++) {
        ctx.translate(cx, cy); ctx.rotate(Math.PI / 2); ctx.translate(-cx, -cy);
        ctx.beginPath(); ctx.moveTo(cx - 4, cy - 8); ctx.lineTo(cx, cy - 14); ctx.lineTo(cx + 4, cy - 8); ctx.fill();
      }
    } else if (style === 'camper') {
      ctx.strokeStyle = '#c8a870'; ctx.lineWidth = 3; ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.stroke();
    } else if (style === 'runner') {
      ctx.fillStyle = '#fff';
      for (let i = -1; i <= 1; i++) ctx.fillRect(cx - 16, cy + i * 5 - 1, 7, 2);
    } else if (style === 'coward') {
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 10, cy + 6); ctx.lineTo(cx - 10, cy - 10); ctx.stroke();
      ctx.strokeStyle = '#d8dde6'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 10, cy - 10); ctx.lineTo(cx - 2, cy - 7); ctx.lineTo(cx - 10, cy - 4); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  };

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
      const burn = this.baseBurn(w);
      if (!burn && !(nd && nd.starving)) this.regen();     // no healing while starving, freezing or in the enemy base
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
      const arch = this.brain.ready ? this.brain.arch.name : undefined;
      g.sprite(S.sprites.tank(this.team.name, false, arch, this.vip), cx, cy);
      // Barrel: the brain's facing (at its target, else the way it walks). The brain eases it,
      // so the barrel swings instead of snapping.
      S.sprites.drawTankTop(g.ctx, cx, cy, this.brain.ready ? this.brain.face : 0, arch, this.vip);
      if (this.brain.ready) {
        S.drawStyle(g.ctx, cx, cy, this.brain.style);
      }
      S.drawBurn(g.ctx, cx, cy, this);
      if (this.brain.windup > 0 && this.brain.style === 'rammer' && this.brain.state === 3 && this.brain.windup % 10 > 4) {
        g.ctx.strokeStyle = '#ffd400'; g.ctx.lineWidth = 2;      // about to charge
        g.ctx.beginPath(); g.ctx.arc(cx, cy, 17, 0, Math.PI * 2); g.ctx.stroke();
      }
      const hp = Math.min(this.hp, 101);
      g.color('rgba(0,0,0,0.55)');
      g.rect(Math.round(cx - 11), Math.round(cy - 15), 22, 4);
      g.color(S.riskColor(hp));
      g.rect(Math.round(cx - 10), Math.round(cy - 14), Math.max(0, hp / 5), 2);
      S.drawBarBadges(g.ctx, cx, cy, this.upgrades[7], this.upgrades[2]);
      if (S.SHOW_NAMES) this.drawName(g.ctx, cx, cy);
      if (S.dev.botInfo && S.BOT_NEEDS) this.drawInfo(g, cx, cy);
    }

    // Name tag above the health bar (draw only). Gold text with a red target mark means this bot
    // holds a grudge against YOU (you killed it) and is coming for you.
    drawName(ctx, cx, cy) {
      const x = Math.round(cx), y = Math.round(cy) - 20, br = this.brain;
      ctx.save();
      ctx.font = '7px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (!this.nameW) this.nameW = ctx.measureText(this.name).width;
      const mark = br.grudge && br.grudge === S.world.player;
      ctx.lineJoin = 'round'; ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(this.name, x, y);
      ctx.fillStyle = mark ? '#ffd400' : this.team.name === 'red' ? '#ffb0aa' : '#a9c8ff';
      ctx.fillText(this.name, x, y);
      if (mark) {
        const mx = x - this.nameW / 2 - 5;
        ctx.strokeStyle = '#ff2a2a'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(mx, y, 3, 0, Math.PI * 2);
        ctx.moveTo(mx - 5, y); ctx.lineTo(mx + 5, y); ctx.moveTo(mx, y - 5); ctx.lineTo(mx, y + 5); ctx.stroke();
      }
      ctx.restore();
    }

    // Dev overlay: state, hunger / thirst / warmth and what it carries (draw only).
    drawInfo(g, cx, cy) {
      const n = this.needs, ctx = g.ctx;
      const st = S.BOT_STATE_NAMES[this.brain.state] || '?';
      ctx.font = '8px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const l1 = st + (this.brain.nkind && this.brain.state === 6 ? ':' + this.brain.nkind : '') + (this.brain.hunting ? ' (hunting)' : this.brain.grudge ? ' (grudge)' : '');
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
    constructor(w, x, y, tier) {
      super(w.blue);
      this.x = x;
      this.y = y;
      this.tier = tier === 2 || tier === 3 ? tier : 1;   // 2 = gold turret, 3 = decoy (never shoots)
      this.decoy = this.tier === 3;
      this.upgrades = [0, 1000, 0, 3, 20, 3, 3, 0, 0, 0];
      if (this.tier === 2) { this.upgrades[1] = S.GOLD_TURRET.hp; this.upgrades[8] = S.GOLD_TURRET.reload; }
      this.hp = this.upgrades[1];
      this.range = 50;
      this.bulletCount = this.decoy ? 0 : w.player.upgrades[6];
      if (this.decoy) { this.upgrades[1] = S.DECOY.hp; this.hp = S.DECOY.hp; }
    }

    fillBullets(w) { super.fillBullets(w, this.bulletCount); }

    update(w) {
      if (this.decoy) return;                      // a decoy only soaks up fire
      if (this.reload > 20 - this.upgrades[8]) {
        const free = this.firstFreeBullet();
        if (free) {
          const targets = this.enemiesOnScreen(this.tier === 2 ? S.GOLD_TURRET.view : 1);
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

    // Hammer: heal `frac` of max hp. Returns false when there was nothing to heal.
    repair(frac) {
      const max = this.upgrades[1];
      if (this.hp >= max) return false;
      this.hp = Math.min(max, this.hp + max * frac);
      return true;
    }

    die(w) {
      this.gone = true;
      this.team.grid.remove(this);
      for (const b of this.bullets) b.gone = true;
      w.dirty = true;
    }

    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      if (this.decoy) {
        g.sprite(S.sprites.decoy(), sx, sy);
        if (this.hp < this.upgrades[1]) {
          const f = Math.max(0, this.hp / this.upgrades[1]);
          g.color('rgba(0,0,0,0.55)'); g.rect(Math.round(sx - 15), Math.round(sy - 31), 30, 4);
          g.color(f > 0.5 ? 'green' : f > 0.25 ? 'orange' : 'red'); g.rect(Math.round(sx - 14), Math.round(sy - 30), Math.round(28 * f), 2);
        }
        return;
      }
      g.sprite(S.sprites.turretBase(this.tier), sx, sy);
      // aim the barrel along whichever of its bullets is in flight
      let aim = this.aim || -Math.PI / 2;
      for (const b of this.bullets) if (b.fire) { aim = Math.atan2(b.vy, b.vx); break; }
      this.aim = aim;          // draw-only memory so the barrel keeps its last heading
      S.sprites.drawTurretTop(g.ctx, sx, sy, aim, this.tier === 2);
      if (this.hp < this.upgrades[1]) {      // damaged: a small health bar (draw only)
        const f = Math.max(0, this.hp / this.upgrades[1]);
        g.color('rgba(0,0,0,0.55)'); g.rect(Math.round(sx - 15), Math.round(sy - 25), 30, 4);
        g.color(f > 0.5 ? 'green' : f > 0.25 ? 'orange' : 'red'); g.rect(Math.round(sx - 14), Math.round(sy - 24), Math.round(28 * f), 2);
      }
    }
  }

  // ---------- Resources ----------
  // Gathering feedback: every item the player gains from the world goes through S.gain, which adds it
  // and queues a notice saying what was gained (marked if it went to the backpack)
  // or that the backpack was full. Counts are merged per item; once per tick the latest is shown by
  // S.flushGains (called from GameScreen.update). Returns false if nothing could be added.
  S.gainPending = new Map();
  S.gain = function (w, item, n) {
    if (!(n > 0)) return true;
    const i = w.player.inv.addAt(item, n);
    const where = i < 0 ? 'full' : i < S.HOTBAR_SIZE ? 'hotbar' : 'backpack';
    const key = item.key + ':' + where, e = S.gainPending.get(key);
    if (e) e.n += n; else S.gainPending.set(key, { item, n, where });
    return i >= 0;
  };
  S.flushGains = function () {
    if (!S.gainPending.size) return;
    const g = Array.from(S.gainPending.values()).pop();      // only the latest is shown
    if (g.where === 'full') S.pickupNote.show('Backpack full: could not take ' + g.n + ' ' + g.item.name, '#ffb36b');
    else S.pickupNote.show('+' + g.n + ' ' + g.item.name + (g.where === 'backpack' ? ' (backpack)' : ''), '#8fe3a0');
    S.gainPending.clear();
  };

  class Resource extends Entity {
    constructor(w) {
      super(0, 0);
      this.usable = true;
      w.randomSpawn(this);
    }
  }

  class Tree extends Resource {
    use(w) {
      S.gain(w, S.ITEMS[S.rollLoot(S.TREE_LOOT)], 1);
      for (let n = S.TOOL.treeRolls[S.toolTier(w, 'axe')]; n > 1; n--) S.gain(w, S.ITEMS[S.rollLoot(S.TREE_LOOT)], 1);
    }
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
        S.gain(w, S.ITEMS[S.rollLoot(S.ROCK_LOOT)], 1);
        for (let n = S.TOOL.rockRolls[S.toolTier(w, 'pickaxe')]; n > 1; n--) S.gain(w, S.ITEMS[S.rollLoot(S.ROCK_LOOT)], 1);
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
    use(w) {
      const rod = S.toolTier(w, 'rod');
      if (rod && Math.random() < S.TOOL.fishChance[rod]) { S.gain(w, S.ITEMS.fish, 1); return; }
      S.gain(w, S.ITEMS.water, 1 + S.TOOL.extraWater[S.toolTier(w, 'bucket')]);
    }
    draw(g, v) { this.drawStocked(g, v, S.sprites.lake()); }
  }

  class Bush extends Stocked {
    constructor(w) { super(w, S.BN.bushStock, S.BN.bushRegrow); }
    use(w) { S.gain(w, S.ITEMS.berry, 1 + S.TOOL.extraBerries[S.toolTier(w, 'hoe')]); }
    draw(g, v) { this.drawStocked(g, v, S.sprites.bush()); }
  }

  // ---------- Wandering animals ----------
  // Cows, pigs and chickens (species table: S.SPECIES). They alternate between standing still and
  // walking in a random direction, turn away from walls and bases, and never attack or flee. A kill
  // drops food into the player's backpack and awards upgrade points, then the animal comes back
  // somewhere else after S.CRITTER_RESPAWN ticks. All their randomness comes from S.critterRand.
  const CR = 10;        // body radius used for wall checks
  class Critter extends Entity {
    constructor(w, kind) {
      super(0, 0);
      this.kind = kind;
      this.sp = S.SPECIES[kind];
      this.dir = S.critterRand() < 0.5 ? 1 : -1;     // facing: 1 right, -1 left (draw only)
      this.respawn(w);
    }
    ok(w, x, y) {
      for (const dx of [-CR, CR]) for (const dy of [-CR, CR]) {
        const b = w.map.blockAt(x + dx, y + dy);
        if (b.solid || b.id === 3 || b.id === 4 || w.map.wallAt(x + dx, y + dy)) return false;      // walls, placed walls and both bases
      }
      return true;
    }
    respawn(w) {
      const R = S.critterRand;
      do {
        this.x = Math.floor(R() * BS * (w.map.w - 2)) + BS;
        this.y = Math.floor(R() * BS * (w.map.h - 2)) + BS;
      } while (!this.ok(w, this.x, this.y));
      this.hp = this.sp.hp;
      this.dead = false;
      this.walking = false;
      this.timer = Math.floor(R() * this.sp.idle[1]);
      this.heading = 0;
      this.step = 0;
      this.flash = 0;
      w.critterGrid.move(this);
    }
    update(w) {
      if (this.dead) { if (--this.timer <= 0) this.respawn(w); return; }
      const R = S.critterRand, sp = this.sp;
      if (this.flash > 0) this.flash--;
      if (--this.timer <= 0) {
        this.walking = !this.walking;
        const [a, b] = this.walking ? sp.walk : sp.idle;
        this.timer = Math.floor(a + R() * (b - a));
        if (this.walking) this.heading = R() * Math.PI * 2;
      }
      if (!this.walking) return;
      const vx = Math.cos(this.heading) * sp.speed, vy = Math.sin(this.heading) * sp.speed;
      let moved = false;
      if (this.ok(w, this.x + vx, this.y)) { this.x += vx; moved = true; }
      if (this.ok(w, this.x, this.y + vy)) { this.y += vy; moved = true; }
      if (!moved) { this.walking = false; this.timer = 20 + Math.floor(R() * 40); return; }   // stuck: pause, then pick a new way
      if (Math.abs(vx) > 0.2) this.dir = vx > 0 ? 1 : -1;
      this.step += sp.speed;
      w.critterGrid.move(this);
    }
    hurt(w, dmg, shooter) {
      this.hp -= dmg;
      this.flash = 8;
      if (this.hp > 0) return;
      this.dead = true;
      this.timer = S.CRITTER_RESPAWN;
      w.critterGrid.remove(this);
      const [item, n] = this.sp.drop;
      S.gain(w, S.ITEMS[item], n);
      for (let i = 0; i < this.sp.points; i++) shooter.awardKill(w);
    }
    draw(g, v) {
      if (this.dead || !v.visible(this.x, this.y, 30)) return;
      const sx = this.x + v.ox, sy = this.y + v.oy, ctx = g.ctx;
      const img = S.sprites.critter(this.kind, this.dir, this.walking ? Math.floor(this.step / 6) & 1 : 0);
      g.sprite(img, sx, sy);
      if (this.flash > 0) {
        ctx.fillStyle = 'rgba(255,60,40,' + this.flash / 20 + ')';
        ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.fill();
      }
      if (this.hp < this.sp.hp) {
        const f = Math.max(0, this.hp / this.sp.hp), by = Math.round(sy - img.ay) - 4;
        g.color('rgba(0,0,0,0.55)'); g.rect(Math.round(sx - 10), by, 20, 4);
        g.color(f > 0.5 ? 'green' : f > 0.25 ? 'orange' : 'red'); g.rect(Math.round(sx - 9), by + 1, Math.round(18 * f), 2);
      }
    }
  }


  // ---------- Buildable wall ----------
  // A straight slab (S.WALL), registered in world.map by World.addWall so every solidAt / line-of-sight test sees
  // it. (x, y) is its CENTRE; `vert` = long side runs up/down. Bullets bounce off and wear it down; the
  // player picks it back up with F. Saved in the `placed` list as ['wall', x, y, vert ? 1 : 0, hp].
  class Wall extends Entity {
    constructor(x, y, vert, hp) {
      super(x, y);
      this.vert = !!vert;
      this.hw = (this.vert ? S.WALL.thick : S.WALL.len) / 2;
      this.hh = (this.vert ? S.WALL.len : S.WALL.thick) / 2;
      this.hp = hp;
      this.maxHp = S.WALL.hp;
    }
    hurt(w, dmg) {
      this.hp -= dmg;
      if (this.hp <= 0) this.remove(w);
    }
    remove(w) { w.map.removeWall(this); this.gone = true; w.dirty = true; }
    // Hammer: heal `frac` of a full wall. Returns false when there was nothing to heal.
    repair(frac) {
      if (this.hp >= this.maxHp) return false;
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * frac);
      return true;
    }
    distTo(px, py) {       // distance from a point to the rectangle (0 inside)
      const dx = Math.max(Math.abs(px - this.x) - this.hw, 0), dy = Math.max(Math.abs(py - this.y) - this.hh, 0);
      return Math.sqrt(dx * dx + dy * dy);
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 110)) return;
      const f = this.hp / this.maxHp;
      const wear = f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
      g.sprite(this.gate ? S.sprites.gate(this.vert, wear) : S.sprites.wall(this.vert, wear, this.kind), this.x + v.ox, this.y + v.oy);
    }
  }

  // ---------- Gate ----------
  // A Wall (same slab, placement, bullets, hammer, pick-up) that the player's team walks and shoots through
  // while enemies cannot: GameMap's wallAt / solidAt / wallBox / wallSeg skip `gate` walls when asked to
  // `pass` (bots of the blue team, the player and blue bullets ask). Saved as ['gate', x, y, vert ? 1 : 0, hp].
  class Gate extends Wall {
    constructor(x, y, vert, hp) {
      super(x, y, vert, hp);
      this.gate = true;
      this.maxHp = S.GATE.hp;
    }
  }

  // ---------- Wood wall, gold wall ----------
  // Walls with the same slab, placement, bullets, hammer and pick-up; only hp (and the look) differ. `kind` picks
  // the sprite palette. Saved as ['woodwall' | 'goldwall', x, y, vert ? 1 : 0, hp].
  class WoodWall extends Wall {
    constructor(x, y, vert, hp) {
      super(x, y, vert, hp);
      this.kind = 'wood';
      this.maxHp = S.WOOD_WALL.hp;
    }
  }
  class GoldWall extends Wall {
    constructor(x, y, vert, hp) {
      super(x, y, vert, hp);
      this.kind = 'gold';
      this.maxHp = S.GOLD_WALL.hp;
    }
  }

  // ---------- Bed ----------
  // A placed bed. E within 40 px at night skips to the start of the next day (world.time = 0). Like the chest it
  // raises a flag so GameScreen.use does not also use the selected item. Saved as ['bed', x, y, 0, 0].
  class Bed extends Entity {
    constructor(x, y) {
      super(x, y);
      this.usable = true;
    }
    use(w) {
      w.bedUsed = true;
      if (w.isDay()) { S.deathLog.push([{ t: 'You can only sleep at night', c: '#ffb36b' }]); return; }
      w.time = 0;
      if (S.dev && S.dev.freeze) S.dev.frozenAt = 0;
      S.deathLog.push([{ t: 'You slept until morning', c: '#8fe3a0' }]);
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      g.sprite(S.sprites.bed(), this.x + v.ox + 16, this.y + v.oy + 16);
    }
  }

  // ---------- Respawn beacon ----------
  // A placed beacon (world.beacon). The player's next death moves them here and breaks it (Player.die). Saved as
  // ['beacon', x, y, 0, 0]; on load the player starts at it. Not usable with E; F picks it up. No randomness.
  class Beacon extends Entity {
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      g.sprite(S.sprites.beacon(), this.x + v.ox + 16, this.y + v.oy + 16);
    }
  }

  // ---------- Traps (spike trap, landmine) ----------
  // Both belong to the player's team, so they only ever hurt RED tanks. Bots have no code that looks at them,
  // so they walk straight in. `trapHurt` applies damage (armor ignored); a kill is credited to the player
  // exactly like a turret kill (grudge note, upgrade point, death log line). No Math.random() here.
  const trapScratch = [];
  S.trapHurt = function (w, t, dmg, what) {
    t.hp -= dmg;
    if (t.hp > 0) { t.lastHit = what; t.lastHitAt = S.deathLog.now; return; }
    const p = w.player, vx = t.x, vy = t.y;
    S.noteDeath(t, p);
    t.die(w);
    p.awardKill(w);
    S.deathLog.kill(t, what, undefined, vx, vy);
  };

  // Hurts enemy tanks within S.SPIKE.radius of its centre; rests S.SPIKE.every ticks after a hit and wears out
  // after S.SPIKE.hits triggers. Saved as ['spike', x, y, hitsLeft, 0].
  class SpikeTrap extends Entity {
    constructor(x, y, hits) {
      super(x, y);
      this.flat = true;        // drawn under the tanks (see drawWorld)
      this.hits = hits === undefined ? S.SPIKE.hits : hits;
      this.cool = 0;
      this.flash = 0;          // draw only
    }
    update(w) {
      if (this.flash > 0) this.flash--;
      if (this.cool > 0) { this.cool--; return; }
      const cx = this.x + 16, cy = this.y + 16, R = S.SPIKE.radius;
      w.red.grid.query(cx - R - 6, cy - R - 6, cx + R + 6, cy + R + 6, trapScratch);
      let hit = false;
      for (let i = 0; i < trapScratch.length; i++) {
        const t = trapScratch[i];
        if (t.gone) continue;
        const dx = t.x + 5 - cx, dy = t.y + 5 - cy;
        if (dx * dx + dy * dy <= R * R) { S.trapHurt(w, t, S.SPIKE.damage, 'a spike trap'); hit = true; }
      }
      if (!hit) return;
      this.cool = S.SPIKE.every; this.flash = 10;
      if (--this.hits <= 0) { this.gone = true; w.dirty = true; }
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      const wear = this.hits > S.SPIKE.hits * 0.66 ? 0 : this.hits > S.SPIKE.hits * 0.33 ? 1 : 2;
      g.sprite(S.sprites.spikes(wear), sx, sy);
      if (this.flash > 0) {
        g.ctx.strokeStyle = 'rgba(255,90,70,' + this.flash / 12 + ')'; g.ctx.lineWidth = 2;
        g.ctx.beginPath(); g.ctx.arc(sx, sy, S.SPIKE.radius + (10 - this.flash), 0, Math.PI * 2); g.ctx.stroke();
      }
    }
  }

  // Waits for an enemy within S.MINE.trigger px, then every enemy within S.MINE.blast px takes S.MINE.damage and
  // it is gone (the blast is only drawn for S.MINE.boom more ticks). Saved as ['mine', x, y, 0, 0] while armed.
  class Landmine extends Entity {
    constructor(x, y) {
      super(x, y);
      this.flat = true;        // drawn under the tanks (see drawWorld)
      this.boom = 0;           // > 0 while the explosion plays
    }
    update(w) {
      if (this.boom > 0) { if (--this.boom <= 0) { this.gone = true; w.dirty = true; } return; }
      const cx = this.x + 16, cy = this.y + 16, T = S.MINE.trigger, B = S.MINE.blast;
      w.red.grid.query(cx - T - 6, cy - T - 6, cx + T + 6, cy + T + 6, trapScratch);
      let near = false;
      for (let i = 0; i < trapScratch.length; i++) {
        const t = trapScratch[i], dx = t.x + 5 - cx, dy = t.y + 5 - cy;
        if (!t.gone && dx * dx + dy * dy <= T * T) { near = true; break; }
      }
      if (!near) return;
      this.boom = S.MINE.boom;
      w.red.grid.query(cx - B - 6, cy - B - 6, cx + B + 6, cy + B + 6, trapScratch);
      const hit = trapScratch.slice();
      for (let i = 0; i < hit.length; i++) {
        const t = hit[i], dx = t.x + 5 - cx, dy = t.y + 5 - cy;
        if (!t.gone && dx * dx + dy * dy <= B * B) S.trapHurt(w, t, S.MINE.damage, 'a landmine');
      }
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 90)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16, ctx = g.ctx;
      if (this.boom <= 0) { g.sprite(S.sprites.mine(), sx, sy); return; }
      const u = 1 - this.boom / S.MINE.boom, r = S.MINE.blast * (0.35 + 0.65 * Math.min(1, u * 1.6));
      ctx.save();
      ctx.globalAlpha = 1 - u * 0.85;
      ctx.fillStyle = 'rgba(255,150,40,0.55)'; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,230,120,0.85)'; ctx.beginPath(); ctx.arc(sx, sy, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(80,40,10,0.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // Where a wall would go right now: in front of the player along the axis they look along most, turned
  // across that look direction (looking left/right -> an up/down wall, looking up/down -> a sideways wall).
  // ok = the spot is free: not in rock, a base, another wall, or on top of a tank. Used for placing and
  // for the preview ghost (draw only).
  S.wallPlan = function (w) {
    const p = w.player, m = S.Input.mouseWorld(p), cx = p.x + 5, cy = p.y + 5;
    const dx = m.x - cx, dy = m.y - cy, sideways = Math.abs(dx) >= Math.abs(dy);
    const vert = sideways, R = S.WALL.reach;
    const x = cx + (sideways ? (dx < 0 ? -R : R) : 0), y = cy + (sideways ? 0 : (dy < 0 ? -R : R));
    const hw = (vert ? S.WALL.thick : S.WALL.len) / 2, hh = (vert ? S.WALL.len : S.WALL.thick) / 2;
    let ok = true;
    const map = w.map;
    for (let i = 0; ok && i <= 8; i++) {                  // sample the rectangle's centre line and both long edges
      const px = vert ? x : x - hw + (2 * hw) * i / 8, py = vert ? y - hh + (2 * hh) * i / 8 : y;
      for (const o of [-1, 0, 1]) {
        const qx = px + (vert ? o * hw : 0), qy = py + (vert ? 0 : o * hh), b = map.blockAt(qx, qy);
        if (b.solid || b.id === 3 || b.id === 4) { ok = false; break; }
      }
    }
    if (ok && map.wallBox(x - hw - 1, y - hh - 1, x + hw + 1, y + hh + 1)) ok = false;
    if (ok) {                                             // no tank (either team) inside, with a little margin
      const mg = 16, tmp = [];
      for (const team of [w.blue, w.red]) {
        team.grid.query(x - hw - mg - 20, y - hh - mg - 20, x + hw + mg + 20, y + hh + mg + 20, tmp);
        for (const f of tmp) if (Math.abs(f.x + 5 - x) < hw + mg && Math.abs(f.y + 5 - y) < hh + mg) { ok = false; break; }
        if (!ok) break;
      }
    }
    return { x, y, vert, hw, hh, ok };
  };

  // Translucent preview while a Wall is selected in the hotbar (draw only): green = can be placed.
  S.drawWallGhost = function (g, pl) {
    const ctx = g.ctx, v = view;
    const sx = Math.round(pl.x + v.ox - pl.hw), sy = Math.round(pl.y + v.oy - pl.hh);
    ctx.save();
    ctx.fillStyle = pl.ok ? 'rgba(120,255,140,0.35)' : 'rgba(255,80,70,0.38)';
    ctx.fillRect(sx, sy, pl.hw * 2, pl.hh * 2);
    ctx.strokeStyle = pl.ok ? 'rgba(160,255,175,0.95)' : 'rgba(255,120,110,0.95)'; ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]); ctx.strokeRect(sx + 0.5, sy + 0.5, pl.hw * 2 - 1, pl.hh * 2 - 1);
    ctx.restore();
  };

  // ---------- Chest ----------
  // A placed storage box with its own Inventory (S.CHEST_SLOTS slots). E opens it: use() only raises a flag
  // on the world, GameScreen.use then pushes the chest screen. It is not solid and bots ignore it. F
  // picks it up, but only while it is empty. Saved in `placed` as ['chest', x, y, 0, 0, [[id, count], ...]].
  class Chest extends Entity {
    constructor(x, y) {
      super(x, y);
      this.usable = true;
      this.inv = new S.Inventory(S.CHEST_SLOTS);
    }
    use(w) { w.chestOpen = this; }
    isEmpty() { return this.inv.slots.every(s => s.count <= 0); }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      g.sprite(S.sprites.chest(), this.x + v.ox + 16, this.y + v.oy + 16);
    }
  }

  // ---------- Placed objects ----------
  class Campfire extends Entity {
    constructor(x, y) {
      super(x, y);
      this.usable = true;
      this.lit = true;
      this.timer = 0;
    }
    // E beside a campfire relights it. It also tells raw food what is in reach (w.fireNear, reset by
    // GameScreen.use): 1 = a lit fire, 2 = only fires that were out and have just been relit.
    use(w) {
      if (this.lit) w.fireNear = 1; else if (!w.fireNear) w.fireNear = 2;
      this.lit = true;
    }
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

  // Farm and well: player-built, fill up over time, E collects everything. Bots ignore them.
  class Producer extends Entity {
    constructor(x, y, key, gives, tool) {
      super(x, y);
      this.usable = true; this.key = key; this.gives = gives; this.tool = tool; this.stock = 0; this.timer = 0;
    }
    update() {
      if (this.stock < S.PRODUCE_MAX && ++this.timer >= S.PRODUCE_TICKS) { this.timer = 0; this.stock++; }
    }
    use(w) {
      if (this.stock <= 0) return;
      const tier = S.toolTier(w, this.tool);     // hoe: farm, bucket: well, pickaxe: mine, axe: planted sapling
      if (S.gain(w, S.ITEMS[this.gives], this.stock + Math.floor(this.stock * S.TOOL.produceBonus[tier]))) this.stock = 0;
    }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 40)) return;
      const sx = this.x + v.ox + 16, sy = this.y + v.oy + 16;
      g.sprite(S.sprites[this.key](), sx, sy);
      const c = g.ctx;
      c.save(); c.font = 'bold 9px monospace'; c.textAlign = 'center';
      c.lineWidth = 3; c.strokeStyle = '#000'; c.fillStyle = '#fff';
      c.strokeText(this.stock, sx, sy - 18); c.fillText(this.stock, sx, sy - 18);
      c.restore();
    }
  }
  class Farm extends Producer { constructor(x, y) { super(x, y, 'farm', 'berry', 'hoe'); } }
  class Well extends Producer { constructor(x, y) { super(x, y, 'well', 'water', 'bucket'); } }
  class Mine extends Producer { constructor(x, y) { super(x, y, 'stoneMine', 'stone', 'pickaxe'); } }
  // A planted sapling: looks like a tree, but works like the farm: it grows wood over time (same pace
  // and cap), E collects it all, an axe adds a bonus, F picks the sapling up again. It is not a Tree,
  // so it no longer gives random loot on every E.
  class Sapling extends Producer {
    constructor(x, y) { super(x, y, 'sapling', 'wood', 'axe'); }
    draw(g, v) {
      if (!v.visible(this.x, this.y, 30)) return;
      const sx = this.x + v.ox, sy = this.y + v.oy;
      g.sprite(S.sprites.tree(this.x, this.y), sx, sy);
      const c = g.ctx;
      c.save(); c.font = 'bold 9px monospace'; c.textAlign = 'center';
      c.lineWidth = 3; c.strokeStyle = '#000'; c.fillStyle = '#fff';
      c.strokeText(this.stock, sx, sy - 26); c.fillText(this.stock, sx, sy - 26);
      c.restore();
    }
  }
  S.Farm = Farm; S.Well = Well; S.Mine = Mine; S.Sapling = Sapling;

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

  Object.assign(S, { Wall, Gate, WoodWall, GoldWall, Bed, Beacon, SpikeTrap, Landmine, Chest, Critter, Entity, Bullet, Fighter, Player, Bot, Turret, Tree, Rock, Lake, Bush, Campfire, TeleportPad });
})(Skizzle);
