'use strict';

// Screens and the screen stack. Each screen has enter, exit, update, draw, onKey, onClick.
// Pause, inventory and crafting are pushed on top of the game screen.
(function (S) {
  const g = S.gfx;
  const view = g.view;
  const Input = S.Input;
  const BS = S.BS;
  const BG = 'rgb(225,225,255)';
  const BTN = 'rgb(200,200,200)';
  const BTN_HOVER = 'rgb(250,225,225)';

  class Screen {
    enter() {}
    exit() {}
    update() {}
    draw(g) {}
    onKey(key, repeat) {}
    onClick(x, y) {}
    onWheel(dir) {}
  }

  const Screens = {
    stack: [],
    top() { return this.stack[this.stack.length - 1]; },
    push(s) { this.stack.push(s); s.enter(); },
    pop() { const s = this.stack.pop(); if (s) s.exit(); },
    set(s) { while (this.stack.length) this.pop(); this.push(s); },

    tick() {
      Input.tick();
      for (const e of Input.events) this.top().onKey(e.key, e.repeat);
      for (const c of Input.takeClicks()) this.top().onClick(c.x, c.y);
      const wheel = Input.takeWheel();
      if (wheel) this.top().onWheel(wheel);
      this.top().update();
    },
    draw() { this.top().draw(g); },
  };

  // ----- buttons -----
  // { x, y, w, h, label, tx (text x offset), act }
  function btn(x, y, w, h, label, act, tx = 10) { return { x, y, w, h, label, act, tx }; }
  function drawButtons(list) {
    for (const b of list) {
      g.color(Input.mouseOver(b.x, b.y, b.w, b.h) ? BTN_HOVER : BTN);
      g.rect(b.x, b.y, b.w, b.h);
      g.color('black');
      g.text(b.label, b.x + b.tx, b.y + 10);
    }
  }
  function clickButtons(list, x, y) {
    for (const b of list)
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { b.act(); return true; }
    return false;
  }

  // Dark panel used by the controls and dev screens.
  function darkBox(b, hot, active) {
    g.color(active ? 'rgb(255,211,107)' : hot ? 'rgb(90,230,90)' : 'rgba(255,255,255,0.3)');
    g.rect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
    g.color(active ? 'rgb(60,50,20)' : hot ? 'rgb(20,60,30)' : 'rgb(20,28,48)');
    g.rect(b.x, b.y, b.w, b.h);
  }

  // Draws blocks, entities and cave blackout for the current view. Caves are black
  // unless (cellX, cellY) is that cave cell.
  function drawWorld(g, w, cellX, cellY) {
    const map = w.map;
    g.color('white');
    g.rect(0, 0, view.w, view.h);
    const x0 = Math.max(0, Math.floor(-view.ox / BS)), x1 = Math.min(map.w - 1, Math.floor((view.w - view.ox) / BS));
    const y0 = Math.max(0, Math.floor(-view.oy / BS)), y1 = Math.min(map.h - 1, Math.floor((view.h - view.oy) / BS));
    const day = w.isDay();
    // Ground and walls are drawn per 250 px block from cached textures (tiles.js).
    const BL = S.BLOCK, F = S.FINE;
    const fx0 = Math.max(0, Math.floor(-view.ox / BL)), fx1 = Math.min(map.w * F - 1, Math.floor((view.w - view.ox) / BL));
    const fy0 = Math.max(0, Math.floor(-view.oy / BL)), fy1 = Math.min(map.h * F - 1, Math.floor((view.h - view.oy) / BL));
    for (let fx = fx0; fx <= fx1; fx++)
      for (let fy = fy0; fy <= fy1; fy++) {
        const b = S.BLOCKS[map.cells[Math.floor(fx / F) * map.h + Math.floor(fy / F)]];
        const sx = fx * BL + view.ox, sy = fy * BL + view.oy;
        S.tiles.draw(g.ctx, map, fx, fy, sx, sy, day, b);   // textured tile + edge shading (tiles.js)
      }
    for (const e of w.entities) if (e.flat) e.draw(g, view);       // traps lie on the ground, under the tanks
    for (const e of w.entities) if (!e.flat) e.draw(g, view);
    g.color('black');
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        if (S.BLOCKS[map.cells[x * map.h + y]].cave && !(x === cellX && y === cellY))
          g.rect(x * BS + view.ox, y * BS + view.oy, BS, BS);
  }

  // ---------- Title ----------
  // 5x7 pixel letters for the logo, drawn as solid blocks like the rest of the game.
  const GLYPHS = {
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
    Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  };
  const LOGO = 'SKIZZLE';

  function drawLogo(cx, top, scale, t) {
    const cols = LOGO.length * 6 - 1;
    const left = Math.round(cx - cols * scale / 2);
    for (let li = 0; li < LOGO.length; li++) {
      const rows = GLYPHS[LOGO[li]];
      const bob = Math.round(Math.sin(t / 400 + li * 0.6) * scale * 0.4);   // gentle wave
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++) {
          if (rows[r][c] !== '#') continue;
          const x = left + (li * 6 + c) * scale, y = top + r * scale + bob;
          g.color('rgb(0,40,20)');
          g.rect(x + scale * 0.5, y + scale * 0.5, scale, scale);   // shadow
          g.color(r < 3 ? 'rgb(90,230,90)' : 'rgb(0,190,0)');        // lighter top half
          g.rect(x, y, scale, scale);
        }
    }
  }

  class TitleScreen extends Screen {
    layout() {
      const cx = view.w / 2;
      const scale = Math.max(3, Math.min(10, Math.floor(view.w * 0.8 / 41)));
      const logoTop = Math.max(30, Math.round(view.h * 0.5 - 7 * scale - 120));
      const bw = 220, bh = 38, gap = 12;
      const top = logoTop + 7 * scale + 90;
      const mk = (i, label, act) => btn(cx - bw / 2, top + i * (bh + gap), bw, bh, label, act);
      return {
        cx, scale, logoTop,
        buttons: [
          mk(0, 'Play', () => Screens.set(S.screens.game)),
          mk(1, 'Tutorial', () => Screens.push(S.screens.tutorial)),
          mk(2, 'Controls', () => Screens.push(S.screens.controls)),
          mk(3, 'Reset Save', () => Screens.push(S.screens.reset)),
        ],
      };
    }

    draw(g) {
      const t = performance.now(), L = this.layout(), ctx = g.ctx, w = S.world;

      // The whole map, zoomed out and drifting slowly behind a dark tint
      const map = w.map;
      const cell = Math.max(view.w / map.w, view.h / map.h) * 1.15;
      const ox = (view.w - cell * map.w) / 2 + Math.sin(t * 0.00006) * (cell * map.w - view.w) / 2;
      const oy = (view.h - cell * map.h) / 2 + Math.sin(t * 0.00008 + 1) * (cell * map.h - view.h) / 2;
      const day = w.isDay();
      const size = Math.ceil(cell);
      for (let x = 0; x < map.w; x++)
        for (let y = 0; y < map.h; y++) {
          const blk = S.BLOCKS[map.cells[x * map.h + y]];
          g.color(blk.cave ? 'black' : !day && blk.nightColor ? blk.nightColor : blk.color);
          g.rect(Math.floor(ox + x * cell), Math.floor(oy + y * cell), size, size);
        }
      const dot = (m, c) => { g.color(c); g.rect(ox + m.x / BS * cell, oy + m.y / BS * cell, 4, 4); };
      for (const m of w.blue.members) dot(m, 'rgb(90,130,255)');
      for (const m of w.red.members) dot(m, 'rgb(255,90,90)');
      g.color('rgba(8,14,30,0.72)');
      g.rect(0, 0, view.w, view.h);

      drawLogo(L.cx, L.logoTop, L.scale, t);

      ctx.textAlign = 'center';
      ctx.font = '14px monospace';
      g.color('rgb(200,215,230)');
      g.text('survive the night. build a base. win the war.', L.cx, L.logoTop + 7 * L.scale + 48);

      ctx.font = '16px monospace';
      for (const b of L.buttons) {
        const hover = Input.mouseOver(b.x, b.y, b.w, b.h);
        g.color(hover ? 'rgb(90,230,90)' : 'rgba(255,255,255,0.35)');
        g.rect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);                 // border
        g.color(hover ? 'rgb(20,60,30)' : 'rgb(20,28,48)');
        g.rect(b.x, b.y, b.w, b.h);
        g.color(hover ? 'rgb(235,255,235)' : 'rgb(215,225,240)');
        g.text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 5);
      }

      ctx.font = '11px monospace';
      g.color('rgba(200,215,230,0.7)');
      g.text('Press Enter to play', L.cx, view.h - 16);
      ctx.textAlign = 'left';
      ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) { if (key === 'enter' && !repeat) Screens.set(S.screens.game); }
    onClick(x, y) { clickButtons(this.layout().buttons, x, y); }
  }

  // ---------- Controls ----------
  // Click an action, press a key to bind it. A key already used elsewhere is swapped.
  class ControlsScreen extends Screen {
    enter() { this.listen = null; this.note = ''; }
    exit() { this.listen = null; Input.capture = false; }

    layout() {
      const n = S.ACTIONS.length, W = Math.min(420, view.w - 40), x = view.w / 2 - W / 2;
      const rowH = Math.max(22, Math.min(32, Math.floor((view.h - 260) / (n + 1)))), gap = 5;
      let y = 84;
      const rows = S.ACTIONS.map((a, i) => ({ id: a.id, label: a.label, x, y: y + i * (rowH + gap), w: W, h: rowH }));
      y += n * (rowH + gap) + 4;
      const invert = { x, y, w: W, h: rowH };
      y += rowH + 14;
      const infoY = y;
      y += 4 * 16 + 8;
      const bw = (W - 10) / 2;
      const buttons = [
        { x, y, w: bw, h: 32, label: 'Reset to Defaults', act: () => { Input.resetBinds(); this.listen = null; Input.capture = false; this.note = 'Controls reset'; } },
        { x: x + bw + 10, y, w: bw, h: 32, label: 'Back', act: () => Screens.pop() },
      ];
      return { rows, invert, infoY, buttons, W, x };
    }

    startListen(id) { this.listen = id; Input.capture = true; this.note = ''; }
    stopListen() { this.listen = null; Input.capture = false; }

    draw(g) {
      const ctx = g.ctx, L = this.layout(), cx = view.w / 2;
      g.color('rgb(8,14,30)');
      g.rect(0, 0, view.w, view.h);
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'center';
      ctx.font = 'bold 22px monospace';
      g.color('rgb(90,230,90)');
      g.text('Controls', cx, 34);
      ctx.font = '12px monospace';
      g.color('rgb(200,215,230)');
      g.text(this.listen ? 'Press a key to bind (Esc to cancel)' : 'Click an action, then press a key', cx, 58);
      g.color('rgb(255,211,107)');
      g.text(this.note, cx, 74);

      const box = darkBox;

      ctx.font = '13px monospace';
      for (const r of L.rows) {
        const hot = Input.mouseOver(r.x, r.y, r.w, r.h), active = this.listen === r.id;
        box(r, hot, active);
        ctx.textAlign = 'left';
        g.color('rgb(215,225,240)');
        g.text(r.label, r.x + 12, r.y + r.h / 2);
        const kw = 116, kh = r.h - 8, kx = r.x + r.w - kw - 6, ky = r.y + 4;
        g.color(active ? 'rgb(255,211,107)' : 'rgb(45,58,90)');
        g.rect(kx, ky, kw, kh);
        ctx.textAlign = 'center';
        g.color(active ? 'rgb(30,20,0)' : 'rgb(235,245,255)');
        g.text(active ? 'press key…' : Input.keyName(Input.key(r.id)), kx + kw / 2, ky + kh / 2);
      }

      const iv = L.invert;
      box(iv, Input.mouseOver(iv.x, iv.y, iv.w, iv.h), false);
      ctx.textAlign = 'left';
      g.color('rgb(215,225,240)');
      g.text('Invert Scroll Wheel (hotbar)', iv.x + 12, iv.y + iv.h / 2);
      ctx.textAlign = 'right';
      g.color(Input.invertScroll ? 'rgb(90,230,90)' : 'rgb(160,170,190)');
      g.text(Input.invertScroll ? 'On' : 'Off', iv.x + iv.w - 12, iv.y + iv.h / 2);

      ctx.font = '12px monospace';
      ctx.textAlign = 'center';
      g.color('rgba(200,215,230,0.7)');
      const info = ['Mouse click / hold: Fire', 'Scroll wheel: Select hotbar slot', '0-9: Spend upgrade points', 'Escape: Pause / Back'];
      info.forEach((t, i) => g.text(t, cx, L.infoY + i * 16));

      ctx.font = '14px monospace';
      for (const b of L.buttons) {
        box(b, Input.mouseOver(b.x, b.y, b.w, b.h), false);
        g.color('rgb(235,245,255)');
        g.text(b.label, b.x + b.w / 2, b.y + b.h / 2);
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) {
      if (repeat) return;
      if (!this.listen) { if (key === 'escape') Screens.pop(); return; }
      if (key === 'escape') { this.stopListen(); return; }
      const id = this.listen, old = Input.key(id);
      const res = Input.setBind(id, key);
      if (!res.ok) { this.note = 'Esc and 0-9 are reserved'; return; }   // keep listening
      this.stopListen();
      if (res.swapped) {
        const other = S.ACTIONS.find(a => a.id === res.swapped).label;
        this.note = other + ' now uses ' + Input.keyName(old);
      } else this.note = '';
    }

    onClick(x, y) {
      const L = this.layout();
      const row = L.rows.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      if (row) { if (this.listen === row.id) this.stopListen(); else this.startListen(row.id); return; }
      this.stopListen();
      const iv = L.invert;
      if (x >= iv.x && x <= iv.x + iv.w && y >= iv.y && y <= iv.y + iv.h) {
        Input.invertScroll = !Input.invertScroll;
        Input.saveBinds();
        return;
      }
      clickButtons(L.buttons, x, y);
    }
  }

  // ---------- Reset confirm ----------
  // Opened from the title screen. Shows what is in the save, what a wipe erases and what it keeps.
  // "Keep my save" is the default (Esc / Enter); only the red button wipes.
  class ResetScreen extends Screen {
    enter() { this.info = S.Save.peek(); }

    layout() {
      const has = !!this.info;
      const pw = Math.min(480, view.w - 40), ph = has ? 350 : 190;
      const px = Math.round((view.w - pw) / 2), py = Math.max(20, Math.round((view.h - ph) / 2));
      const bh = 40, gap = 12, by = py + ph - 44 - bh, inner = pw - 40;
      const keep = { x: px + 20, y: by, w: has ? Math.floor((inner - gap) / 2) : inner, h: bh, label: has ? 'Keep my save' : 'Back', act: () => Screens.pop() };
      const buttons = [keep];
      if (has) buttons.push({ x: keep.x + keep.w + gap, y: by, w: inner - keep.w - gap, h: bh, label: 'Wipe save', danger: true, act: () => { S.Save.clear(); location.reload(); } });
      return { has, px, py, pw, ph, by, bh, buttons, cx: px + pw / 2 };
    }

    draw(g) {
      const ctx = g.ctx, L = this.layout();
      S.screens.title.draw(g);                          // the title (map and logo) behind the dialog
      g.color('rgba(8,14,30,0.82)');
      g.rect(0, 0, view.w, view.h);

      const RED = 'rgb(255,120,110)', GREEN = 'rgb(90,230,90)';
      g.color(L.has ? 'rgba(255,110,100,0.8)' : 'rgba(255,255,255,0.3)');
      g.rect(L.px - 2, L.py - 2, L.pw + 4, L.ph + 4);
      g.color('rgb(14,20,38)');
      g.rect(L.px, L.py, L.pw, L.ph);

      ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.font = 'bold 26px monospace';
      g.color(L.has ? RED : 'rgb(215,225,240)');
      g.text(L.has ? 'Reset Save?' : 'No Saved Game', L.cx, L.py + 38);

      ctx.font = '13px monospace';
      g.color('rgb(200,215,230)');
      if (!L.has) {
        g.text('There is nothing to erase yet.', L.cx, L.py + 78);
        g.text('Your progress is saved when you quit to the title.', L.cx, L.py + 98);
      } else {
        g.text('This permanently erases your saved game.', L.cx, L.py + 68);
        const i = this.info, pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
        g.color('rgb(255,211,107)');
        g.text(pl(i.kills, 'kill') + '  ·  ' + pl(i.placed, 'placed building') + '  ·  ' + pl(i.items, 'item'), L.cx, L.py + 92);

        g.color('rgba(255,255,255,0.18)');
        g.rect(L.px + 20, L.py + 108, L.pw - 40, 1);

        ctx.textAlign = 'left';
        const row = (n, color, text, head) => {
          const y = L.py + 128 + n * 20;
          if (head) { ctx.font = 'bold 12px monospace'; g.color(color); g.text(text, L.px + 24, y); return; }
          ctx.font = '13px monospace';
          g.color(color); g.rect(L.px + 28, y - 3, 6, 6);
          g.color('rgb(215,225,240)'); g.text(text, L.px + 44, y);
        };
        row(0, RED, 'ERASES', true);
        ['Inventory and gear', 'Upgrades and kills', 'Placed buildings', 'Bot upgrades'].forEach((t, n) => row(1 + n, RED, t));
        row(5, GREEN, 'KEEPS', true);
        row(6, GREEN, 'Your controls (key bindings)');
      }

      ctx.textAlign = 'center'; ctx.font = '16px monospace';
      for (const b of L.buttons) {
        const hot = Input.mouseOver(b.x, b.y, b.w, b.h);
        const edge = b.danger ? (hot ? RED : 'rgba(255,110,100,0.55)') : (hot ? GREEN : 'rgba(255,255,255,0.35)');
        g.color(edge); g.rect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        g.color(hot ? (b.danger ? 'rgb(80,24,24)' : 'rgb(20,60,30)') : 'rgb(20,28,48)'); g.rect(b.x, b.y, b.w, b.h);
        g.color(hot ? (b.danger ? 'rgb(255,225,220)' : 'rgb(235,255,235)') : 'rgb(215,225,240)');
        g.text(b.label, b.x + b.w / 2, b.y + b.h / 2);
      }

      ctx.font = '11px monospace';
      g.color('rgba(200,215,230,0.7)');
      g.text(L.has ? 'Esc keeps your save' : 'Esc to go back', L.cx, L.by + L.bh + 18);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) { if (!repeat && (key === 'escape' || key === 'enter')) Screens.pop(); }
    onClick(x, y) { clickButtons(this.layout().buttons, x, y); }
  }

  // ---------- Pause ----------
  // Drawn over a dimmed, frozen copy of the game. Dev Menu only appears while dev mode is on.
  class PauseScreen extends Screen {
    layout() {
      const cx = view.w / 2, bw = 240, bh = 40, gap = 12;
      const list = [
        { label: 'Resume', act: () => Screens.pop() },
        { label: 'Controls', act: () => Screens.push(S.screens.controls) },
      ];
      if (S.dev.enabled) list.push({ label: 'Dev Menu', dev: true, act: () => Screens.push(S.screens.dev) });
      list.push({ label: 'Quit to Title', act: () => { S.Save.write(S.world); Screens.set(S.screens.title); } });
      const total = list.length * bh + (list.length - 1) * gap;
      const top = Math.max(110, Math.round(view.h / 2 - total / 2 + 20));
      list.forEach((b, i) => Object.assign(b, { x: cx - bw / 2, y: top + i * (bh + gap), w: bw, h: bh }));
      return { buttons: list, top, cx };
    }

    draw(g) {
      const ctx = g.ctx, L = this.layout();
      S.screens.game.draw(g);                       // the frozen game behind the menu
      g.color('rgba(8,14,30,0.72)');
      g.rect(0, 0, view.w, view.h);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 32px monospace';
      g.color('rgb(90,230,90)');
      g.text('Paused', L.cx, L.top - 62);
      ctx.font = '12px monospace';
      g.color('rgb(200,215,230)');
      g.text('Press Esc to resume', L.cx, L.top - 30);

      ctx.font = '16px monospace';
      for (const b of L.buttons) {
        const hot = Input.mouseOver(b.x, b.y, b.w, b.h);
        g.color(hot ? 'rgb(90,230,90)' : b.dev ? 'rgba(255,211,107,0.7)' : 'rgba(255,255,255,0.35)');
        g.rect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        g.color(hot ? 'rgb(20,60,30)' : 'rgb(20,28,48)');
        g.rect(b.x, b.y, b.w, b.h);
        g.color(hot ? 'rgb(235,255,235)' : b.dev ? 'rgb(255,226,150)' : 'rgb(215,225,240)');
        g.text(b.label, b.x + b.w / 2, b.y + b.h / 2);
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) { if (key === 'escape' && !repeat) Screens.pop(); }
    onClick(x, y) { clickButtons(this.layout().buttons, x, y); }
  }

  // ---------- Inventory + Crafting ----------
  // One screen: the 36-slot backpack on one side (click two slots to swap), recipes on the other.
  // The first row is the hotbar. Wide windows put them side by side, narrow ones stack them.
  const SLOT = 40, SGAP = 4, COLS = 10;
  const GRID_W = COLS * SLOT + (COLS - 1) * SGAP;
  const HOT_GAP = 26;                       // extra space under the hotbar row (holds the BACKPACK label)
  const CRAFT_W = 300;

  class InventoryScreen extends Screen {
    enter() { this.held = null; this.from = -1; this.dragging = false; this.recipe = 0; this.scroll = 0; this.note = ''; this.noteGood = false; }
    exit() {
      // Anything still on the cursor goes back into the backpack.
      if (this.held) { S.world.player.inv.add(this.held.item, this.held.count); this.held = null; }
    }

    // Minecraft-style: clicking a stack picks it up onto the cursor; clicking a slot with a stack
    // on the cursor drops it (empty slot: place, same item: merge, other item: swap).
    clickSlot(i) {
      const inv = S.world.player.inv, slot = inv.slots[i];
      if (!this.held) {
        if (slot.count <= 0) return;
        this.held = { item: slot.item, count: slot.count };
        this.from = i;
        this.dragging = true;               // releasing the button over another slot drops it there
        slot.item = S.ITEMS.none; slot.count = 0;
        return;
      }
      if (slot.count <= 0) { slot.item = this.held.item; slot.count = this.held.count; this.held = null; }
      else if (slot.item === this.held.item) { slot.count += this.held.count; this.held = null; }
      else {
        const t = { item: slot.item, count: slot.count };
        slot.item = this.held.item; slot.count = this.held.count;
        this.held = t;
        this.from = i;
      }
    }

    update() {
      // Drag support: press on a stack, move, release over a slot to drop it there.
      if (!this.dragging || Input.mouse.down) return;
      this.dragging = false;
      if (!this.held) return;
      const i = this.slotAt(Input.mouse.x, Input.mouse.y);
      if (i < 0) { this.putBack(); }
      else if (i !== this.from) this.clickSlot(i);   // released on the origin slot: stays on the cursor (click mode)
    }

    // Return the held stack to the slot it came from (or anywhere with room).
    putBack() {
      const inv = S.world.player.inv, h = this.held;
      if (!h) return;
      const slot = inv.slots[this.from];
      if (slot && slot.count <= 0) { slot.item = h.item; slot.count = h.count; }
      else inv.add(h.item, h.count);
      this.held = null;
    }

    layout() {
      const wide = view.w >= GRID_W + CRAFT_W + 24 + 40;
      const totalW = wide ? GRID_W + 24 + CRAFT_W : GRID_W;
      const left = Math.round(view.w / 2 - totalW / 2);
      const top = 110;
      const nSlots = S.world.player.inv.slots.length, ROWS = Math.ceil(nSlots / COLS);     // a backpack adds slots
      const gridH = ROWS * SLOT + (ROWS - 1) * SGAP + HOT_GAP;
      const slots = [];
      for (let i = 0; i < nSlots; i++) {
        const r = Math.floor(i / COLS), c = i % COLS;
        slots.push({ x: left + c * (SLOT + SGAP), y: top + r * (SLOT + SGAP) + (r > 0 ? HOT_GAP : 0), w: SLOT, h: SLOT });
      }
      const cx = wide ? left + GRID_W + 24 : left;
      const craftTop = wide ? top : top + gridH + 36;
      const listH = Math.max(90, view.h - 34 - craftTop);          // the recipe list scrolls inside this window
      let cy = craftTop;
      const cards = S.RECIPES.map((r, i) => {
        const h = 52 + Math.ceil(r.ing.length / 2) * 15;
        const card = { x: cx, y: cy, w: wide ? CRAFT_W : GRID_W, h, i, recipe: r };
        cy += h + 8;
        return card;
      });
      const maxScroll = Math.max(0, cy - craftTop - listH);
      this.scroll = Math.max(0, Math.min(this.scroll || 0, maxScroll));
      for (const card of cards) {
        card.y -= this.scroll;
        card.btn = { x: card.x + card.w - 82, y: card.y + 12, w: 72, h: 28 };
        card.shown = card.y + card.h > craftTop && card.y < craftTop + listH;
      }
      const clip = { x: cx - 4, y: craftTop, w: (wide ? CRAFT_W : GRID_W) + 8, h: listH };
      return { left, top, totalW, wide, slots, cards, clip, maxScroll, craftX: cx, craftTop, bottom: Math.max(cy, top + gridH) };
    }

    slotAt(x, y) {
      const L = this.layout();
      return L.slots.findIndex(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
    }

    canCraft(r) { return r.ing.every(([item, n]) => S.world.player.inv.has(item, n)); }

    craft(r) {
      const inv = S.world.player.inv, name = r.product[0].name;
      if (inv.craft(r)) { this.note = 'Crafted ' + name; this.noteGood = true; }
      else { this.note = this.canCraft(r) ? 'Inventory full' : 'Missing ingredients for ' + name; this.noteGood = false; }
    }

    draw(g) {
      const ctx = g.ctx, inv = S.world.player.inv, L = this.layout(), cx = view.w / 2;
      g.color('rgb(8,14,30)');
      g.rect(0, 0, view.w, view.h);
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'center';
      ctx.font = 'bold 22px monospace';
      g.color('rgb(90,230,90)');
      g.text('Inventory', cx, 34);
      ctx.font = '12px monospace';
      g.color('rgb(200,215,230)');
      g.text('Click a stack to pick it up, click a slot to drop it', cx, 58);
      g.color(this.noteGood ? 'rgb(90,230,90)' : 'rgb(255,211,107)');
      g.text(this.note, cx, 76);

      // section labels
      ctx.textAlign = 'left';
      ctx.font = 'bold 12px monospace';
      g.color('rgb(160,175,200)');
      g.text('HOTBAR', L.left, L.top - 12);
      g.text('BACKPACK', L.left, L.top + SLOT + (SGAP + HOT_GAP) / 2);
      g.text('CRAFTING', L.craftX, L.craftTop - 12);

      // slots
      const hov = this.slotAt(Input.mouse.x, Input.mouse.y);
      ctx.font = 'bold 11px monospace';
      for (let i = 0; i < inv.slots.length; i++) {
        const s = L.slots[i], slot = inv.slots[i];
        const active = false, hot = i === hov, isHotbar = i < S.HOTBAR_SIZE;
        darkBox(s, hot && !active, active);
        if (isHotbar && !active && !hot) { g.color('rgb(30,40,70)'); g.rect(s.x, s.y, s.w, s.h); }
        if (i === inv.hotbar) { g.color('rgb(150,60,230)'); g.outline(s.x + 1, s.y + 1, s.w - 2, s.h - 2); }
        g.icon(slot.item, s.x + 4, s.y + 4);
        if (slot.count > 0) {
          ctx.textAlign = 'right';
          g.color('rgb(235,245,255)');
          g.text(String(slot.count), s.x + s.w - 4, s.y + s.h - 8);
        }
      }

      // recipes (a scrolling list clipped to its window)
      ctx.save();
      ctx.beginPath(); ctx.rect(L.clip.x, L.clip.y, L.clip.w, L.clip.h); ctx.clip();
      const mouseIn = Input.mouseOver(L.clip.x, L.clip.y, L.clip.w, L.clip.h);
      for (const c of L.cards) {
        if (!c.shown) continue;
        const r = c.recipe, ok = this.canCraft(r), chosen = c.i === this.recipe;
        const hotCard = mouseIn && Input.mouseOver(c.x, c.y, c.w, c.h);
        darkBox(c, hotCard && !chosen, chosen);
        g.icon(r.product[0], c.x + 8, c.y + 8);
        ctx.textAlign = 'left';
        ctx.font = 'bold 14px monospace';
        g.color('rgb(235,245,255)');
        g.text((r.product[1] > 1 ? r.product[1] + 'x ' : '') + r.product[0].name, c.x + 48, c.y + 28);

        const b = c.btn, bh = mouseIn && Input.mouseOver(b.x, b.y, b.w, b.h);
        g.color(ok ? (bh ? 'rgb(90,230,90)' : 'rgb(0,190,0)') : 'rgba(255,255,255,0.15)');
        g.rect(b.x, b.y, b.w, b.h);
        ctx.textAlign = 'center';
        ctx.font = 'bold 13px monospace';
        g.color(ok ? 'rgb(8,30,12)' : 'rgb(120,135,160)');
        g.text('Craft', b.x + b.w / 2, b.y + b.h / 2);

        ctx.textAlign = 'left';
        ctx.font = '12px monospace';
        r.ing.forEach(([item, n], k) => {          // two per line: have/need name
          const have = inv.count(item);
          g.color(have >= n ? 'rgb(120,235,120)' : 'rgb(255,120,120)');
          g.text(have + '/' + n + ' ' + item.name, c.x + 14 + (k % 2) * c.w / 2, c.y + 56 + Math.floor(k / 2) * 15);
        });
        if (r.product[0].hint) {                       // tools: what they do (shown under the name)
          ctx.font = '10px monospace'; g.color('rgb(160,175,200)');
          g.text(r.product[0].hint, c.x + 48, c.y + 42);
        }
      }
      ctx.restore();
      if (L.maxScroll > 0) {                           // scroll bar
        const k = L.clip.h / (L.clip.h + L.maxScroll), bx = L.clip.x + L.clip.w - 3;
        g.color('rgba(255,255,255,0.12)'); g.rect(bx, L.clip.y, 3, L.clip.h);
        g.color('rgba(255,255,255,0.45)'); g.rect(bx, L.clip.y + (this.scroll / L.maxScroll) * L.clip.h * (1 - k), 3, L.clip.h * k);
      }

      // tooltip
      if (!this.held && hov >= 0 && inv.slots[hov].count > 0) {
        const m = Input.mouse, item = inv.slots[hov].item, name = item.name, eff = S.itemEffect(item) || [];
        ctx.font = '12px monospace';
        ctx.textAlign = 'left';
        const tw = Math.ceil(Math.max(ctx.measureText(name).width, ...eff.map(l => ctx.measureText(l).width))) + 20;
        const th = 24 + eff.length * 16;
        const tx = Math.min(m.x + 14, view.w - tw - 4), ty = Math.min(m.y + 16, view.h - th - 4);
        darkBox({ x: tx, y: ty, w: tw, h: th }, false, false);
        g.color('rgb(235,245,255)');
        g.text(name, tx + 10, ty + 12);
        g.color('rgb(120,235,120)');
        eff.forEach((l, i) => g.text(l, tx + 10, ty + 29 + i * 16));
      }

      if (this.held) {
        const m = Input.mouse, hx = m.x - 16, hy = m.y - 16;
        g.icon(this.held.item, hx, hy);
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'right';
        g.color('rgb(0,0,0)');
        g.text(String(this.held.count), hx + 33, hy + 25);
        g.color('rgb(235,245,255)');
        g.text(String(this.held.count), hx + 32, hy + 24);
      }

      ctx.textAlign = 'center';
      ctx.font = '12px monospace';
      g.color('rgba(200,215,230,0.7)');
      g.text('Enter: craft selected    ' + Input.keyName(Input.key('inventory')) + ' / Esc: close', cx, view.h - 18);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '10px sans-serif';
    }

    // Wheel over the recipe list scrolls it.
    onWheel(n) { this.scroll += n * 60; }

    onKey(key, repeat) {
      if (repeat) return;
      if (key === Input.key('inventory') || key === 'escape') Screens.pop();
      else if (key === 'enter') this.craft(S.RECIPES[this.recipe]);
    }

    onClick(x, y) {
      const L = this.layout(), inside = (b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      for (const c of L.cards) {
        if (!c.shown || !inside(c) || !inside(L.clip)) continue;
        this.recipe = c.i;
        if (inside(c.btn)) this.craft(c.recipe);
        return;
      }
      const i = this.slotAt(x, y);
      if (i >= 0) this.clickSlot(i);
    }
  }

  // ---------- Chest ----------
  // Opened with E next to a placed Chest (GameScreen.use). The chest's slots on top, your backpack below;
  // click a stack to pick it up and a slot to drop it (same rules as the inventory), or Shift+click a stack
  // to send it straight to the other side. Whatever is still on the cursor goes back when it closes.
  class ChestScreen extends Screen {
    open(chest) { this.chest = chest; return this; }
    enter() { this.held = null; this.from = null; this.dragging = false; }
    exit() {
      const h = this.held;
      if (!h) return;
      const mine = S.world.player.inv, back = this.from ? this.from.inv : mine;
      if (!back.add(h.item, h.count)) { if (!mine.add(h.item, h.count)) this.chest.inv.add(h.item, h.count); }
      this.held = null;
    }

    layout() {
      const pack = S.world.player.inv, chest = this.chest.inv;
      const rowsC = Math.ceil(chest.slots.length / COLS), rowsP = Math.ceil(pack.slots.length / COLS);
      const sz = Math.max(30, Math.min(SLOT, Math.floor((view.h - 190) / (rowsC + rowsP)) - SGAP));
      const gw = COLS * sz + (COLS - 1) * SGAP, left = Math.round(view.w / 2 - gw / 2);
      const topC = 96, topP = topC + rowsC * (sz + SGAP) + 40;
      const make = (inv, top) => inv.slots.map((_, i) => ({
        x: left + (i % COLS) * (sz + SGAP), y: top + Math.floor(i / COLS) * (sz + SGAP), w: sz, h: sz, inv, i,
      }));
      return { sz, left, gw, topC, topP, slots: make(chest, topC).concat(make(pack, topP)) };
    }
    slotAt(x, y) {
      return this.layout().slots.find(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) || null;
    }

    clickSlot(ref) {
      const slot = ref.inv.slots[ref.i];
      if (!this.held) {
        if (slot.count <= 0) return;
        if (Input.shift) {                            // quick move to the other side
          const other = ref.inv === this.chest.inv ? S.world.player.inv : this.chest.inv;
          if (other.add(slot.item, slot.count)) { slot.item = S.ITEMS.none; slot.count = 0; }
          return;
        }
        this.held = { item: slot.item, count: slot.count };
        this.from = ref;
        this.dragging = true;
        slot.item = S.ITEMS.none; slot.count = 0;
        return;
      }
      if (slot.count <= 0) { slot.item = this.held.item; slot.count = this.held.count; this.held = null; }
      else if (slot.item === this.held.item) { slot.count += this.held.count; this.held = null; }
      else {
        const t = { item: slot.item, count: slot.count };
        slot.item = this.held.item; slot.count = this.held.count;
        this.held = t;
        this.from = ref;
      }
    }

    update() {
      if (!this.dragging || Input.mouse.down) return;
      this.dragging = false;
      if (!this.held) return;
      const ref = this.slotAt(Input.mouse.x, Input.mouse.y), h = this.held, f = this.from;
      if (ref && !(ref.inv === f.inv && ref.i === f.i)) this.clickSlot(ref);
      else if (!ref) {                                // dropped outside: back where it came from
        const slot = f.inv.slots[f.i];
        if (slot.count <= 0) { slot.item = h.item; slot.count = h.count; } else f.inv.add(h.item, h.count);
        this.held = null;
      }
    }

    draw(g) {
      const ctx = g.ctx, L = this.layout(), cx = view.w / 2, hov = this.slotAt(Input.mouse.x, Input.mouse.y);
      g.color('rgb(8,14,30)');
      g.rect(0, 0, view.w, view.h);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = 'bold 22px monospace';
      g.color('rgb(90,230,90)');
      g.text('Chest', cx, 34);
      ctx.font = '12px monospace';
      g.color('rgb(200,215,230)');
      g.text('Click a stack to pick it up, click a slot to drop it. Shift+click moves a stack across.', cx, 58);
      ctx.textAlign = 'left';
      ctx.font = 'bold 12px monospace';
      g.color('rgb(160,175,200)');
      g.text('CHEST', L.left, L.topC - 12);
      g.text('BACKPACK', L.left, L.topP - 12);
      ctx.font = 'bold 11px monospace';
      const inv = S.world.player.inv;
      for (const s of L.slots) {
        const slot = s.inv.slots[s.i], isHot = s.inv === inv && s.i < S.HOTBAR_SIZE, on = hov && hov.inv === s.inv && hov.i === s.i;
        darkBox(s, on, false);
        if (isHot && !on) { g.color('rgb(30,40,70)'); g.rect(s.x, s.y, s.w, s.h); }
        if (s.inv === inv && s.i === inv.hotbar) { g.color('rgb(150,60,230)'); g.outline(s.x + 1, s.y + 1, s.w - 2, s.h - 2); }
        g.icon(slot.item, s.x + Math.round((s.w - 32) / 2), s.y + Math.round((s.h - 32) / 2));
        if (slot.count > 0) {
          ctx.textAlign = 'right';
          g.color('rgb(235,245,255)');
          g.text(String(slot.count), s.x + s.w - 3, s.y + s.h - 7);
        }
      }
      if (!this.held && hov && hov.inv.slots[hov.i].count > 0) {
        const m = Input.mouse, name = hov.inv.slots[hov.i].item.name;
        ctx.font = '12px monospace';
        ctx.textAlign = 'left';
        const tw = Math.ceil(ctx.measureText(name).width) + 20;
        const tx = Math.min(m.x + 14, view.w - tw - 4), ty = m.y + 16;
        darkBox({ x: tx, y: ty, w: tw, h: 24 }, false, false);
        g.color('rgb(235,245,255)');
        g.text(name, tx + 10, ty + 12);
      }
      if (this.held) {
        const m = Input.mouse, hx = m.x - 16, hy = m.y - 16;
        g.icon(this.held.item, hx, hy);
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'right';
        g.color('rgb(0,0,0)');
        g.text(String(this.held.count), hx + 33, hy + 25);
        g.color('rgb(235,245,255)');
        g.text(String(this.held.count), hx + 32, hy + 24);
      }
      ctx.textAlign = 'center';
      ctx.font = '12px monospace';
      g.color('rgba(200,215,230,0.7)');
      g.text(Input.keyName(Input.key('use')) + ' / Esc: close', cx, view.h - 18);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) {
      if (repeat) return;
      if (key === 'escape' || key === Input.key('inventory') || key === Input.key('use')) Screens.pop();
    }
    onClick(x, y) { const ref = this.slotAt(x, y); if (ref) this.clickSlot(ref); }
  }

  // ---------- Dev menu ----------
  // Testing cheats. The Toggle Dev Menu key (game screen) turns this on; it adds a Dev Menu button
  // to the pause menu. Nothing here is saved, and turning dev mode off clears the toggles.
  // Cheats only change player state/inventory/time, never update logic.
  S.dev = { enabled: false, god: false, freeze: false, frozenAt: 0, botInfo: false };

  // God mode pins hp at max health by replacing the player's `hp` with a getter whose writes are
  // ignored, so damage code runs untouched but can never kill the player.
  function setGod(on) {
    const p = S.world.player;
    S.dev.god = on;
    if (on) {
      Object.defineProperty(p, 'hp', { configurable: true, enumerable: true, get() { return this.upgrades[1]; }, set() {} });
    } else {
      const hp = p.upgrades[1];
      delete p.hp;
      p.hp = hp;
    }
  }
  function setDev(on) {
    if (!on) { if (S.dev.god) setGod(false); S.dev.freeze = false; S.dev.botInfo = false; }
    S.dev.enabled = on;
  }

  class DevScreen extends Screen {
    enter() { this.note = ''; }

    items() {
      const w = S.world, p = w.player, I = S.ITEMS, d = S.dev;
      const give = (list) => {
        let missed = 0;
        for (const [item, n] of list) if (!p.inv.add(item, n)) missed++;
        return missed ? 'Inventory full: ' + missed + ' item type(s) not added' : 'Items added';
      };
      return [
        { label: '+1 Upgrade Point', act: () => { p.kills++; return 'Upgrade points: ' + p.kills; } },
        { label: '+10 Upgrade Points', act: () => { p.kills += 10; return 'Upgrade points: ' + p.kills; } },
        { label: 'Heal & Refill Stats', act: () => { p.hp = p.upgrades[1]; p.hunger = S.STAT_MAX; p.thirst = S.STAT_MAX; p.warmth = 5000; return 'Stats refilled'; } },
        { label: 'Give Crafting Materials', act: () => give([[I.wood, 100], [I.stick, 100], [I.stone, 100], [I.coal, 100]]) },
        { label: 'Give Buildables (walls x10, traps x10)', act: () => give([[I.campfire, 1], [I.teleportPad, 1], [I.turret, 1], [I.farm, 1], [I.well, 1], [I.wall, 10], [I.gate, 10], [I.spikeTrap, 10], [I.landmine, 10], [I.woodWall, 10], [I.goldWall, 10], [I.decoy, 3], [I.bed, 1], [I.beacon, 1], [I.stoneMine, 1], [I.sapling, 3]]) },
        { label: 'Give Hammer, Chest, Gold Turret, Boots, Backpack', act: () => give([[I.hammer, 1], [I.chest, 1], [I.goldTurret, 1], [I.boots, 1], [I.backpack, 1]]) },
        { label: 'Give All Tools (1 each)', act: () => give([[I.pickaxe, 1], [I.axe, 1], [I.hoe, 1], [I.bucket, 1], [I.fishingRod, 1], [I.goldPickaxe, 1], [I.goldAxe, 1], [I.goldHoe, 1], [I.goldBucket, 1], [I.goldFishingRod, 1]]) },
        { label: 'Give Food & Water (x50)', act: () => give([[I.berry, 50], [I.water, 50], [I.leaf, 50], [I.meat, 20]]) },
        { label: 'Give Cooking Kit (raw food, salt, torches)', act: () => give([[I.meat, 20], [I.fish, 10], [I.salt, 20], [I.leaf, 20], [I.stick, 20], [I.coal, 10], [I.campfire, 1], [I.bandage, 5], [I.torch, 3]]) },
        { label: 'God Mode: ' + (d.god ? 'On' : 'Off'), on: d.god, act: () => { setGod(!d.god); return 'God mode ' + (d.god ? 'on' : 'off'); } },
        { label: 'Freeze Time: ' + (d.freeze ? 'On' : 'Off'), on: d.freeze, act: () => { d.freeze = !d.freeze; d.frozenAt = w.time; return 'Time ' + (d.freeze ? 'frozen' : 'running'); } },
        { label: 'Bot Info Overlay: ' + (d.botInfo ? 'On' : 'Off'), on: d.botInfo, act: () => { d.botInfo = !d.botInfo; return 'Bot info ' + (d.botInfo ? 'on' : 'off'); } },
        { label: 'Bot Needs: ' + (S.BOT_NEEDS ? 'On' : 'Off'), on: S.BOT_NEEDS, act: () => { S.BOT_NEEDS = !S.BOT_NEEDS; return 'Bot needs ' + (S.BOT_NEEDS ? 'on' : 'off'); } },
        { label: 'Set Day', act: () => { w.time = 0; d.frozenAt = 0; return 'Daytime'; } },
        { label: 'Set Night', act: () => { w.time = S.DAY_END; d.frozenAt = S.DAY_END; return 'Night time'; } },
        { label: 'Teleport to Nearest Animal', act: () => {
            let best = null, bd = Infinity;
            for (const c of w.critters) if (!c.dead) { const d = S.dist(c, p); if (d < bd) { bd = d; best = c; } }
            if (!best) return 'No animals alive';
            p.setPos(best.x - 70, best.y); return 'Next to a ' + best.sp.name.toLowerCase();
          } },
        { label: 'Teleport to a Named Bot', act: () => {
            const vs = w.entities.filter(e => e.vip && !e.gone);
            if (!vs.length) return 'No named bots';
            d.vipI = ((d.vipI | 0) + 1) % vs.length;
            const b = vs[d.vipI]; p.setPos(b.x - 70, b.y); return 'Next to ' + b.name;
          } },
        { label: 'Teleport to Base', act: () => { p.team.spawn(p); return 'Teleported to a base'; } },
      ];
    }

    layout() {
      const items = this.items(), W = Math.min(360, view.w - 40), x = view.w / 2 - W / 2;
      const rowH = Math.max(22, Math.min(32, Math.floor((view.h - 190) / (items.length + 1)))), gap = 5;
      let y = 84;
      const rows = items.map((it, i) => Object.assign(it, { x, y: y + i * (rowH + gap), w: W, h: rowH }));
      y += items.length * (rowH + gap) + 8;
      return { rows, back: { x, y, w: W, h: 32, label: 'Back' } };
    }

    draw(g) {
      const ctx = g.ctx, L = this.layout(), cx = view.w / 2;
      g.color('rgb(8,14,30)');
      g.rect(0, 0, view.w, view.h);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = 'bold 22px monospace';
      g.color('rgb(255,211,107)');
      g.text('Dev Menu', cx, 34);
      ctx.font = '12px monospace';
      g.color('rgb(200,215,230)');
      g.text('Testing cheats. Not saved.', cx, 58);
      g.color('rgb(90,230,90)');
      g.text(this.note, cx, 74);
      ctx.font = '13px monospace';
      for (const r of L.rows) {
        darkBox(r, Input.mouseOver(r.x, r.y, r.w, r.h), r.on);
        g.color(r.on ? 'rgb(255,235,170)' : 'rgb(235,245,255)');
        g.text(r.label, r.x + r.w / 2, r.y + r.h / 2);
      }
      const b = L.back;
      darkBox(b, Input.mouseOver(b.x, b.y, b.w, b.h), false);
      g.color('rgb(235,245,255)');
      g.text(b.label, b.x + b.w / 2, b.y + b.h / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '10px sans-serif';
    }

    onKey(key, repeat) { if (key === 'escape' && !repeat) Screens.pop(); }

    onClick(x, y) {
      const L = this.layout();
      const row = L.rows.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      if (row) { this.note = row.act(); return; }
      const b = L.back;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) Screens.pop();
    }
  }

  // ---------- Game ----------
  class GameScreen extends Screen {
    constructor() { super(); }

    update() {
      const w = S.world, p = w.player;
      w.update();
      S.pickupNote.tick();
      S.topNote.tick();
      S.flushGains();
      S.deathLog.tick();
      if (S.dev.freeze) w.time = S.dev.frozenAt;   // dev: hold the time of day

      // hold the mouse (or autofire) to shoot at the cursor
      if (Input.mouse.down || p.autofire) {
        const b = p.firstFreeBullet();
        if (b) b.launch(Input.mouseWorld(p));
      }

      // movement: each axis checks only the top-left point, so diagonals are faster
      const sp = (p.upgrades[0] + (p.gear.boots ? S.GEAR.bootsSpeed : 0)) * S.PLAYER_SPEED, map = w.map;
      const sneak = Input.isDown('sneak'), sp2 = sneak ? S.SNEAK_SPEED : sp;     // sneaking: constant px per tick
      const step = (nx, ny) => {
        if (sneak) { nx = Math.round(nx); ny = Math.round(ny); }       // whole pixels while sneaking, for exact wall placement
        if (map.solidAt(nx, ny, true)) return;
        if (map.wallCount && map.wallBox(nx - 6, ny - 6, nx + 16, ny + 16, true)) return;      // placed walls block the whole body (gates are open to you)
        p.setPos(nx, ny);
        p.hunger -= S.HUNGER_PER_STEP;
        p.warmth = Math.min(p.warmth + 1, 10000);
      };
      if (Input.isDown('left')) step(p.x - sp2, p.y);
      if (Input.isDown('up')) step(p.x, p.y - sp2);
      if (Input.isDown('down')) step(p.x, p.y + sp2);
      if (Input.isDown('right')) step(p.x + sp2, p.y);

    }

    onKey(key, repeat) {
      const w = S.world, p = w.player, K = Input.key;
      if (key >= '0' && key <= '9' && key.length === 1) { p.spendPoint(w, +key); return; }
      if (key === 'escape') { if (!repeat) Screens.push(S.screens.pause); }
      else if (key === K('use')) this.use(w);
      else if (key === K('pickup')) { if (!repeat) this.pickup(w); }
      else if (key === K('stats')) { if (!repeat) S.hud.showStats = !S.hud.showStats; }
      else if (key === K('autofire')) { if (!repeat) {
        p.autofire = !p.autofire;
        S.topNote.show('Auto fire ' + (p.autofire ? 'on' : 'off'), p.autofire ? '#8fe3a0' : '#cfe0f5');
      } }
      else if (key === K('inventory')) { if (!repeat) Screens.push(S.screens.inventory); }
      else if (key === K('craft')) { if (!repeat) Screens.push(S.screens.inventory); }
      else if (key === K('hotbarPrev')) this.scrollHotbar(-1);
      else if (key === K('hotbarNext')) this.scrollHotbar(1);
      else if (key === K('dev')) { if (!repeat) setDev(!S.dev.enabled); }
    }

    onWheel(n) { this.scrollHotbar(Input.invertScroll ? -n : n); }

    // Move the selected hotbar slot by n, wrapping around the ends.
    scrollHotbar(n) {
      const inv = S.world.player.inv, size = S.HOTBAR_SIZE;
      inv.hotbar = (((inv.hotbar + n) % size) + size) % size;
    }

    // Pick Up key: put the nearest turret, campfire or teleport pad back in the backpack.
    // Pads get a longer reach because standing within 30 px teleports you.
    pickup(w) {
      const p = w.player;
      if (S.toolTier(w, 'hammer') > 0 && this.hammer(w)) return;       // a damaged wall / turret in reach: repair it
      let best = null, item = null, bd = Infinity;
      for (const e of w.entities) {
        if (e.gone) continue;
        const it = e instanceof S.Turret ? (e.tier === 2 ? S.ITEMS.goldTurret : e.tier === 3 ? S.ITEMS.decoy : S.ITEMS.turret) : e instanceof S.Chest ? S.ITEMS.chest : e instanceof S.Campfire ? S.ITEMS.campfire
          : e instanceof S.Bed ? S.ITEMS.bed
          : e instanceof S.Beacon ? S.ITEMS.beacon
          : e instanceof S.TeleportPad ? S.ITEMS.teleportPad
          : e instanceof S.Farm ? S.ITEMS.farm : e instanceof S.Well ? S.ITEMS.well : e instanceof S.Mine ? S.ITEMS.stoneMine : e instanceof S.Sapling ? S.ITEMS.sapling : e instanceof S.Gate ? S.ITEMS.gate : e instanceof S.GoldWall ? S.ITEMS.goldWall : e instanceof S.WoodWall ? S.ITEMS.woodWall : e instanceof S.Wall ? S.ITEMS.wall
          : e instanceof S.SpikeTrap ? S.ITEMS.spikeTrap : e instanceof S.Landmine && e.boom <= 0 ? S.ITEMS.landmine : null;
        if (!it) continue;
        const d = e instanceof S.Wall ? e.distTo(p.x + 5, p.y + 5) : S.dist(e, p);
        if (d < (it === S.ITEMS.teleportPad ? 60 : 40) && d < bd) { best = e; item = it; bd = d; }
      }
      if (!best) return;
      if (best instanceof S.Chest && !best.isEmpty()) { S.deathLog.push([{ t: 'Empty the chest first', c: '#ffb36b' }]); return; }
      if (!p.inv.add(item, 1)) { S.deathLog.push([{ t: 'Backpack full', c: '#ffb36b' }]); return; }
      if (best instanceof S.Turret) best.die(w);
      else if (best instanceof S.Wall) best.remove(w);
      else if (best instanceof S.SpikeTrap || best instanceof S.Landmine) { best.gone = true; w.dirty = true; }   // a worn spike trap comes back as a fresh one
      else { best.lit = false; best.gone = true; w.dirty = true; if (best === w.beacon) w.beacon = null; }
      S.deathLog.push([{ t: 'Picked up ' + item.name, c: '#8fe3a0' }]);
    }

    // Hammer selected: F repairs the nearest damaged wall or turret within S.HAMMER.reach by S.HAMMER.repair of
    // its max hp. Returns true if something was repaired (otherwise F falls through to picking up).
    hammer(w) {
      const p = w.player;
      let best = null, bd = Infinity;
      for (const e of w.entities) {
        if (e.gone || !(e instanceof S.Wall || e instanceof S.Turret)) continue;
        const full = e instanceof S.Wall ? e.maxHp : e.upgrades[1];
        if (e.hp >= full) continue;
        const d = e instanceof S.Wall ? e.distTo(p.x + 5, p.y + 5) : S.dist(e, p);
        if (d < S.HAMMER.reach && d < bd) { best = e; bd = d; }
      }
      if (!best || !best.repair(S.HAMMER.repair)) return false;
      S.deathLog.push([{ t: 'Repaired ' + (best instanceof S.Gate ? 'gate' : best instanceof S.GoldWall ? 'gold wall' : best instanceof S.WoodWall ? 'wood wall' : best instanceof S.Wall ? 'wall' : best.tier === 2 ? 'gold turret' : best.tier === 3 ? 'decoy' : 'turret'), c: '#8fe3a0' }]);
      return true;
    }

    // Use key (E): use everything within 40 px, then the selected item.
    use(w) {
      const p = w.player, list = w.entities, n = list.length;
      w.fireNear = 0;
      for (let i = 0; i < n; i++) {
        const e = list[i];
        if (e.usable && S.dist(e, p) < 40) e.use(w);
      }
      if (w.chestOpen) {                       // a chest was in reach: open it instead of using the selected item
        const c = w.chestOpen;
        w.chestOpen = null;
        Screens.push(S.screens.chest.open(c));
        return;
      }
      if (w.bedUsed) { w.bedUsed = false; return; }       // a bed was in reach: sleep (or not) instead of using the selected item
      const slot = p.inv.selected();
      if (slot.count > 0 && slot.item.use && slot.item.use(w, slot)) slot.count--;
      p.inv.normalize();
    }

    draw(g) {
      const w = S.world, p = w.player;
      const held = p.inv.selected();
      const ghost = held.count > 0 && [S.ITEMS.wall, S.ITEMS.gate, S.ITEMS.woodWall, S.ITEMS.goldWall].includes(held.item) ? S.wallPlan(w) : null;     // before the zoom window: mouseWorld wants the real view size
      g.beginWorld(S.ZOOM);
      view.follow(p);
      drawWorld(g, w, Math.floor(p.x / BS), Math.floor(p.y / BS));
      S.drawTorchLight(g, w, view);
      if (ghost) S.drawWallGhost(g, ghost);
      g.endWorld();
      this.hud(g, w, p);
    }

    hud(g, w, p) {
      S.hud.draw(w, p);
      if (!S.dev.enabled) return;
      // small tag so it's obvious dev mode is on (and which cheats are running)
      const ctx = g.ctx, parts = ['DEV'];
      if (S.dev.god) parts.push('GOD');
      if (S.dev.freeze) parts.push('TIME FROZEN');
      const text = parts.join(' · ');
      ctx.font = 'bold 11px monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      const tw = Math.ceil(ctx.measureText(text).width) + 16, cx = view.w / 2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, 8, tw, 20, 6); ctx.fill();
      ctx.fillStyle = '#ffd36b';
      ctx.fillText(text, cx, 18.5);
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = '10px sans-serif';
    }
  }

  S.Screens = Screens;
  S.screens = {};   // filled in by main.js once the world exists
  S.makeScreens = function () {
    S.screens.title = new TitleScreen();
    S.screens.controls = new ControlsScreen();
    S.screens.reset = new ResetScreen();
    S.screens.game = new GameScreen();
    S.screens.pause = new PauseScreen();
    S.screens.inventory = new InventoryScreen();
    S.screens.chest = new ChestScreen();
    S.screens.dev = new DevScreen();
    S.screens.tutorial = new S.TutorialScreen();   // tutorial.js loads after this file
  };
})(Skizzle);
