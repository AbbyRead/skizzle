'use strict';

// The in-game HUD and the death log. Everything here is draw-only: the log is fed by two
// small hooks (a bullet kill, and deathSweep) and never feeds anything back into the game.
(function (S) {
  const g = S.gfx, ctx = g.ctx, view = g.view;
  const TAU = Math.PI * 2;

  const TEAM_TXT = { red: '#ff7b72', blue: '#7fb0ff' };
  const GREY = '#aab4c8';
  const PANEL = 'rgba(10,16,28,0.66)';
  const PANEL_EDGE = 'rgba(255,255,255,0.14)';

  // ---------- death log ----------
  const MAX_ENTRIES = 8, LIFE = 520, FADE = 110;   // ticks (50 per second)
  const RECENT = 150;                              // a hit counts as the cause for this long

  function nameOf(f) {
    if (typeof f === 'string') return { t: f, c: '#ffb36b' };
    if (f instanceof S.Player) return { t: 'You', c: '#ffffff' };
    if (f instanceof S.Turret) return { t: f.decoy ? 'Decoy' : 'Turret', c: TEAM_TXT.blue };
    return { t: f.name || f.team.name + ' bot ' + f.num, c: TEAM_TXT[f.team.name] };
  }
  const mine = f => f instanceof S.Player || f instanceof S.Turret;

  const deathLog = {
    now: 0,
    entries: [],           // newest first: { segs: [{t, c}], born, w }

    tick() {
      this.now++;
      const e = this.entries;
      while (e.length && this.now - e[e.length - 1].born > LIFE) e.pop();
    },

    // Only log what the player could plausibly care about: their own side's events, and
    // anything within a screen of them (500 red bots die constantly across the map).
    relevant(victim, vx, vy, killer) {
      const p = S.world.player;
      const near = (x, y) => Math.abs(x - p.x) < view.w && Math.abs(y - p.y) < view.h;
      return mine(victim) || (killer && typeof killer !== 'string' && mine(killer)) ||
        near(vx, vy) || (killer && typeof killer !== 'string' && near(killer.x, killer.y));
    },

    push(segs) {
      this.entries.unshift({ segs, born: this.now, w: 0 });
      if (this.entries.length > MAX_ENTRIES) this.entries.pop();
    },

    // A bullet kill. (vx, vy) is where the victim was, taken before it respawned.
    // `upgrade` is the upgrade index a bot picked, or undefined.
    kill(victim, killer, upgrade, vx, vy) {
      if (!this.relevant(victim, vx, vy, killer)) { if (killer && killer.brain) killer.brain.revenge = false; return; }
      const segs = [nameOf(victim), { t: victim instanceof S.Player ? ' were killed by ' : ' killed by ', c: GREY }, nameOf(killer)];
      if (killer.brain && killer.brain.revenge) { segs.push({ t: ' · revenge!', c: '#ff7bd5' }); killer.brain.revenge = false; }
      if (upgrade !== undefined) segs.push({ t: ' · chose ' + S.UPGRADES[upgrade].name + ' upgrade', c: '#ffd36b' });
      else if (mine(killer)) segs.push({ t: ' · +1 upgrade point', c: '#ffd36b' });
      this.push(segs);
    },

    // Any other death (body damage, hunger, cold...). Call BEFORE victim.die() so stats are intact.
    death(f) {
      if (!this.relevant(f, f.x, f.y, null)) return;
      const isP = f instanceof S.Player;
      const nd = isP ? f : (S.BOT_NEEDS ? f.needs : null);   // bots keep their stats in .needs
      const segs = [nameOf(f)];
      const recent = f.lastHit && this.now - f.lastHitAt < RECENT;
      if (recent) {
        segs.push({ t: isP ? ' were killed by ' : ' crushed by ', c: GREY }, nameOf(f.lastHit));
      } else if (f.burning && f.burning()) segs.push({ t: isP ? ' were destroyed in the enemy base' : ' was destroyed in the enemy base', c: GREY });
      else if (nd && nd.thirst <= 0) segs.push({ t: ' died of thirst', c: GREY });
      else if (nd && nd.hunger <= 0) segs.push({ t: ' starved', c: GREY });
      else if (nd && nd.warmth <= 0) segs.push({ t: ' froze to death', c: GREY });
      else segs.push({ t: ' died', c: GREY });
      this.push(segs);
    },

    draw() {
      ctx.font = '12px sans-serif';
      ctx.textBaseline = 'middle';
      let y = 10;
      for (const e of this.entries) {
        const age = this.now - e.born;
        const a = age > LIFE - FADE ? Math.max(0, (LIFE - age) / FADE) : 1;
        if (!e.w) { let w = 0; for (const s of e.segs) w += ctx.measureText(s.t).width; e.w = Math.ceil(w); }
        const bw = e.w + 28, bx = view.w - 10 - bw;
        ctx.globalAlpha = a;
        ctx.fillStyle = PANEL; ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx, y, bw, 22, 6); ctx.fill(); ctx.stroke();
        // little cross marks a death
        ctx.strokeStyle = '#ff6b63'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bx + 8, y + 7); ctx.lineTo(bx + 16, y + 15); ctx.moveTo(bx + 16, y + 7); ctx.lineTo(bx + 8, y + 15); ctx.stroke();
        let x = bx + 22;
        for (const s of e.segs) {
          ctx.fillStyle = s.c; ctx.fillText(s.t, x, y + 12);
          x += ctx.measureText(s.t).width;
        }
        y += 26;
      }
      ctx.globalAlpha = 1;
    },
  };

  // ---------- small icons, painted once ----------
  function icon(size, paint) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    x.lineJoin = 'round'; x.lineCap = 'round';
    paint(x);
    return c;
  }
  const ICONS = {
    health: icon(16, c => {
      c.beginPath(); c.moveTo(8, 14);
      c.bezierCurveTo(0, 8.5, 1.5, 2.5, 5.8, 3.4); c.bezierCurveTo(7.2, 3.8, 8, 5, 8, 5.6);
      c.bezierCurveTo(8, 5, 8.8, 3.8, 10.2, 3.4); c.bezierCurveTo(14.5, 2.5, 16, 8.5, 8, 14);
      c.fillStyle = '#ff5a6a'; c.fill(); c.strokeStyle = '#7a0f1c'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.arc(5, 6, 1.2, 0, TAU); c.fill();
    }),
    hunger: icon(16, c => {                       // drumstick
      c.strokeStyle = '#f2e6d0'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(8, 9); c.lineTo(13, 14); c.stroke();
      c.fillStyle = '#f2e6d0'; c.beginPath(); c.arc(13.5, 13, 1.6, 0, TAU); c.arc(12, 14.6, 1.6, 0, TAU); c.fill();
      c.beginPath(); c.arc(6, 6.5, 5, 0, TAU);
      c.fillStyle = '#c8742c'; c.fill(); c.strokeStyle = '#6a3410'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = 'rgba(255,220,170,0.6)'; c.beginPath(); c.arc(4.4, 4.8, 1.5, 0, TAU); c.fill();
    }),
    thirst: icon(16, c => {
      c.beginPath(); c.moveTo(8, 1.5); c.bezierCurveTo(8, 1.5, 2.5, 8, 2.5, 10.5);
      c.arc(8, 10.5, 5.5, Math.PI, 0, true); c.bezierCurveTo(13.5, 8, 8, 1.5, 8, 1.5);
      c.fillStyle = '#3f9cff'; c.fill(); c.strokeStyle = '#123c8a'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.ellipse(5.8, 11, 1, 2.2, 0.3, 0, TAU); c.fill();
    }),
    warmth: icon(16, c => {
      const fl = (w, h, col) => {
        c.fillStyle = col; c.beginPath(); c.moveTo(8, 15);
        c.bezierCurveTo(8 - w, 12, 8 - w * 0.7, 7, 8, 15 - h);
        c.bezierCurveTo(8 + w * 0.7, 8, 8 + w, 12, 8, 15); c.fill();
      };
      fl(6, 13, '#e0361a'); fl(4.4, 10, '#ff8a1f'); fl(2.6, 6.5, '#ffd23f');
    }),
    sun: icon(16, c => {
      c.strokeStyle = '#ffd23f'; c.lineWidth = 1.4;
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8; c.beginPath();
        c.moveTo(8 + Math.cos(a) * 5.6, 8 + Math.sin(a) * 5.6); c.lineTo(8 + Math.cos(a) * 7.4, 8 + Math.sin(a) * 7.4); c.stroke();
      }
      c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(8, 8, 4, 0, TAU); c.fill();
    }),
    moon: icon(16, c => {
      c.fillStyle = '#cfd8ff'; c.beginPath(); c.arc(8, 8, 6, 0, TAU); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.arc(11, 6, 5.2, 0, TAU); c.fill();
    }),
  };

  // ---------- drawing helpers ----------
  function panel(x, y, w, h) {
    ctx.fillStyle = PANEL; ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
  }
  // Text with a dark outline so it reads over any terrain.
  function label(s, x, y, color, align) {
    ctx.textAlign = align || 'left';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.strokeText(s, x, y);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }

  function bar(x, y, w, h, frac, color, text, warn) {
    frac = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    if (frac > 0) {
      const fw = Math.max(h, w * frac);
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, color[0]); grad.addColorStop(1, color[1]);
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.roundRect(x, y, fw, h, 4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.roundRect(x + 2, y + 1.5, Math.max(0, fw - 4), h * 0.3, 2); ctx.fill();
    }
    ctx.strokeStyle = warn ? 'rgba(255,80,70,' + (0.5 + 0.5 * Math.sin(performance.now() / 120)) + ')' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = warn ? 2 : 1;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.stroke();
    label(text, x + 6, y + h / 2 + 0.5, '#fff');
  }

  // ---------- sections ----------
  function stats(w, p) {
    const x = 10, y = 10, W = 226;
    panel(x, y, W, 124);
    const hpFrac = p.hp / p.upgrades[1];
    const hpCol = hpFrac > 0.6 ? ['#5fe07a', '#2a9a44'] : hpFrac > 0.3 ? ['#ffd84a', '#c89a10'] : ['#ff6a5e', '#b32018'];
    const rows = [
      ['health', 'Health', p.hp, hpFrac, hpCol],
      ['hunger', 'Hunger', Math.ceil(p.hunger - 1e-6), p.hunger / S.STAT_MAX, ['#ffb454', '#c26e10']],
      ['thirst', 'Thirst', Math.ceil(p.thirst - 1e-6), p.thirst / S.STAT_MAX, ['#6cb8ff', '#2670d0']],
      ['warmth', 'Warmth', p.warmth, p.warmth / 5000, p.warmth / 5000 < 0.25 ? ['#bfe6ff', '#6aa6d8'] : ['#ff8a4a', '#c8481a']],
    ];
    rows.forEach(([ic, name, v, f, col], i) => {
      const ry = y + 8 + i * 22;
      ctx.drawImage(ICONS[ic], x + 8, ry - 1);
      bar(x + 30, ry, W - 40, 16, f, col, name + ':' + Math.floor(v), f < 0.25);
    });
    // time of day
    const ty = y + 8 + 4 * 22 + 2;
    const day = w.isDay();
    ctx.drawImage(day ? ICONS.sun : ICONS.moon, x + 8, ty);
    label('Time:' + w.time, x + 30, ty + 8, '#fff');
    const bx = x + 96, bw = W - 106, f = w.time / S.DAY_LENGTH;
    ctx.fillStyle = 'rgba(255,215,94,0.75)';
    ctx.beginPath(); ctx.roundRect(bx, ty + 4, bw / 2, 8, [4, 0, 0, 4]); ctx.fill();
    ctx.fillStyle = 'rgba(70,90,170,0.85)';
    ctx.beginPath(); ctx.roundRect(bx + bw / 2, ty + 4, bw / 2, 8, [0, 4, 4, 0]); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(bx + bw * f - 2, ty + 1, 4, 14, 2); ctx.fill(); ctx.stroke();
  }

  function bottomLeft(w, p) {
    const H = view.h, x = 10;
    // chips just above the hotbar
    ctx.font = 'bold 11px sans-serif'; ctx.textBaseline = 'middle';
    const chip = (s, cx) => {
      const cw = Math.ceil(ctx.measureText(s).width) + 16;
      panel(cx, H - 68, cw, 20);
      label(s, cx + 8, H - 57.5, '#fff');
      return cx + cw + 6;
    };
    let cx = chip('SelSlot:' + p.inv.hotbar, x);
    cx = chip('Kills:' + p.totalKills, cx);
    const sel = p.inv.selected();
    if (sel.count > 0 && sel.item.tool) cx = chip(sel.item.name + ': ' + sel.item.hint, cx);    // active tool bonus
    ammo(p, cx);

    // upgrade points and (when there are points to spend) the upgrade list
    const rowH = 17, showList = p.kills > 0 || S.hud.showStats;
    const hdr = w.upgradedText ? 52 : 36;
    const h = hdr + (showList ? S.UPGRADES.length * rowH + 6 : 0);
    const y = H - 76 - h, W = 214;
    panel(x, y, W, h);
    ctx.font = 'bold 12px sans-serif';
    label('Upgrade Points:' + p.kills, x + 10, y + 16, p.kills > 0 ? '#ffd36b' : '#fff');
    ctx.font = '11px sans-serif';
    if (p.kills > 0) label('press 0-9 to upgrade', x + 10, y + 31, GREY);
    if (w.upgradedText) label('Upgraded:' + w.upgradedText, x + 10, y + (p.kills > 0 ? 46 : 31), '#8fe3a0');
    if (showList) {
      for (let i = 0; i < S.UPGRADES.length; i++) {
        const ry = y + hdr + i * rowH;
        ctx.fillStyle = 'rgba(255,211,107,0.18)';
        ctx.beginPath(); ctx.roundRect(x + 8, ry + 1, 16, 14, 4); ctx.fill();
        label(String(i), x + 16, ry + 8.5, '#ffd36b', 'center');
        label(S.UPGRADES[i].name, x + 30, ry + 8.5, '#fff');
        label(String(p.upgrades[i]), x + W - 10, ry + 8.5, '#9fe3ff', 'right');
      }
    }
    ctx.textAlign = 'left';
  }

  // One pip per bullet: gold = ready, dark = out (the number is wall bounces left before it
  // comes back). The thin bar underneath fills as the next shot reloads.
  function ammo(p, x) {
    const H = view.h, total = p.bullets.length, shown = Math.min(total, 12);
    let out = 0;
    for (const b of p.bullets) if (b.fire) out++;
    const text = 'Ready ' + (total - out) + ' · Out ' + out;
    ctx.font = 'bold 11px sans-serif';
    const tw = Math.ceil(ctx.measureText(text).width);
    const pipsEnd = tw + shown * 15 + 22;
    const w = pipsEnd + (p.autofire ? 18 : 0);
    panel(x, H - 76, w, 28);
    label(text, x + 8, H - 64, '#fff');
    ctx.font = 'bold 9px sans-serif';
    for (let i = 0; i < shown; i++) {
      const b = p.bullets[i], px = x + tw + 22 + i * 15;
      ctx.fillStyle = b.fire ? '#33405f' : '#ffb000';
      ctx.beginPath(); ctx.arc(px, H - 64, 6, 0, TAU); ctx.fill();
      if (b.fire) label(String(Math.max(0, Math.ceil(p.upgrades[5] - b.bounces))), px, H - 63.5, '#fff', 'center');
    }
    if (p.autofire) {                      // looping arrow: auto fire is on
      const ax = x + pipsEnd + 4, ay = H - 64;
      ctx.strokeStyle = ctx.fillStyle = '#8fe3a0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ax, ay, 5, 0.5, TAU - 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ax + 7, ay); ctx.lineTo(ax + 1.5, ay - 1.5); ctx.lineTo(ax + 6, ay - 6); ctx.fill();
    }
    const need = 20 - p.upgrades[8], f = need > 0 ? Math.min(1, p.reload / need) : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 8, H - 54, w - 16, 3);
    ctx.fillStyle = f >= 1 ? '#8fe3a0' : '#ffd36b'; ctx.fillRect(x + 8, H - 54, (w - 16) * f, 3);
    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'left';
  }

  // One-message notice boxes (not the death log): each holds only the latest text, then fades.
  const NOTE_TICKS = 150, NOTE_FADE = 40;
  const notice = place => ({
    text: '', color: '', left: 0,
    show(text, color) { this.text = text; this.color = color; this.left = NOTE_TICKS; },
    tick() { if (this.left > 0) this.left--; },
    draw() {
      if (this.left <= 0) return;
      ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const w = Math.ceil(ctx.measureText(this.text).width) + 20, [x, y] = place(w);
      ctx.globalAlpha = Math.min(1, this.left / NOTE_FADE);
      panel(x, y, w, 28);
      label(this.text, x + 10, y + 14.5, this.color);
      ctx.globalAlpha = 1;
    },
  });
  S.pickupNote = notice(() => [6 + S.HOTBAR_SIZE * 36 + 8 + 6, view.h - 36]);     // right of the hotbar
  S.topNote = notice(w => [Math.round((view.w - w) / 2), 34]);                    // top centre, under the DEV tag

  function hotbar(p) {
    const H = view.h;
    panel(6, H - 44, S.HOTBAR_SIZE * 36 + 8, 44);
    ctx.font = 'bold 11px sans-serif'; ctx.textBaseline = 'middle';
    for (let i = 0; i < S.HOTBAR_SIZE; i++) {
      const x = 10 + i * 36, y = H - 40, slot = p.inv.slots[i], sel = p.inv.hotbar === i;
      ctx.beginPath(); ctx.roundRect(x + 1, y + 1, 34, 34, 6);
      ctx.fillStyle = sel ? 'rgba(150,60,230,0.7)' : 'rgba(255,255,255,0.09)'; ctx.fill();
      ctx.strokeStyle = sel ? '#e2b8ff' : 'rgba(255,255,255,0.28)'; ctx.lineWidth = sel ? 2 : 1; ctx.stroke();
      g.icon(slot.item, x + 2, y + 2);
      if (slot.count > 0) label(String(slot.count), x + 33, y + 28, '#fff', 'right');
    }
    ctx.textAlign = 'left';
  }

  // ---------- minimap ----------
  // A square window on the map around the player (not the whole map, which is huge). The picture
  // is cached and repainted a couple of times a second, so it ticks over like a radar instead of
  // scrolling every frame. Enemies inside caves stay hidden, as they are for bots.
  // Holding M zooms it out to a much wider window. With dev mode on, holding M instead shows the FULL map as an
  // overlay: the terrain is painted once and the dots are redrawn every frame, caves included.
  const MM_CELLS = 23, MM_PX = 7;                                // normal: 23 x 23 cells of 500 px
  const MM_FAR_CELLS = 61;                                       // zoomed out: 61 x 61 cells
  const MM_EVERY = 400;                                          // ms between repaints
  const MM_COL = ['#5b6a8e', '#111a2c', '#03050a', '#b3433b', '#3b69c9'];   // wall, path, cave, red base, blue base
  function makeMM(cells, px) {
    const m = { cv: document.createElement('canvas'), at: -1e9, cx: 0, cy: 0, scratch: [], cells, px, size: cells * px };
    m.cv.width = m.cv.height = m.size;
    return m;
  }
  function sizeMM(m, px) {
    if (m.px === px) return;
    m.px = px; m.size = m.cells * px;
    m.cv.width = m.cv.height = m.size;
    m.at = -1e9;
  }
  const mmNear = makeMM(MM_CELLS, MM_PX), mmFar = makeMM(MM_FAR_CELLS, 6);
  const full = { cv: document.createElement('canvas'), px: 0 };
  const devOn = () => !!(S.dev && S.dev.enabled);

  function paintMinimap(mm, w, p) {
    const c = mm.cv.getContext('2d'), map = w.map, BS = S.BS, cells = mm.cells, px = mm.px, size = mm.size, half = (cells - 1) / 2;
    const pcx = Math.floor((p.x + 5) / BS), pcy = Math.floor((p.y + 5) / BS);
    mm.cx = pcx; mm.cy = pcy;
    c.fillStyle = '#060912'; c.fillRect(0, 0, size, size);
    for (let i = 0; i < cells; i++)
      for (let j = 0; j < cells; j++) {
        const gx = pcx - half + i, gy = pcy - half + j;
        if (gx < 0 || gy < 0 || gx >= map.w || gy >= map.h) continue;
        c.fillStyle = MM_COL[map.cells[gx * map.h + gy]];
        c.fillRect(i * px, j * px, px, px);
      }
    const x0 = (pcx - half) * BS, y0 = (pcy - half) * BS, span = cells * BS;
    const team = (t, col, hideCaves) => {
      const list = t.grid.query(x0, y0, x0 + span, y0 + span, mm.scratch);
      c.fillStyle = col;
      for (let k = 0; k < list.length; k++) {
        const e = list[k];
        if (e === p || e.gone) continue;
        const ex = e.x + 5, ey = e.y + 5;
        if (ex < x0 || ey < y0 || ex >= x0 + span || ey >= y0 + span) continue;
        if (hideCaves && map.blockAt(ex, ey).cave && (Math.floor(ex / BS) !== pcx || Math.floor(ey / BS) !== pcy)) continue;
        const sx = Math.round((ex - x0) / BS * px), sy = Math.round((ey - y0) / BS * px);
        if (e instanceof S.Turret) c.fillRect(sx - 2, sy - 2, 5, 5); else c.fillRect(sx - 1, sy - 1, 3, 3);
      }
    };
    team(w.red, TEAM_TXT.red, true);
    team(w.blue, TEAM_TXT.blue, false);
    const mid = Math.round(((p.x + 5) - x0) / BS * px), midy = Math.round(((p.y + 5) - y0) / BS * px);
    c.beginPath(); c.arc(mid, midy, 3.5, 0, TAU);
    c.fillStyle = '#ffffff'; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = 1.5; c.stroke();
  }

  // Which map to show: 'near' (default), 'far' (zoomed out) or 'full' (dev only, whole map).
  function mapMode() {
    if (!S.Input.isDown('map')) return 'near';             // zoomed out only while the key is held
    if (devOn() && fullPx() >= 2) return 'full';
    return 'far';
  }
  function fullPx() { return Math.floor(Math.min((view.w - 40) / S.world.map.w, (view.h - 90) / S.world.map.h)); }
  function farPx() { return Math.max(3, Math.min(6, Math.floor((view.h - 204) / MM_FAR_CELLS))); }   // leaves room for the death log

  function minimap(w, p) {
    if (view.w < 520 || view.h < 430) return;           // no room next to the death log
    const mode = mapMode();
    if (mode === 'full') return;                        // drawn on top of everything, see fullMap
    const mm = mode === 'far' ? mmFar : mmNear;
    if (mode === 'far') sizeMM(mmFar, farPx());
    const now = performance.now();
    if (now - mm.at > MM_EVERY) { mm.at = now; paintMinimap(mm, w, p); }
    const W = mm.size + 16, H = mm.size + 34;
    const x = view.w - 10 - W, y = view.h - 10 - H;
    panel(x, y, W, H);
    ctx.font = 'bold 11px sans-serif'; ctx.textBaseline = 'middle';
    label(mode === 'far' ? 'Map (zoomed out)' : 'Map', x + 10, y + 13, '#fff');
    label(mm.cx + ', ' + mm.cy, x + W - 10, y + 13, GREY, 'right');
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x + 8, y + 26, mm.size, mm.size, 6); ctx.clip();
    ctx.drawImage(mm.cv, x + 8, y + 26);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x + 8, y + 26, mm.size, mm.size, 6); ctx.stroke();
    ctx.textAlign = 'left';
  }

  // Dev: the whole map, centred on screen. Terrain is cached; every dot is redrawn every frame.
  function fullMap(w, p) {
    const map = w.map, BS = S.BS, px = fullPx();
    if (full.px !== px) {                               // terrain never changes: paint once per size
      full.px = px;
      full.cv.width = map.w * px; full.cv.height = map.h * px;
      const c = full.cv.getContext('2d');
      for (let gx = 0; gx < map.w; gx++)
        for (let gy = 0; gy < map.h; gy++) {
          c.fillStyle = MM_COL[map.cells[gx * map.h + gy]];
          c.fillRect(gx * px, gy * px, px, px);
        }
    }
    const mw = map.w * px, mh = map.h * px, W = mw + 16, H = mh + 34;
    const x = Math.round((view.w - W) / 2), y = Math.round((view.h - H) / 2), ox = x + 8, oy = y + 26;
    panel(x, y, W, H);
    ctx.font = 'bold 11px sans-serif'; ctx.textBaseline = 'middle';
    label('Full map (dev)', x + 10, y + 13, '#ffd36b');
    label('red ' + w.red.members.length + '  blue ' + w.blue.members.length + '   release M to close', x + W - 10, y + 13, GREY, 'right');
    ctx.drawImage(full.cv, ox, oy);
    const k = px / BS, d = px >= 4 ? 3 : 2;
    const dots = (list, col) => {
      ctx.fillStyle = col;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e === p || e.gone) continue;
        const sx = Math.round(ox + (e.x + 5) * k), sy = Math.round(oy + (e.y + 5) * k);
        if (e instanceof S.Turret) ctx.fillRect(sx - 2, sy - 2, 5, 5); else ctx.fillRect(sx - 1, sy - 1, d, d);
      }
    };
    dots(w.red.members, TEAM_TXT.red);
    dots(w.blue.members, TEAM_TXT.blue);
    // what the camera sees right now
    const vw = view.w / S.ZOOM * k, vh = view.h / S.ZOOM * k;
    const px0 = ox + (p.x + 5) * k, py0 = oy + (p.y + 5) * k;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(px0 - vw / 2) + 0.5, Math.round(py0 - vh / 2) + 0.5, Math.round(vw), Math.round(vh));
    ctx.beginPath(); ctx.arc(px0, py0, 3.5, 0, TAU);
    ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left';
  }

  S.deathLog = deathLog;
  S.hud = {
    showStats: false,      // keeps the upgrade list open with no points to spend
    draw(w, p) {
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = 'bold 11px sans-serif';
      stats(w, p);
      bottomLeft(w, p);
      hotbar(p);
      S.pickupNote.draw();
      S.topNote.draw();
      minimap(w, p);
      deathLog.draw();
      if (mapMode() === 'full') fullMap(w, p);
      // back to the defaults the rest of the game assumes
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = '10px sans-serif'; ctx.globalAlpha = 1;
    },
  };
})(Skizzle);
