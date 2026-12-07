'use strict';

// Tutorial, "ponder" style: each chapter is a small animated scene (drawn with the game's own sprites)
// that plays through timed steps with a typed caption, a pulsing highlight and key caps. The scene is a
// pure function of a tick counter `t` (50 per second), so pausing, replaying and seeking are free.
// Draw-only: it never touches the world, the save or any gameplay number.
(function (S) {
  const g = S.gfx, view = g.view, ctx = g.ctx, Input = S.Input, sp = S.sprites, Screens = S.Screens;
  const W = 400, H = 205, CELL = 23, TAU = Math.PI * 2;      // stage size (logical px), ground cell size

  // ---------- helpers ----------
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = u => 1 - Math.pow(1 - clamp(u), 3);
  const pop = (t, t0, d = 16) => ease((t - t0) / d);                 // 0 -> 1 after t0
  const hash = (i, j) => ((i * 73856093) ^ (j * 19349663)) & 7;

  // [[t, x, y], ...] keyframes -> position at time t (linear, clamped at both ends)
  function path(t, pts) {
    if (t <= pts[0][0]) return { x: pts[0][1], y: pts[0][2] };
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i][0]) {
        const a = pts[i - 1], b = pts[i], u = (t - a[0]) / (b[0] - a[0]);
        return { x: a[1] + (b[1] - a[1]) * u, y: a[2] + (b[2] - a[2]) * u };
      }
    }
    const l = pts[pts.length - 1];
    return { x: l[1], y: l[2] };
  }
  const val = (t, pts) => path(t, pts.map(p => [p[0], p[1], 0])).x;  // [[t, v], ...]

  // sprite that drops in as p goes 0 -> 1 (alpha multiplies with whatever is already set)
  function put(img, x, y, p = 1) {
    if (p <= 0) return;
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * p;
    ctx.drawImage(img, Math.round(x - img.ax), Math.round(y - img.ay - (1 - p) * 14));
    ctx.globalAlpha = a0;
  }
  function tank(team, x, y, aim, p = 1, you, arch) {
    if (p <= 0) return;
    const a0 = ctx.globalAlpha, img = sp.tank(team, !!you, arch), yy = y - (1 - p) * 14;
    ctx.globalAlpha = a0 * p;
    ctx.drawImage(img, Math.round(x - img.ax), Math.round(yy - img.ay));
    sp.drawTankTop(ctx, x, yy, aim, arch);
    ctx.globalAlpha = a0;
  }
  // stone, campfire and the pad have no 32px icon in sprites.js, so borrow their world sprites
  const FALLBACK = { stone: () => sp.rock(3, 1, 1), campfire: () => sp.campfire(true, 0), teleportPad: () => sp.pad(0) };
  function item(key, x, y, p = 1, sz = 22) {
    if (p <= 0) return;
    const img = FALLBACK[key] ? FALLBACK[key]() : sp.icon(key), s = sz / Math.max(img.width, img.height);
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * Math.min(1, p * 2);
    ctx.drawImage(img, Math.round(x - img.width * s / 2), Math.round(y - img.height * s / 2), Math.round(img.width * s), Math.round(img.height * s));
    ctx.globalAlpha = a0;
  }
  function tag(s, x, y, col, a = 1, px = 9) {
    if (a <= 0) return;
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * clamp(a);
    ctx.font = 'bold ' + px + 'px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(s, x, y);
    ctx.fillStyle = col; ctx.fillText(s, x, y);
    ctx.globalAlpha = a0;
  }
  function ring(x, y, r, a, col = '255,255,255') {
    if (a <= 0) return;
    ctx.strokeStyle = 'rgba(' + col + ',' + clamp(a) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  }
  function cursor(x, y, a) {
    ctx.globalAlpha = a; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x, y + 14); ctx.lineTo(x + 4, y + 10.5); ctx.lineTo(x + 7.5, y + 17);
    ctx.lineTo(x + 10, y + 16); ctx.lineTo(x + 6.5, y + 9.5); ctx.lineTo(x + 11, y + 9.5); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // key cap with its top-left at (x, y); returns its width
  function keycap(label, x, y, h, down) {
    ctx.font = 'bold ' + Math.round(h * 0.5) + 'px monospace';
    const w = Math.max(h, Math.ceil(ctx.measureText(label).width + h * 0.7)), dy = down ? h * 0.1 : 0;
    ctx.fillStyle = 'rgb(12,18,34)'; ctx.beginPath(); ctx.roundRect(x, y + h * 0.12, w, h * 0.88, h * 0.18); ctx.fill();
    ctx.fillStyle = down ? 'rgb(255,211,107)' : 'rgb(70,86,125)'; ctx.beginPath(); ctx.roundRect(x, y + dy, w, h * 0.88, h * 0.18); ctx.fill();
    ctx.fillStyle = down ? 'rgb(30,20,0)' : 'rgb(235,245,255)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + dy + h * 0.44);
    return w;
  }
  // an "E" key cap above the player that presses down at each listed time
  function ePress(t, times, x, y) {
    if (t < times[0] - 6 || t > times[times.length - 1] + 20) return;
    keycap('E', x - 8, y, 16, times.some(a => t >= a && t < a + 8));
  }
  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(10,16,28,0.88)'; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
  }
  function backdrop() {
    ctx.fillStyle = 'rgb(14,22,42)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let x = 8; x < W; x += 16) for (let y = 8; y < H; y += 16) ctx.fillRect(x, y, 1, 1);
  }
  // A floating slab of ground (cols x rows cells) with a front face and a soft shadow, like a ponder platform.
  function ground(night, x0, y0, cols, rows) {
    const w = cols * CELL, h = rows * CELL;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x0 + 6, y0 + h + 8, w, 12);
    ctx.fillStyle = 'rgb(52,66,56)'; ctx.fillRect(x0, y0 + h, w, 13);
    ctx.fillStyle = 'rgb(34,44,38)'; ctx.fillRect(x0, y0 + h + 9, w, 4);
    const col = 'rgb(0,' + Math.round(200 - 150 * night) + ',' + Math.round(25 * night) + ')';
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        ctx.fillStyle = col; ctx.fillRect(x0 + i * CELL, y0 + j * CELL, CELL, CELL);
        const sh = hash(i, j) & 3;
        if (sh) { ctx.fillStyle = 'rgba(0,0,0,' + 0.04 * sh + ')'; ctx.fillRect(x0 + i * CELL, y0 + j * CELL, CELL, CELL); }
      }
  }
  const full = night => ground(night, 16, 20, 16, 7);
  function wall(x, y, w, h, p = 1) {
    if (p <= 0) return;
    ctx.globalAlpha = p; ctx.fillStyle = S.BLOCKS[0].color; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < w / CELL; i++) for (let j = 0; j < h / CELL; j++) if (hash(i + x, j + y) & 1) ctx.fillRect(x + i * CELL, y + j * CELL, CELL, CELL);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.globalAlpha = 1;
  }
  function base(c, x, y, p) {
    if (p <= 0) return;
    ctx.globalAlpha = 0.85 * p; ctx.fillStyle = c; ctx.fillRect(x, y, 69, 69);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, 68, 68); ctx.globalAlpha = 1;
  }
  function hotbar(t, x, y, slots, sel) {
    ctx.fillStyle = 'rgba(10,16,28,0.85)'; ctx.beginPath(); ctx.roundRect(x - 4, y - 4, 208, 28, 5); ctx.fill();
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i === sel ? 'rgba(150,60,230,0.8)' : 'rgba(255,255,255,0.1)';
      ctx.strokeStyle = i === sel ? '#e2b8ff' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(x + i * 20, y, 18, 20, 3); ctx.fill(); ctx.stroke();
      if (slots[i]) item(slots[i][0], x + i * 20 + 9, y + 10, pop(t, slots[i][1], 10), 16);
    }
  }
  function bar(x, y, w, f, col, text, warn, t) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.roundRect(x, y, w, 12, 3); ctx.fill();
    if (f > 0) {
      const fw = Math.max(12, w * f);
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y, fw, 12, 3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 2, y + 1.5, Math.max(0, fw - 4), 3);
    }
    ctx.strokeStyle = warn ? 'rgba(255,80,70,' + (0.5 + 0.5 * Math.sin(t / 6)) + ')' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = warn ? 1.5 : 1; ctx.beginPath(); ctx.roundRect(x, y, w, 12, 3); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 8px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 5, y + 6.5);
  }

  // ---------- chapters ----------
  // { title, short, len (ticks), steps: [{ t, text, keys?, hl? }], draw(t) }  hl = [x, y, w, h] on the stage
  const CH = [];

  CH.push({
    title: 'The Goal', short: 'Goal', len: 1200,
    steps: [
      { t: 0, text: 'You are the blue tank with the white rim. Your team is blue: you and 200 bots.', hl: [37, 133, 30, 30] },
      { t: 170, text: 'The red team has 200 bots of its own and starts in the opposite corner.', hl: [315, 20, 69, 69] },
      { t: 340, text: 'Shoot enemies to earn upgrade points, gather supplies, craft and build to outlast them.' },
      { t: 520, text: 'If you die you respawn at your base with full bars, but your upgrades reset. Play it smart!', hl: [37, 133, 30, 30] },
      { t: 700, text: 'Each base is a safe zone: bullets from the other team are destroyed the moment they cross into it.', hl: [16, 112, 69, 69] },
      { t: 880, text: 'An enemy tank that drives in loses 10% of its max health every second. Armor, regeneration and extra health do not help, so nobody can camp a base.', hl: [16, 112, 69, 69] },
    ],
    draw(t) {
      if (t >= 700) {                      // safe zone: bullets vanish, intruders burn
        full(0);
        base('blue', 16, 112, 1);
        [[30, 130], [70, 134], [34, 166]].forEach(b => tank('blue', b[0], b[1], 0, 1));
        const inside = t >= 940 ? Math.min(1, (t - 940) / 90) : 0, rx = 250 - inside * 190, ry = 146;
        const f = t < 1030 ? 1 : 1 - (t - 1030) / 130, gone = f <= 0;
        if (!gone) {
          tank('red', rx, ry, Math.PI, pop(t, 700));
          if (f < 1) hpbar(rx, ry, f);
          if (rx < 85) { ctx.strokeStyle = 'rgba(255,60,40,' + (0.55 + 0.35 * Math.sin(t / 4)) + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(rx, ry, 15, 0, TAU); ctx.stroke(); }
        } else if (t < 1190) ring(60, ry, 4 + (t - 1160) * 0.8, 1 - (t - 1160) / 30, '255,120,100');
        if (t < 940) for (const o of [0, 45]) {          // red bullets that die at the base edge
          const u = ((t - 700 - o) % 90) / 90, bx = 250 - u * 170;
          if (t - 700 - o < 0) continue;
          if (bx > 86) put(sp.bullet('red'), bx, ry - 4);
          else if (u < 1) ring(86, ry - 4, 3 + (bx < 86 ? (86 - bx) * 0.3 : 0), 0.9, '255,200,120');
        }
        if (t >= 880) tag('-10% max health per second', 150, 96, '#ff9a8a', pop(t, 960), 9);
        else tag('bullets vanish', 150, 96, '#ffd36b', pop(t, 720), 9);
        return;
      }
      full(0);
      wall(170, 20, 23, 80, pop(t, 0)); wall(200, 112, 69, 23, pop(t, 6));
      base('blue', 16, 112, pop(t, 0)); base('red', 315, 20, pop(t, 170));
      [[28, 126], [80, 126], [30, 168], [78, 168], [104, 150]].forEach((b, i) => tank('blue', b[0], b[1], -0.29, pop(t, 50 + i * 8)));
      [[345, 48], [324, 74], [364, 78], [346, 104]].forEach((b, i) => tank('red', b[0], b[1], 2.85, pop(t, 190 + i * 8)));
      const dead = t >= 540 && t < 600;
      tank('blue', 52, 148, -0.29, dead ? 0 : pop(t, 20), true);
      if (!(t >= 540 && t < 640)) tag('YOU', 52, 124, '#fff', pop(t, 30));
      if (dead) ring(52, 148, 4 + (t - 540) * 0.45, 1 - (t - 540) / 60);
      if (t >= 600 && t < 640) tag('respawn!', 52, 124, '#ffd36b', 1 - (t - 600) / 40);
      if (t > 340) for (let k = 0; k < 2; k++) {
        const dt = t - 340 - k * 45;
        if (dt < 0) continue;
        const u = (dt % 90) / 90;
        put(sp.bullet('blue'), 52 + u * 288, 148 - u * 88);
      }
    },
  });

  CH.push({
    title: 'Move & Shoot', short: 'Shoot', len: 940,
    steps: [
      { t: 0, text: 'Move with W, A, S and D.', keys: ['W', 'A', 'S', 'D'] },
      { t: 210, text: 'Aim with the mouse: your barrel always follows the cursor.' },
      { t: 410, text: 'Click or hold the mouse button to fire. Shots bounce off walls, so you can bank them around cover. Tab toggles auto fire (an arrow by the ammo counter shows it is on).', keys: ['Click', 'Tab'] },
      { t: 540, text: 'Every kill earns you one upgrade point.' },
      { t: 700, text: 'Watch your ammo above the hotbar. Gold dots are ready, dark dots are out (with bounces left), and the bar shows reload. Your shots are gold.', hl: [124, 78, 152, 42] },
    ],
    draw(t) {
      full(0);
      wall(16, 20, 368, 23);
      const P = path(t, [[0, 100, 150], [20, 100, 150], [60, 140, 150], [70, 140, 150], [100, 140, 120], [110, 140, 120], [150, 100, 120], [160, 100, 120], [190, 100, 150]]);
      const cur = path(t, [[210, 250, 150], [260, 250, 80], [330, 190, 46], [9999, 190, 46]]);
      const aim = t < 210 ? 0 : Math.atan2(cur.y - P.y, cur.x - P.x);
      const hit = 500, rp = t >= hit ? Math.max(0, 1 - (t - hit) / 30) : pop(t, 380);
      tank('red', 280, 150, Math.PI, rp);
      if (t >= hit && t < hit + 30) ring(280, 150, 4 + (t - hit) * 0.8, 1 - (t - hit) / 30, '255,120,100');
      tank('blue', P.x, P.y, aim, pop(t, 0), true);
      if (t < 205) {
        ctx.globalAlpha = 1 - clamp((t - 195) / 10);
        const on = (a, b) => t >= a && t < b;
        keycap('W', 330, 84, 20, on(70, 100)); keycap('A', 306, 108, 20, on(110, 150));
        keycap('S', 330, 108, 20, on(160, 190)); keycap('D', 354, 108, 20, on(20, 60));
        ctx.globalAlpha = 1;
      }
      if (t >= 205) cursor(cur.x, cur.y, pop(t, 205));
      if (t >= 420 && t < 440) ring(cur.x, cur.y, 3 + (t - 420) * 0.7, 1 - (t - 420) / 20);
      if (t >= 420 && t < 500)
        for (let d = 0; d < 3; d++) {
          if (t - d * 4 < 420) continue;
          const b = path(t - d * 4, [[420, 100, 150], [460, 190, 43], [500, 280, 150]]);
          ctx.globalAlpha = 1 - d * 0.3; put(sp.playerBullet(), b.x, b.y); ctx.globalAlpha = 1;
        }
      if (t >= 450 && t < 500) tag('bounce!', 190, 58, '#ffd36b', 1 - Math.abs(t - 475) / 25);
      if (t >= 510) tag('+1 upgrade point', 280, 130 - (t - 510) * 0.35, '#ffd36b', 1 - (t - 510) / 90);
      if (t >= 700) {                      // a copy of the HUD's ammo display
        const out = t >= 760 && t < 880, left = t < 800 ? 3 : t < 840 ? 2 : 1;
        ctx.globalAlpha = pop(t, 700); panel(124, 78, 152, 42);
        tag('Ready ' + (out ? 2 : 3) + ' · Out ' + (out ? 1 : 0), 174, 93, '#fff');
        for (let i = 0; i < 3; i++) {
          const dark = out && i === 0, x = 227 + i * 17;
          ctx.fillStyle = dark ? '#33405f' : '#ffb000';
          ctx.beginPath(); ctx.arc(x, 93, 7, 0, TAU); ctx.fill();
          if (dark) tag(String(left), x, 93.5, '#fff', 1, 8);
        }
        const r = t >= 760 && t < 790 ? (t - 760) / 30 : 1;     // slowed down so it can be seen
        ctx.fillStyle = r < 1 ? '#ffd36b' : '#8fe3a0'; ctx.fillRect(132, 108, 136 * r, 3);
        ctx.globalAlpha = 1;
      }
    },
  });

  CH.push({
    title: 'Upgrades', short: 'Upgrade', len: 820,
    steps: [
      { t: 0, text: 'Kills earn upgrade points, shown at the bottom-left. Press C any time to show or hide your current stats.', keys: ['C'] },
      { t: 200, text: 'While you have points, an upgrade list shows up. Press 0-9 to spend one on that stat.', keys: ['0-9'], hl: [44, 52, 206, 142] },
      { t: 420, text: 'Press 3 to raise Bullet Damage, then 0 for Speed. Each press costs one point.', keys: ['3', '0'] },
      { t: 640, text: 'Spend points before a big fight: dying resets every upgrade to its starting value.' },
    ],
    draw(t) {
      const pts = t < 440 ? 2 : t < 610 ? 1 : 0, px = 40, py = 8, pw = 214;
      ctx.globalAlpha = pop(t, 0); panel(px, py, pw, 190);
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.font = 'bold 10px monospace'; ctx.fillStyle = pts > 0 ? '#ffd36b' : '#fff'; ctx.fillText('Upgrade Points:' + pts, px + 10, py + 14);
      ctx.font = '8px monospace';
      if (pts > 0 && t >= 200) { ctx.fillStyle = '#aab4c8'; ctx.fillText('press 0-9 to upgrade', px + 10, py + 26); }
      if (t >= 440) { ctx.fillStyle = '#8fe3a0'; ctx.fillText('Upgraded:' + (t >= 610 ? 'Speed' : 'Bullet Damage'), px + 10, py + (pts > 0 ? 36 : 26)); }
      for (let i = 0; i < 10; i++) {
        const ry = py + 44 + i * 14, ra = pop(t, 200 + i * 8, 10) * (pts > 0 ? 1 : 0.3);
        const flash = i === 3 && t >= 440 && t < 520 ? 1 - (t - 440) / 80 : i === 0 && t >= 610 && t < 690 ? 1 - (t - 610) / 80 : 0;
        ctx.globalAlpha = ra;
        if (flash) { ctx.fillStyle = 'rgba(255,211,107,' + 0.35 * flash + ')'; ctx.fillRect(px + 6, ry, pw - 12, 13); }
        ctx.fillStyle = 'rgba(255,211,107,0.18)'; ctx.beginPath(); ctx.roundRect(px + 8, ry + 1, 14, 11, 3); ctx.fill();
        ctx.font = 'bold 8px monospace';
        ctx.fillStyle = '#ffd36b'; ctx.textAlign = 'center'; ctx.fillText(String(i), px + 15, ry + 7);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(S.UPGRADES[i].name, px + 28, ry + 7);
        const v = S.UPGRADES[i].base + (i === 3 && t >= 440 ? 1 : 0) + (i === 0 && t >= 610 ? 1 : 0);
        ctx.fillStyle = '#9fe3ff'; ctx.textAlign = 'right'; ctx.fillText(String(v), px + pw - 10, ry + 7);
      }
      ctx.globalAlpha = 1;
      if (t >= 440 && t < 520) tag('+1', px + pw - 34, py + 44 + 3 * 14 + 7 - (t - 440) * 0.15, '#8fe3a0', 1 - (t - 440) / 80, 8);
      if (t >= 610 && t < 690) tag('+1', px + pw - 34, py + 44 + 7 - (t - 610) * 0.15, '#8fe3a0', 1 - (t - 610) / 80, 8);
      if (t >= 200) {
        const down = (t >= 440 && t < 470) ? '3' : (t >= 610 && t < 640) ? '0' : null;
        ctx.globalAlpha = pop(t, 200); keycap(down || '0-9', 290, 72, 40, !!down); ctx.globalAlpha = 1;
      }
    },
  });

  const DROPS = [   // [item, press time, source x, source y]
    ['wood', 130, 70, 62], ['stick', 160, 70, 62], ['leaf', 190, 70, 62],
    ['stone', 300, 70, 112], ['coal', 330, 70, 112], ['salt', 360, 70, 112], ['gold', 390, 70, 112],
    ['berry', 490, 190, 62], ['water', 490, 190, 112],
  ];
  CH.push({
    title: 'Gathering', short: 'Gather', len: 940,
    steps: [
      { t: 0, text: 'Walk up to something you can collect: a tree, a rock, a bush or a lake.' },
      { t: 90, text: 'Press E to collect. Trees drop wood, sticks and leaves, and now and then a sapling. Plant it with E and it grows wood for you.', keys: ['E'], hl: [47, 40, 46, 48] },
      { t: 250, text: 'Rocks give stone, coal and salt, plus a rare gold nugget. They shrink as you mine them.', keys: ['E'], hl: [52, 94, 36, 36] },
      { t: 430, text: 'Bushes give berries and lakes give water. E grabs everything within reach at once.', keys: ['E'], hl: [170, 44, 40, 86] },
      { t: 600, text: 'Scroll the mouse wheel to pick a hotbar slot. E also uses the selected item: a gold nugget becomes an upgrade point.', keys: ['Scroll', 'E'], hl: [96, 146, 208, 28] },
    ],
    draw(t) {
      full(0);
      const rs = 11 - 2 * [300, 330, 360, 390].filter(a => t >= a + 8).length;
      put(sp.tree(70, 62), 70, 62, pop(t, 0)); put(sp.rock(rs, 70, 112), 70, 112, pop(t, 8));
      put(sp.bush(), 190, 62, pop(t, 16)); put(sp.lake(), 190, 112, pop(t, 24));
      const P = path(t, [[0, 130, 92], [40, 130, 92], [80, 100, 82], [240, 100, 82], [280, 104, 100], [420, 104, 100], [460, 168, 90], [9999, 168, 90]]);
      const tgt = t < 250 ? [70, 62] : t < 430 ? [70, 112] : [190, 76];
      if (t >= 30) {
        ctx.strokeStyle = 'rgba(255,255,255,' + 0.35 * pop(t, 30) + ')'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(P.x, P.y, 40, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      }
      tank('blue', P.x, P.y, Math.atan2(tgt[1] - P.y, tgt[0] - P.x), pop(t, 0), true);
      const SX = 100, SY = 150;
      hotbar(t, SX, SY, DROPS.map(d => d[0] === 'gold' && t >= 800 ? null : [d[0], d[1] + 30]), t < 600 ? -1 : Math.min(6, Math.floor((t - 600) / 28)));
      DROPS.forEach(([k, t0, sx, sy], i) => {
        const u = (t - t0) / 30;
        if (u < 0 || u > 1) return;
        const e = ease(u);
        item(k, sx + (SX + i * 20 + 9 - sx) * e, sy - 12 + (SY + 22 - sy) * e, 1, 22);
      });
      if (t >= 390 && t < 440) tag('rare!', 70, 92 - (t - 390) * 0.2, '#ffd36b', 1 - (t - 390) / 50);
      if (t < 570) ePress(t, DROPS.map(d => d[1]), P.x, P.y - 34);
      if (t >= 600) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(344, 88, 16, 26, 8); ctx.stroke();
        ctx.fillStyle = 'rgb(255,211,107)'; ctx.fillRect(351, 94 + Math.round(Math.sin(t / 5) * 2), 2, 6);
        tag('scroll', 352, 124, '#cfe0f5');
      }
      if (t >= 790) { ePress(t, [800], 300, 106); if (t >= 800) tag('+1 upgrade point', 300, 140 - (t - 800) * 0.3, '#ffd36b', 1 - (t - 800) / 70); }
    },
  });

  CH.push({
    title: 'Survival', short: 'Survive', len: 800,
    steps: [
      { t: 0, text: 'Hunger drains as you walk, thirst all the time (1 every 5 seconds), and warmth at night. When one reaches zero, you start losing health.', hl: [10, 14, 172, 92] },
      { t: 220, text: 'Collect with E, then select berries or water in your hotbar and press E to use one. Each restores ' + S.BERRY_FOOD + ' hunger or ' + S.WATER_DRINK + ' thirst.', keys: ['E'] },
      { t: 400, text: 'At night your warmth drops fast. Stay outside in the cold and you will freeze.' },
      { t: 580, text: 'Craft a campfire and stand in its glow to warm up. It burns out after about 20 seconds: press E beside it to relight it, but never touch the flames.', keys: ['E'] },
    ],
    draw(t) {
      const f = val(t, [[0, 0.2], [400, 0.42], [470, 0.55], [800, 0.75]]), night = clamp((f - 0.45) / 0.1);
      const hp = val(t, [[0, 1], [200, 1], [300, 0.75], [340, 0.75], [420, 0.95], [800, 0.95]]);
      const hu = val(t, [[0, 0.9], [200, 0.55], [300, 0.55], [340, 0.85], [800, 0.7]]);
      const th = val(t, [[0, 0.8], [200, 0], [300, 0], [340, 0.85], [800, 0.6]]);
      const wa = val(t, [[0, 0.85], [400, 0.85], [560, 0.15], [600, 0.15], [700, 0.9], [800, 0.9]]);
      ctx.globalAlpha = pop(t, 0); panel(10, 14, 172, 112);
      [['Health', hp, '#5fe07a'], ['Hunger', hu, '#ffb454'], ['Thirst', th, '#6cb8ff'], ['Warmth', wa, wa < 0.25 ? '#bfe6ff' : '#ff8a4a']]
        .forEach(([n, v, c], i) => bar(20, 22 + i * 20, 152, v, c, n + ':' + Math.round(v * [100, S.STAT_MAX, S.STAT_MAX, 5000][i]), i > 0 && v < 0.25, t));
      ctx.font = 'bold 8px monospace'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(night > 0.5 ? 'Night' : 'Day', 20, 111);
      ctx.fillStyle = 'rgba(255,215,94,0.8)'; ctx.fillRect(64, 107, 54, 8);
      ctx.fillStyle = 'rgba(70,90,170,0.9)'; ctx.fillRect(118, 107, 54, 8);
      ctx.fillStyle = '#fff'; ctx.fillRect(64 + 108 * f - 1.5, 104, 3, 14);
      ctx.globalAlpha = 1;
      [['berry', 'Berries: hunger', 220], ['water', 'Lakes: thirst', 220], ['campfire', 'Campfire: warmth', 580]].forEach(([k, s, t0], i) => {
        const p = pop(t, t0); if (p <= 0) return;
        ctx.globalAlpha = p; item(k, 28, 146 + i * 18, 1, 16);
        ctx.fillStyle = '#cfe0f5'; ctx.font = '8px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(s, 42, 146 + i * 18); ctx.globalAlpha = 1;
      });
      ground(night, 200, 20, 8, 7);
      put(sp.bush(), 240, 70, pop(t, 10)); put(sp.lake(), 240, 130, pop(t, 20));
      const fp = pop(t, 600);
      if (fp > 0) {
        ctx.save(); ctx.beginPath(); ctx.rect(200, 20, 184, 161); ctx.clip();
        ctx.fillStyle = 'rgba(255,150,40,' + 0.14 * fp + ')'; ctx.beginPath(); ctx.arc(345, 62, 100, 0, TAU); ctx.fill();
        ctx.restore();
        put(sp.campfire(true, Math.floor(t / 6) % 3), 345, 62, fp);
      }
      const P = path(t, [[0, 300, 100], [220, 300, 100], [260, 262, 100], [600, 262, 100], [640, 312, 92], [9999, 312, 92]]);
      tank('blue', P.x, P.y, -0.8, pop(t, 0), true);
      if (t < 360) ePress(t, [290, 315], P.x, P.y - 34);
      if (t >= 600) ePress(t, [700], P.x, P.y - 34);
      if (t >= 290 && t < 330) tag('+', 240, 100 - (t - 290) * 0.4, '#8fe3a0', 1 - (t - 290) / 40, 12);
    },
  });

  CH.push({
    title: 'Craft & Build', short: 'Craft', len: 1440,
    steps: [
      { t: 0, text: 'Press Q (or Enter) to open the inventory and crafting screen.', keys: ['Q'] },
      { t: 180, text: 'Pick a recipe and press Craft once you have the ingredients. Enter crafts the selected recipe. Scroll the list for more recipes, such as tools.', keys: ['Enter'], hl: [5, 2, 190, 201] },
      { t: 380, text: 'Select a placeable item in your hotbar and press E to put it down. A campfire keeps you warm.', keys: ['E'] },
      { t: 560, text: 'A turret guards its spot and fires at enemies within about a screen of it.' },
      { t: 760, text: 'Place a teleport pad where you stand, with the cursor pointing at its destination. Anyone who steps on it is sent there.', keys: ['E'] },
      { t: 1000, text: 'Press F beside a turret, campfire or teleport pad to pick it up again. Whatever you leave placed is saved with your game.', keys: ['F'] },
      { t: 1220, text: 'A farm grows berries, a well fills with water, a mine fills with stone and a planted sapling grows wood: one every 3 seconds up to 30. Press E beside it to collect, F to pick it up.', keys: ['E'] },
    ],
    draw(t) {
      const sel = t < 190 ? -1 : Math.min(4, Math.floor((t - 190) / 36));
      S.RECIPES.slice(0, 5).forEach((r, i) => {      // the scene shows the first five; the real list scrolls
        const y = 6 + i * 39, lit = sel === i && t < 380 && (t - 190) % 36 > 24;
        ctx.globalAlpha = pop(t, 10 + i * 10);
        ctx.fillStyle = sel === i && t < 380 ? 'rgb(60,50,20)' : 'rgb(20,28,48)';
        ctx.strokeStyle = sel === i && t < 380 ? 'rgb(255,211,107)' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(10, y, 180, 36, 5); ctx.fill(); ctx.stroke();
        item(r.product[0].key, 28, y + 18, 1, 24);
        const ing = r.ing.map(([it, n]) => n + ' ' + it.name.toLowerCase());
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = 'bold 9px monospace'; ctx.fillStyle = '#fff'; ctx.fillText(r.product[0].name, 50, y + 8);
        ctx.font = '7px monospace'; ctx.fillStyle = '#aab4c8';
        ctx.fillText(ing.slice(0, 2).join(', '), 50, y + 19);
        if (ing.length > 2) ctx.fillText(ing.slice(2).join(', '), 50, y + 29);
        ctx.fillStyle = lit ? 'rgb(255,211,107)' : 'rgb(45,58,90)'; ctx.beginPath(); ctx.roundRect(146, y + 3, 38, 11, 3); ctx.fill();
        ctx.fillStyle = lit ? '#1e1400' : '#eaf2ff'; ctx.textAlign = 'center'; ctx.font = 'bold 7px monospace';
        ctx.fillText('Craft', 165, y + 9);
        ctx.globalAlpha = 1;
      });
      ground(0, 200, 20, 8, 7);
      put(sp.campfire(true, Math.floor(t / 6) % 3), 245, 62, pop(t, 420));
      if (t >= 420 && t < 460) ring(245, 62, 4 + (t - 420), 1 - (t - 420) / 40, '255,180,60');
      const taken = t >= 1100;
      if (!taken) put(sp.turretBase(), 335, 62, pop(t, 580));
      const botAlive = t < 725, bp = t < 725 ? pop(t, 590) : Math.max(0, 1 - (t - 725) / 25);
      tank('red', 362, 140, Math.PI, bp);
      if (t >= 725 && t < 750) ring(362, 140, 4 + (t - 725) * 0.8, 1 - (t - 725) / 25, '255,120,100');
      if (t >= 580 && !taken) {
        const a = Math.atan2(140 - 62, 362 - 335);
        sp.drawTurretTop(ctx, 335, 62, t >= 600 ? a : -Math.PI / 2 + Math.sin(t / 15) * 0.4);
        if (botAlive) for (const f of [640, 670, 700]) {
          const u = (t - f) / 25;
          if (u >= 0 && u <= 1) put(sp.bullet('blue'), 335 + 27 * u, 62 + 78 * u);
        }
      }
      put(sp.pad(Math.floor(t / 8) % 4), 240, 145, pop(t, 820));
      if (t >= 800 && t < 1000) {
        ctx.strokeStyle = 'rgba(255,255,255,' + 0.5 * pop(t, 800) + ')'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(345, 145, 16, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        tag('goes here', 345, 120, '#cfe0f5', pop(t, 800));
      }
      put(sp.farm(), 290, 100, pop(t, 1230)); put(sp.well(), 350, 120, pop(t, 1250));
      put(sp.stoneMine(), 290, 165, pop(t, 1270)); put(sp.tree(1, 1), 375, 72, pop(t, 1290));
      if (t >= 780) {
        const P = path(t, [[780, 240, 145], [860, 240, 145], [880, 240, 112], [910, 240, 112], [930, 240, 145], [931, 345, 145], [1010, 345, 145], [1070, 335, 92], [9999, 335, 92]]);
        tank('blue', P.x, P.y, 0, pop(t, 780), true);
        if (t >= 800 && t < 830) cursor(345, 145, 1);
        if (t >= 1080 && t < 1130) keycap('F', P.x - 8, P.y + 14, 16, t >= 1100 && t < 1110);
        if (taken) tag('picked up Turret', 322, 62 - (t - 1100) * 0.15, '#8fe3a0', 1 - (t - 1100) / 110);
        if (t >= 931 && t < 970) { ring(240, 145, 4 + (t - 931), 1 - (t - 931) / 39, '190,120,255'); ring(345, 145, 4 + (t - 931), 1 - (t - 931) / 39, '190,120,255'); }
      }
    },
  });

  // Tools: which tool boosts what. Item names/hints come from data.js; the numbers in the captions
  // mirror S.TOOL and the tool recipes in S.RECIPES (update both if those change).
  const TSLOT = { stone: 5, wood: 6, berry: 7, water: 8, fish: 9 };
  const TEV = [   // [press time, loot, source x, source y, caption]
    [230, ['stone', 'stone'], 70, 112, 'x2'],
    [380, ['wood', 'wood'], 70, 62, 'x2'],
    [520, ['berry', 'berry'], 190, 62, '+1 berry'],
    [650, ['water', 'water'], 190, 112, '+1 water'],
    [810, ['water'], 190, 112, ''],
    [860, ['fish'], 190, 112, 'fish!'],
    [910, ['water'], 190, 112, ''],
    [1040, ['stone', 'stone', 'stone'], 70, 112, 'x3'],
    [1150, ['berry', 'berry', 'berry'], 190, 62, '+2 berries'],
  ];
  CH.push({
    title: 'Tools', short: 'Tools', len: 1300,
    steps: [
      { t: 0, text: 'Tools boost what you collect. Craft one, drag it into the hotbar and select it: only the selected tool counts, and it never wears out.', hl: [96, 146, 208, 28] },
      { t: 170, text: 'A pickaxe doubles the loot from a rock and an axe doubles it from a tree, with the same drop chances.', keys: ['E'], hl: [47, 40, 46, 48] },
      { t: 470, text: 'A hoe gives an extra berry from a bush and 50% more from a farm. A bucket does the same for water and wells, a pickaxe for mines and an axe for planted saplings.', keys: ['E'], hl: [170, 44, 40, 86] },
      { t: 760, text: 'A fishing rod gives a chance of a Fish at a lake instead of water. Fish restores far more hunger than a berry.', keys: ['E'], hl: [170, 94, 40, 36] },
      { t: 960, text: 'Gold tools cost 3 gold nuggets each: triple loot, two extra berries or water, a better catch rate and 100% more from farms, wells, mines and saplings.', keys: ['E'] },
    ],
    draw(t) {
      full(0);
      put(sp.tree(70, 62), 70, 62); put(sp.rock(11, 70, 112), 70, 112);
      put(sp.bush(), 190, 62); put(sp.lake(), 190, 112);
      const P = path(t, [[0, 130, 92], [170, 130, 92], [200, 98, 88], [460, 98, 88], [500, 168, 88], [950, 168, 88], [990, 98, 88], [1090, 98, 88], [1120, 168, 88], [9999, 168, 88]]);
      const tgt = t < 330 ? [70, 112] : t < 470 ? [70, 62] : t < 600 ? [190, 62] : t < 960 ? [190, 112] : t < 1100 ? [70, 112] : [190, 62];
      ctx.strokeStyle = 'rgba(255,255,255,' + 0.35 * pop(t, 30) + ')'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(P.x, P.y, 40, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      tank('blue', P.x, P.y, Math.atan2(tgt[1] - P.y, tgt[0] - P.x), pop(t, 0), true);
      const SX = 100, SY = 150, gold = t >= 980;
      const sel = t < 90 ? -1 : t < 330 ? 0 : t < 470 ? 1 : t < 600 ? 2 : t < 770 ? 3 : t < 960 ? 4 : t < 1090 ? 0 : 2;
      const tools = ['pickaxe', 'axe', 'hoe', 'bucket', 'fishingRod'].map(k => gold ? 'gold' + k[0].toUpperCase() + k.slice(1) : k);
      const slots = tools.map((k, i) => [k, 10 + i * 6]);
      for (const [t0, keys] of TEV) for (const k of keys) if (t >= t0 + 30) slots[TSLOT[k]] = [k, t0 + 30];
      hotbar(t, SX, SY, slots, sel);
      if (sel >= 0) { const it = S.ITEMS[tools[sel]]; tag(it.name + ': ' + it.hint, SX + 100, SY - 10, '#ffd36b', pop(t, 90)); }
      TEV.forEach(([t0, keys, sx, sy, cap]) => {
        keys.forEach((k, j) => {
          const u = (t - t0 - j * 6) / 30;
          if (u < 0 || u > 1) return;
          const e = ease(u), dx = SX + TSLOT[k] * 20 + 9;
          item(k, sx + (dx - sx) * e, sy - 12 + (SY + 10 - sy + 12) * e, 1, 22);
        });
        if (cap && t >= t0 && t < t0 + 50) tag(cap, sx, sy - 30 - (t - t0) * 0.2, k0color(keys[0]), 1 - (t - t0) / 50);
      });
      if (t >= 200) ePress(t, TEV.map(e => e[0]), P.x, P.y - 34);
    },
  });
  function k0color(k) { return k === 'fish' ? '#9fe3ff' : '#ffd36b'; }

  // Animals: wandering cows, pigs and chickens (S.SPECIES, S.MEAT, S.CRITTER_RESPAWN in core.js / data.js).
  // The shot counts in the caption use the species hp and the base bullet damage (S.UPGRADES[3].base).
  const shots = k => Math.ceil(S.SPECIES[k].hp / S.UPGRADES[3].base);
  const ANI = [   // [kind, keyframes]: they stand, wander a little and stand again
    ['cow',     [[0, 250, 62], [140, 300, 72], [260, 300, 72], [400, 340, 100], [9999, 340, 100]]],
    ['pig',     [[0, 200, 125], [130, 262, 138], [9999, 262, 138]]],
    ['chicken', [[0, 330, 150], [90, 360, 128], [200, 360, 128], [270, 310, 158], [9999, 310, 158]]],
  ];
  CH.push({
    title: 'Animals', short: 'Animals', len: 900,
    steps: [
      { t: 0, text: 'Cows, pigs and chickens wander the map. They never attack and never run away, so they make easy targets. Bots leave them alone.', hl: [196, 36, 180, 140] },
      { t: 230, text: 'Shoot one like an enemy: a cow takes about ' + shots('cow') + ' shots, a pig ' + shots('pig') + ' and a chicken ' + shots('chicken') + ' at base damage. A kill drops Meat and earns an upgrade point.', keys: ['Click'] },
      { t: 520, text: 'Select Meat in the hotbar and press E to eat it raw: it restores ' + S.MEAT.food + ' hunger and ' + S.MEAT.heal + ' health, far more than a berry. Cooking it first is better (next chapter).', keys: ['E'], hl: [96, 146, 208, 28] },
      { t: 700, text: 'A killed animal comes back somewhere else after about ' + Math.round(S.CRITTER_RESPAWN * S.TICK_MS / 1000) + ' seconds, so the herd never runs out.' },
    ],
    draw(t) {
      full(0);
      const kill = 400, SX = 100, SY = 152;
      ANI.forEach(([k, pts]) => {
        if (k === 'pig' && t >= kill && t < 700) return;
        const a = path(t, pts), b = path(t + 4, pts), dx = b.x - a.x, moving = Math.abs(dx) + Math.abs(b.y - a.y) > 0.05;
        put(sp.critter(k, (dx < 0 ? -1 : dx > 0 ? 1 : (k === 'cow' ? -1 : 1)), moving ? Math.floor(t / 6) & 1 : 0), a.x, a.y, k === 'pig' && t >= 700 ? pop(t, 700) : pop(t, 0));
      });
      const pig = path(t, ANI[1][1]);
      const P = { x: 90, y: 100 };
      tank('blue', P.x, P.y, Math.atan2(pig.y - P.y, pig.x - P.x), pop(t, 0), true);
      for (let i = 0; i < 3; i++) {                                    // three bullets, then the pig drops
        const t0 = 300 + i * 30, u = (t - t0) / 18;
        if (u >= 0 && u <= 1) put(sp.playerBullet(), P.x + (pig.x - P.x) * u, P.y + (pig.y - P.y) * u);
        if (t >= t0 + 18 && t < t0 + 28) ring(pig.x, pig.y, 6 + (t - t0 - 18), 1 - (t - t0 - 18) / 10, '255,70,50');
      }
      if (t >= 255 && t < 300) cursor(pig.x - 2, pig.y - 4, 1);
      if (t >= 318 && t < kill) {
        const hp = clamp(1 - (t - 318) / 82, 0, 1);                    // little health bar over the pig
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(pig.x - 10, pig.y - 22, 20, 4);
        ctx.fillStyle = hp > 0.5 ? '#2aa84a' : '#e0a020'; ctx.fillRect(pig.x - 9, pig.y - 21, 18 * hp, 2);
      }
      if (t >= kill && t < kill + 60) {
        const u = (t - kill) / 40;
        if (t < kill + 40) ring(pig.x, pig.y, 4 + (t - kill) * 0.6, 1 - u, '255,255,255');
        if (u >= 0 && u <= 1) { const e = ease(u); item('meat', pig.x + (SX + 9 - pig.x) * e, pig.y + (SY + 10 - pig.y) * e, 1, 22); }
        tag('+2 Meat', pig.x, pig.y - 30 - (t - kill) * 0.25, '#ffd36b', 1 - (t - kill) / 60);
        tag('+1 point', pig.x, pig.y - 42 - (t - kill) * 0.25, '#8fe3a0', 1 - (t - kill) / 60);
      }
      const eat = 560, sel = t >= 500 ? 0 : -1;
      hotbar(t, SX, SY, t >= kill + 40 ? [['meat', kill + 40]] : [], sel);
      if (t >= 500) {
        ePress(t, [eat], P.x, P.y - 34);
        if (t >= eat && t < eat + 70) tag('+' + S.MEAT.food + ' hunger  +' + S.MEAT.heal + ' hp', P.x + 30, P.y - 48 - (t - eat) * 0.2, '#8fe3a0', 1 - (t - eat) / 70);
      }
      if (t >= 700 && t < 760) ring(262, 138, 4 + (t - 700) * 0.4, 1 - (t - 700) / 60, '255,255,255');
    },
  });

  // Food: cooking at a campfire, jerky, bandage, torch (S.COOK, S.MEAT, S.TOOL, S.JERKY, S.BANDAGE, S.TORCH in core.js;
  // the Jerky / Bandage / Torch recipes in S.RECIPES). All numbers in the captions come from those tables.
  const recipeText = k => S.RECIPES.find(r => r.product[0] === S.ITEMS[k]).ing.map(([it, n]) => n + ' ' + it.name.toLowerCase()).join(' + ');
  const recipeYield = k => S.RECIPES.find(r => r.product[0] === S.ITEMS[k]).product[1];
  // a little crafting card: ingredient icons, an arrow, the product (all fade in together at t0)
  function craftCard(t, t0, x, y, ings, product, n) {
    const p = pop(t, t0, 14); if (p <= 0) return;
    ctx.globalAlpha = p; panel(x, y, 150 + ings.length * 26, 50);
    ings.forEach((k, i) => item(k, x + 22 + i * 26, y + 22, 1, 20));
    const ax = x + 22 + ings.length * 26 + 2;
    ctx.fillStyle = '#ffd36b'; ctx.fillRect(ax, y + 21, 16, 2); ctx.beginPath(); ctx.moveTo(ax + 20, y + 22); ctx.lineTo(ax + 14, y + 17); ctx.lineTo(ax + 14, y + 27); ctx.fill();
    item(product, ax + 42, y + 22, 1, 24);
    ctx.font = 'bold 8px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    if (n > 1) ctx.fillText('x' + n, ax + 56, y + 22);
    ctx.globalAlpha = 1;
  }
  CH.push({
    title: 'Food, Bandage & Torch', short: 'Food', len: 1640,
    steps: [
      { t: 0, text: 'Raw Meat and Fish can be cooked. Select one in your hotbar, stand beside a lit campfire and press E: one piece at a time turns into Cooked Meat or Cooked Fish.', keys: ['E'], hl: [166, 78, 44, 44] },
      { t: 300, text: 'Cooked food is worth more. Cooked Meat restores ' + S.COOK.meat.food + ' hunger and ' + S.COOK.meat.heal + ' health (raw: ' + S.MEAT.food + ' and ' + S.MEAT.heal + '). Cooked Fish restores ' + S.COOK.fish.food + ' and ' + S.COOK.fish.heal + ' (raw: ' + S.TOOL.fishFood + ' and ' + S.TOOL.fishHeal + ').', hl: [226, 30, 156, 60] },
      { t: 560, text: 'A campfire burns out after a while. If it is out, E only relights it and your food is kept. Press E again to cook.', keys: ['E'], hl: [166, 78, 44, 44] },
      { t: 820, text: 'No fire? Craft Jerky: ' + recipeText('jerky') + ' makes ' + recipeYield('jerky') + '. Each restores ' + S.JERKY.food + ' hunger and ' + S.JERKY.heal + ' health and needs no campfire. Salt is good for more than fishing rods now.', keys: ['Q'] },
      { t: 1080, text: 'Craft a Bandage (' + recipeText('bandage') + '). Select it and press E to heal ' + S.BANDAGE.heal + ' health at once. At full health nothing is used up.', keys: ['E'] },
      { t: 1340, text: 'Craft a Torch (' + recipeText('torch') + '). Keep it selected in the hotbar at night: you freeze ' + Math.round(S.TORCH.warmth * 100) + '% slower and a small area around you is lit.' },
    ],
    draw(t) {
      const night = t >= 1340 ? 1 : 0;
      full(night);
      const SX = 100, SY = 152, P = { x: 140, y: 100 }, F = { x: 188, y: 100 };

      if (t < 820) {                                            // ---- cooking at the campfire
        const out = t >= 560 && t < 640;                        // the fire has gone out until the first E in step 3
        if (!out) { ctx.fillStyle = 'rgba(255,150,40,0.13)'; ctx.beginPath(); ctx.arc(F.x, F.y, 62, 0, TAU); ctx.fill(); }
        put(sp.campfire(!out, Math.floor(t / 6) % 3), F.x, F.y, pop(t, 0));
        tank('blue', P.x, P.y, 0, pop(t, 0), true);
        const sel = t < 480 ? 0 : 2;
        const slots = [['meat', 0], t >= 140 ? ['cookedMeat', 140] : null, ['fish', 0], t >= 760 ? ['cookedFish', 760] : null];
        hotbar(t, SX, SY, slots, sel);
        ePress(t, t < 480 ? [110, 200] : [640, 740], P.x, P.y - 34);
        if (t >= 110 && t < 170) tag('+1 Cooked Meat', P.x, P.y - 50 - (t - 110) * 0.3, '#ffd36b', 1 - (t - 110) / 60);
        if (t >= 200 && t < 260) tag('+1 Cooked Meat', P.x, P.y - 50 - (t - 200) * 0.3, '#ffd36b', 1 - (t - 200) / 60);
        if (t >= 640 && t < 720) tag('Campfire relit. Food kept', P.x + 6, P.y - 50 - (t - 640) * 0.2, '#ffb36b', 1 - (t - 640) / 80);
        if (t >= 740 && t < 800) tag('+1 Cooked Fish', P.x, P.y - 50 - (t - 740) * 0.3, '#9fe3ff', 1 - (t - 740) / 60);
        const cp = pop(t, 300) * (1 - pop(t, 520, 20));         // comparison card in step 2
        if (cp > 0) {
          ctx.globalAlpha = cp; panel(226, 30, 156, 60);
          [['meat', S.MEAT.food, S.MEAT.heal, 'raw'], ['cookedMeat', S.COOK.meat.food, S.COOK.meat.heal, 'cooked']].forEach(([k, f, h, n], i) => {
            item(k, 244, 49 + i * 24, 1, 20);
            ctx.font = 'bold 8px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillStyle = i ? '#8fe3a0' : '#cfe0f5'; ctx.fillText(n + ': +' + f + ' hunger', 260, 45 + i * 24); ctx.fillText('+' + h + ' hp', 260, 55 + i * 24);
          });
          ctx.globalAlpha = 1;
        }
      } else if (t < 1080) {                                    // ---- jerky
        const Q = { x: 140, y: 118 };
        craftCard(t, 830, 110, 26, ['meat', 'salt'], 'jerky', recipeYield('jerky'));
        tank('blue', Q.x, Q.y, 0, 1, true);
        hotbar(t, SX, SY, [t >= 900 ? ['jerky', 900] : null], t >= 900 ? 0 : -1);
        ePress(t, [960], Q.x, Q.y - 34);
        if (t >= 960 && t < 1040) tag('+' + S.JERKY.food + ' hunger  +' + S.JERKY.heal + ' hp', Q.x + 96, Q.y - 6 - (t - 960) * 0.2, '#8fe3a0', 1 - (t - 960) / 80);
      } else if (t < 1340) {                                    // ---- bandage
        const Q = { x: 140, y: 118 };
        craftCard(t, 1090, 110, 26, ['leaf', 'stick'], 'bandage', 1);
        tank('blue', Q.x, Q.y, 0, 1, true);
        const hp = val(t, [[1080, 0.5], [1230, 0.5], [1250, 0.7], [1340, 0.7]]);
        bar(Q.x + 26, Q.y - 6, 84, hp, '#5fe07a', 'Health:' + Math.round(hp * 100), false, t);
        hotbar(t, SX, SY, [t >= 1150 ? ['bandage', 1150] : null], t >= 1150 ? 0 : -1);
        ePress(t, [1230], Q.x, Q.y - 34);
        if (t >= 1230 && t < 1310) tag('+' + S.BANDAGE.heal + ' hp', Q.x + 68, Q.y - 14 - (t - 1230) * 0.2, '#8fe3a0', 1 - (t - 1230) / 80);
      } else {                                                  // ---- torch at night
        const Q = { x: 140, y: 118 }, lit = pop(t, 1480, 30);
        craftCard(t, 1350, 110, 26, ['stick', 'coal'], 'torch', 1);
        if (lit > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          const gr = ctx.createRadialGradient(Q.x, Q.y, 3, Q.x, Q.y, 50);
          gr.addColorStop(0, 'rgba(255,190,90,' + 0.4 * lit + ')'); gr.addColorStop(1, 'rgba(255,120,30,0)');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(Q.x, Q.y, 50, 0, TAU); ctx.fill(); ctx.restore();
        }
        tank('blue', Q.x, Q.y, 0, 1, true);
        if (lit > 0) {                                           // flame beside the tank
          const f = 1 + 0.18 * Math.sin(t / 3.5);
          ctx.fillStyle = '#5a3a1a'; ctx.fillRect(Q.x + 14, Q.y - 7, 2, 6);
          ctx.fillStyle = '#ff8a1c'; ctx.beginPath(); ctx.ellipse(Q.x + 15, Q.y - 8, 2.6, 3.6 * f, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.ellipse(Q.x + 15, Q.y - 7, 1.3, 2 * f, 0, 0, TAU); ctx.fill();
        }
        const wa = val(t, [[1340, 0.9], [1480, 0.62], [1640, 0.62 - 0.16 * (1 - S.TORCH.warmth)]]);
        bar(Q.x + 34, Q.y - 6, 84, wa, '#ff8a4a', 'Warmth:' + Math.round(wa * 5000), false, t);
        hotbar(t, SX, SY, [t >= 1420 ? ['torch', 1420] : null], t >= 1480 ? 0 : -1);
        if (t >= 1480) tag('Torch: slower cold, lit', Q.x + 76, Q.y + 18, '#ffd36b', pop(t, 1480));
      }
    },
  });

  // Walls: buildable cover (S.WALL, the Wall recipe in S.RECIPES). The stage draws walls at 0.4 scale.
  const WK = 0.4;
  function wallAt(x, y, vert, p = 1) {
    const img = sp.wall(vert, 0), a0 = ctx.globalAlpha, w = img.width * WK, h = img.height * WK;
    ctx.globalAlpha = a0 * clamp(p);
    ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2 - (1 - clamp(p)) * 8), Math.round(w), Math.round(h));
    ctx.globalAlpha = a0;
  }
  function wallGhost(x, y, vert, a) {
    const hw = (vert ? S.WALL.thick : S.WALL.len) / 2 * WK, hh = (vert ? S.WALL.len : S.WALL.thick) / 2 * WK;
    ctx.fillStyle = 'rgba(120,255,140,' + 0.35 * a + ')'; ctx.fillRect(x - hw, y - hh, hw * 2, hh * 2);
    ctx.strokeStyle = 'rgba(160,255,175,' + 0.95 * a + ')'; ctx.lineWidth = 1; ctx.setLineDash([3, 2]);
    ctx.strokeRect(x - hw + 0.5, y - hh + 0.5, hw * 2 - 1, hh * 2 - 1); ctx.setLineDash([]);
  }
  const wallRecipe = S.RECIPES.find(r => r.product[0] === S.ITEMS.wall);
  CH.push({
    title: 'Walls', short: 'Walls', len: 960,
    steps: [
      { t: 0, text: 'Craft a Wall (' + wallRecipe.ing.map(([it, n]) => n + ' ' + it.name.toLowerCase()).join(' and ') + '), select it and press E. A green preview shows where it will go: in front of you, turned across the way you are looking.', keys: ['E'], hl: [40, 80, 80, 100] },
      { t: 210, text: 'Look left or right for an up-and-down wall, look up or down for a sideways one. A red preview means the spot is blocked: rock, a base, another wall or a tank.', keys: ['E'] },
      { t: 430, text: 'Bots cannot walk through a wall or see through it, so they cannot shoot you behind it either. Bullets bounce off, each hit wearing the wall down a little.' },
      { t: 700, text: 'Press F next to a wall to pick it up again. Walls are saved with your game.', keys: ['F'] },
    ],
    draw(t) {
      full(0);
      const P = path(t, [[0, 60, 130], [200, 60, 130], [260, 60, 70], [410, 60, 70], [450, 55, 130], [9999, 55, 130]]);
      const aimV = t < 210 ? 0 : t < 420 ? -Math.PI / 2 : 0;
      tank('blue', P.x, P.y, aimV, pop(t, 0), true);
      if (t < 130) { cursor(150, 130, 1); wallGhost(80, 130, true, pop(t, 20)); }
      if (t >= 130 && t < 740) wallAt(80, 130, true, pop(t, 130, 12));
      if (t >= 135 && t < 175) ring(80, 130, 4 + (t - 135) * 0.5, 1 - (t - 135) / 40, '255,255,255');
      if (t >= 260 && t < 340) { cursor(66, 24, 1); wallGhost(60, 50, false, pop(t, 270)); }
      if (t >= 340) wallAt(60, 50, false, pop(t, 340, 12));
      if (t >= 345 && t < 385) ring(60, 50, 4 + (t - 345) * 0.5, 1 - (t - 345) / 40, '255,255,255');
      if (t >= 100 && t < 140) keycap('E', P.x - 8, P.y - 34, 16, t >= 120 && t < 130);
      if (t >= 300 && t < 350) keycap('E', P.x - 8, P.y - 34, 16, t >= 335 && t < 345);
      if (t >= 235 && t < 262) { ctx.globalAlpha = 0.5; tag('look up', P.x + 28, P.y - 16, '#cfe0f5', 1, 8); ctx.globalAlpha = 1; }
      // a bot walks up, stops at the wall; a shot bounces back
      const B = path(t, [[440, 340, 130], [640, 100, 130], [9999, 100, 130]]);
      if (t >= 440) {
        tank('red', B.x, B.y, Math.PI, pop(t, 440));
        if (t >= 640) tag('blocked', B.x + 4, B.y - 18, '#ff9d94', Math.min(1, (t - 640) / 12) * (t < 760 ? 1 : 0.0), 8);
      }
      if (t >= 560 && t < 625) {
        const u = (t - 560) / 65, bx = u < 0.3 ? 55 + (74 - 55) * (u / 0.3) : 74 - (74 - 55) * ((u - 0.3) / 0.7);
        put(sp.playerBullet(), bx, 130);
      }
      if (t >= 588 && t < 612) ring(75, 130, 3 + (t - 588) * 0.4, 1 - (t - 588) / 24, '200,210,230');
      if (t >= 700 && t < 800) {
        keycap('F', P.x - 8, P.y - 34, 16, t >= 730 && t < 740);
        if (t >= 740) { ctx.globalAlpha = clamp(1 - (t - 740) / 20); wallAt(80, 130, true, 1); ctx.globalAlpha = 1; tag('+1 Wall', 130, 100 - (t - 740) * 0.3, '#8fe3a0', clamp(1 - (t - 740) / 50), 8); }
      }
    },
  });

  // Gear: hammer, chest, gold turret, boots, backpack (S.HAMMER, S.CHEST_SLOTS, S.GOLD_TURRET, S.GEAR and the
  // matching recipes in S.RECIPES).
  const need = k => S.RECIPES.find(r => r.product[0] === S.ITEMS[k]).ing.map(([it, n]) => n + ' ' + it.name.toLowerCase()).join(', ');
  function wallT(x, y, vert, tier) {
    const img = sp.wall(vert, tier), w = img.width * WK, h = img.height * WK;
    ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
  }
  function turretAt(x, y, gold, aim, p = 1) {
    if (p <= 0) return;
    const a0 = ctx.globalAlpha, img = sp.turretBase(gold ? 2 : 1);
    ctx.globalAlpha = a0 * clamp(p);
    ctx.drawImage(img, Math.round(x - img.ax), Math.round(y - img.ay - (1 - clamp(p)) * 12));
    sp.drawTurretTop(ctx, x, y - (1 - clamp(p)) * 12, aim, gold);
    ctx.globalAlpha = a0;
  }
  CH.push({
    title: 'Hammer, Chest & Gear', short: 'Gear', len: 1260,
    steps: [
      { t: 0, text: 'Craft a Hammer (' + need('hammer') + ') and select it. Press F next to a damaged wall or turret to repair ' + Math.round(S.HAMMER.repair * 100) + '% of its health per press. With nothing to repair, F picks buildings up as usual.', keys: ['F'], hl: [120, 70, 70, 90] },
      { t: 320, text: 'A Chest (' + need('chest') + ') is a placed storage box with ' + S.CHEST_SLOTS + ' slots. Select it and press E to place it, then E next to it to open it. Click stacks to move them, Shift+click sends a stack across. F picks up an empty chest.', keys: ['E', 'Shift'] },
      { t: 640, text: 'A Gold Turret (' + need('goldTurret') + ') has ' + S.GOLD_TURRET.hp + ' hp instead of 1000, reloads faster and watches ' + S.GOLD_TURRET.view + 'x as far around it. Hammer it like any turret.' },
      { t: 960, text: 'Boots (' + need('boots') + ') and a Backpack (' + need('backpack') + ') are worn with E and stay on for good, even after you die. Boots add a little speed; the backpack adds ' + S.GEAR.backpackSlots + ' inventory slots.', keys: ['E'] },
    ],
    draw(t) {
      full(0);
      if (t < 320) {                                     // hammer: two presses heal a cracked wall
        tank('blue', 100, 125, 0, pop(t, 0), true);
        item('hammer', 124, 108, pop(t, 10), 20);
        wallT(160, 125, true, t < 70 ? 2 : t < 120 ? 1 : 0);
        turretAt(260, 125, false, -Math.PI / 2, pop(t, 0));
        for (const [t0, x, y] of [[70, 160, 70], [120, 160, 70]]) {
          if (t >= t0 - 12 && t < t0 + 14) keycap('F', 92, 84, 16, t >= t0 && t < t0 + 8);
          if (t >= t0 && t < t0 + 50) tag('+' + Math.round(S.HAMMER.repair * 100) + '%', x + 22, y + 10 - (t - t0) * 0.35, '#8fe3a0', clamp(1 - (t - t0) / 50), 9);
        }
        if (t < 70) tag('cracked', 160, 66, '#ffb36b', pop(t, 20), 8);
        if (t >= 150) tag('picks up when full', 160, 66, '#cfe0f5', pop(t, 160) * clamp((300 - t) / 20), 8);
      } else if (t < 640) {                              // chest: place, open, move a stack across
        const u = t - 320;
        tank('blue', 110, 125, 0, 1, true);
        put(sp.chest(), 170, 125, pop(t, 350, 12));
        if (u >= 20 && u < 50) keycap('E', 102, 84, 16, u >= 30 && u < 40);
        if (u >= 90 && u < 125) keycap('E', 102, 84, 16, u >= 100 && u < 110);
        if (u >= 100) {
          const px = 215, py = 38;
          panel(px, py, 150, 100);
          tag('Chest', px + 75, py + 12, '#8fe3a0', 1, 9);
          const store = ['stone', 'wood', 'gold', 'meat', 'coal', 'berry'];
          for (let i = 0; i < 12; i++) {
            const sx = px + 12 + (i % 4) * 32, sy = py + 24 + Math.floor(i / 4) * 24;
            ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(sx, sy, 26, 20, 3); ctx.fill(); ctx.stroke();
            if (i < store.length && u >= 120 + i * 10) item(store[i], sx + 13, sy + 10, pop(t, 440 + i * 10, 10), 16);
          }
          if (u >= 230 && u < 300) {
            keycap('Shift', 222, 150, 16, u >= 245 && u < 285);
            tag('+ click: move a stack', 322, 158, '#cfe0f5', pop(t, 550), 8);
          }
        }
      } else if (t < 960) {                              // gold turret: more hp, longer sight
        const u = t - 640, a = pop(t, 650, 20);
        turretAt(110, 115, false, -0.6, pop(t, 650));
        turretAt(280, 115, true, -0.6, pop(t, 690));
        tag('Turret', 110, 82, '#e8eef8', a, 9);
        tag('Gold Turret', 280, 82, '#ffd84a', pop(t, 690), 9);
        if (u >= 80) { tag('hp 1000', 110, 150, '#ff9d94', pop(t, 720)); tag('hp ' + S.GOLD_TURRET.hp, 280, 150, '#8fe3a0', pop(t, 730)); }
        if (u >= 150) {
          dashRing(110, 115, 46, 0.7 * pop(t, 790));
          dashRing(280, 115, 46 * S.GOLD_TURRET.view, 0.7 * pop(t, 810));
          tag('sight', 110, 175, '#cfe0f5', pop(t, 790), 8);
          tag('sight x' + S.GOLD_TURRET.view, 280, 175, '#ffd84a', pop(t, 810), 8);
        }
        if (u >= 200) {
          const f = (n, x) => { const ph = (t * n) % 60; if (ph < 4) ring(x, 115, 6 + ph * 3, 1 - ph / 4, '255,220,120'); };
          f(1, 110); f(2, 280);
          tag('reload', 110, 135, '#cfe0f5', pop(t, 840) * 0.9, 8); tag('faster reload', 280, 135, '#ffd84a', pop(t, 840), 8);
        }
      } else {                                           // boots + backpack: E wears them for good
        const u = t - 960;
        const P = path(t, [[960, 110, 130], [1010, 110, 130], [1080, 330, 130], [9999, 330, 130]]);
        tank('blue', P.x, P.y, 0, 1, true);
        item('boots', 110, 78, pop(t, 965) * (u < 50 ? 1 : clamp(1 - (u - 50) / 12)), 30);
        item('backpack', 200, 78, pop(t, 975) * (u < 120 ? 1 : clamp(1 - (u - 120) / 12)), 30);
        if (u >= 20 && u < 50) keycap('E', 102, 90, 16, u >= 30 && u < 40);
        if (u >= 90 && u < 130) keycap('E', 192, 90, 16, u >= 100 && u < 110);
        if (u >= 60 && u < 125) {                         // speed lines while it runs
          for (let i = 0; i < 3; i++) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(P.x - 24 - ((t * 3 + i * 9) % 22), P.y - 6 + i * 6, 12, 2); }
          tag('a little faster', 220, 160, '#8fe3a0', pop(t, 1010) * clamp((u < 120 ? 1 : (150 - u) / 30)), 9);
        }
        if (u >= 140) {
          const n0 = S.INV_SIZE, n1 = S.INV_SIZE + S.GEAR.backpackSlots, a = pop(t, 1110);
          tag(n0 + ' slots', 120, 40, '#cfe0f5', a, 9); tag('-> ' + n1 + ' slots', 120, 58, '#8fe3a0', pop(t, 1135), 10);
          for (let i = 0; i < 20; i++) {
            const sx = 214 + (i % 10) * 15, sy = 34 + Math.floor(i / 10) * 17, extra = i >= 12;
            ctx.globalAlpha = (extra ? pop(t, 1135 + (i - 12) * 6, 10) : a);
            ctx.fillStyle = extra ? 'rgba(143,227,160,0.55)' : 'rgba(255,255,255,0.14)'; ctx.strokeStyle = extra ? '#8fe3a0' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(sx, sy, 13, 14, 2); ctx.fill(); ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
      }
    },
  });

  // Traps & Gate: spike trap, landmine, gate (S.SPIKE, S.MINE, S.GATE and their recipes in S.RECIPES).
  function scaled(img, x, y, k, p = 1) {
    if (p <= 0) return;
    const a0 = ctx.globalAlpha, w = img.width * k, h = img.height * k;
    ctx.globalAlpha = a0 * clamp(p);
    ctx.drawImage(img, Math.round(x - img.ax * k), Math.round(y - img.ay * k - (1 - clamp(p)) * 8), Math.round(w), Math.round(h));
    ctx.globalAlpha = a0;
  }
  function gateT(x, y, vert, p = 1) { scaled(sp.gate(vert, 0), x, y, WK, p); }
  CH.push({
    title: 'Traps & Gate', short: 'Traps', len: 1400,
    steps: [
      { t: 0, text: 'Craft a Spike Trap (' + need('spikeTrap') + '), select it and press E to lay it where you stand. An enemy tank that rolls over it takes ' + S.SPIKE.damage + ' damage, ignoring armor.', keys: ['E'], hl: [120, 95, 80, 70] },
      { t: 260, text: 'Bots cannot see traps, so they walk straight in. A trap rests ' + (S.SPIKE.every / 50) + ' s after each hit and wears out after ' + S.SPIKE.hits + ' hits. Your own team is never hurt, and a kill gives you an upgrade point.' },
      { t: 540, text: 'A Landmine (' + need('landmine') + ': gunpowder) waits until an enemy comes close. Then it blows up for ' + S.MINE.damage + ' damage to every enemy in the blast, and is gone.', keys: ['E'] },
      { t: 900, text: 'A Gate (' + need('gate') + ') is a wall for the enemy only. Your team, and your bullets, pass straight through; enemy tanks and enemy bullets are stopped. Use it once you start walling in an area.', keys: ['E'] },
      { t: 1200, text: 'Place them like a Wall or turret. F next to a trap or gate picks it up again (a mine only until it blows). Traps and gates are saved with your game.', keys: ['F'] },
    ],
    draw(t) {
      full(0);
      if (t < 540) {                                       // spike trap
        const P = path(t, [[0, 80, 130], [9999, 80, 130]]);
        tank('blue', P.x, P.y, 0, pop(t, 0), true);
        if (t >= 20 && t < 52) keycap('E', P.x - 8, P.y - 34, 16, t >= 34 && t < 44);
        scaled(sp.spikes(0), 160, 130, 0.55, pop(t, 46, 12));
        const hits = [257, 417], n = hits.filter(h => t >= h).length;
        const B = path(t, [[110, 360, 130], [330, 60, 130], [350, 60, 130], [550, 360, 130]]);
        if (t >= 110) {
          tank('red', B.x, B.y, t < 340 ? Math.PI : 0, pop(t, 110));
          hpbar(B.x, B.y, 1 - 0.15 * n);
          if (t >= 160 && t < 250) tag('does not see it', B.x, B.y - 32, '#ffb36b', Math.min(1, (t - 160) / 12) * clamp((250 - t) / 14), 8);
        }
        for (const h of hits) if (t >= h && t < h + 44) {
          ring(160, 130, 14 + (t - h) * 0.5, 1 - (t - h) / 44, '255,110,90');
          tag('-' + S.SPIKE.damage, 160, 100 - (t - h) * 0.35, '#ff9d94', 1 - (t - h) / 44, 9);
        }
        if (t >= 300 && t < 520) dashRing(160, 130, S.SPIKE.radius * 0.55, 0.5 * pop(t, 300) * clamp((520 - t) / 20));
      } else if (t < 900) {                                // landmine
        const u = t - 540;
        tank('blue', 80, 130, 0, 1, true);
        if (u >= 6 && u < 40) keycap('E', 72, 96, 16, u >= 18 && u < 28);
        const boom = 708, k = 0.7;
        if (t < boom + 22) scaled(sp.mine(), 200, 130, k, pop(t, 560, 12));
        const A = path(t, [[600, 370, 130], [700, 236, 130], [9999, 236, 130]]);
        const A2 = path(t, [[600, 392, 142], [700, 258, 142], [9999, 258, 142]]);
        const dmg = t >= boom ? S.MINE.damage / 100 : 0;
        if (t >= 600) {
          tank('red', A.x, A.y, Math.PI, pop(t, 600)); hpbar(A.x, A.y, 1 - dmg);
          tank('red', A2.x, A2.y, Math.PI, pop(t, 606)); hpbar(A2.x, A2.y, 1 - dmg);
        }
        if (t >= 580 && t < boom) { dashRing(200, 130, S.MINE.trigger * k, 0.55 * pop(t, 580)); tag('trigger', 200, 90, '#cfe0f5', pop(t, 600) * 0.9, 8); }
        if (t >= boom && t < boom + 40) {
          const v = (t - boom) / 40, r = S.MINE.blast * k * (0.35 + 0.65 * Math.min(1, v * 2.4));
          ctx.globalAlpha = 1 - v * 0.9;
          ctx.fillStyle = 'rgba(255,150,40,0.6)'; ctx.beginPath(); ctx.arc(200, 130, r, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(255,230,120,0.9)'; ctx.beginPath(); ctx.arc(200, 130, r * 0.55, 0, TAU); ctx.fill();
          ctx.globalAlpha = 1;
        }
        if (t >= boom && t < boom + 60) tag('-' + S.MINE.damage, 240, 108 - (t - boom) * 0.3, '#ff9d94', 1 - (t - boom) / 60, 10);
        if (t >= boom + 60) tag('blast ' + S.MINE.blast + ' px, then gone', 200, 60, '#ffd36b', pop(t, boom + 60), 8);
      } else {                                             // gate
        const u = t - 900;
        const P = path(t, [[900, 70, 110], [1090, 330, 110], [9999, 330, 110]]);
        tank('blue', P.x, P.y, 0, 1, true);
        if (u >= 6 && u < 40) keycap('E', 62, 76, 16, u >= 18 && u < 28);
        if (t < 1230) gateT(200, 130, true, pop(t, 920, 12));
        if (t >= 1000 && t < 1070) tag('passes', P.x, P.y - 30, '#8fe3a0', Math.min(1, (t - 1000) / 10) * clamp((1070 - t) / 14), 8);
        const R = path(t, [[1000, 390, 150], [1100, 226, 150], [9999, 226, 150]]);
        if (t >= 1000) tank('red', R.x, R.y, Math.PI, pop(t, 1000));
        if (t >= 1100) tag('blocked', R.x + 4, R.y - 20, '#ff9d94', Math.min(1, (t - 1100) / 12), 8);
        if (t >= 1130 && t < 1190) {                        // our bullet goes through, theirs would bounce
          const v = (t - 1130) / 60;
          put(sp.playerBullet(), 150 + v * 150, 110);
        }
        if (t >= 1200) {
          keycap('F', P.x - 8, P.y - 34, 16, t >= 1230 && t < 1240);
          if (t >= 1230) { ctx.globalAlpha = clamp(1 - (t - 1230) / 20); gateT(200, 130, true, 1); ctx.globalAlpha = 1; tag('+1 Gate', 200, 100 - (t - 1230) * 0.3, '#8fe3a0', clamp(1 - (t - 1230) / 50), 8); }
        }
      }
    },
  });

  // ---------- bots ----------
  const MAZE = ['################', '#.....#........#', '#.###.#.######.#', '#.#...#......#.#', '#.#.#.######.#.#', '#...#........#.#', '################'];
  const cc = (c, r) => ({ x: 16 + c * CELL + CELL / 2, y: 20 + r * CELL + CELL / 2 });
  function route(corners) {            // straight legs between corner cells -> every cell on the way
    const cells = [corners[0]], at = [0];
    for (let i = 1; i < corners.length; i++) {
      let [c, r] = corners[i - 1]; const [c2, r2] = corners[i];
      while (c !== c2 || r !== r2) { c += Math.sign(c2 - c); r += Math.sign(r2 - r); cells.push([c, r]); }
      at.push(cells.length - 1);
    }
    return { corners, cells, at };
  }
  function walker(R, t0, per, t) {     // where a bot following route R is at time t
    const n = R.cells.length, u = Math.max(0, (t - t0) / per), i = Math.min(Math.floor(u), n - 1), j = Math.min(i + 1, n - 1);
    const a = cc(...R.cells[i]), b = cc(...R.cells[j]), f = i === j ? 0 : u - i, k = i === j ? Math.max(0, i - 1) : i;
    const p = cc(...R.cells[k]);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, n: t < t0 ? 0 : Math.min(Math.floor(u) + 1, n), aim: Math.atan2(b.y - p.y, b.x - p.x) };
  }
  function goalRing(R, t0, per, t, col) {   // ring on the next corner the bot has not reached yet
    for (let k = 1; k < R.corners.length; k++)
      if (t0 + R.at[k] * per > t) { const p = cc(...R.corners[k]); ring(p.x, p.y, 8 + 2 * Math.sin(t / 5), 0.9, col); tag('goal', p.x, p.y - 17, '#fff', 0.9, 8); return; }
  }
  function dashRing(x, y, r, a) {
    ctx.save(); ctx.beginPath(); ctx.rect(16, 20, 368, 161); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,' + a + ')'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
  }
  function hpbar(x, y, f) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 13, y - 22, 26, 4);
    ctx.fillStyle = f > 0.5 ? '#5fe07a' : f > 0.25 ? '#ffd84a' : '#ff6a5e'; ctx.fillRect(x - 12, y - 21, 24 * f, 2);
  }
  // Wall types, decoy and bed (S.WOOD_WALL, S.GOLD_WALL, S.DECOY and their recipes in S.RECIPES).
  function wallK(x, y, kind, p = 1) {
    if (p <= 0) return;
    const img = sp.wall(true, 0, kind), w = img.width * WK, h = img.height * WK, a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * clamp(p);
    ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2 - (1 - clamp(p)) * 8), Math.round(w), Math.round(h));
    ctx.globalAlpha = a0;
  }
  CH.push({
    title: 'Wall Types, Decoy & Bed', short: 'Decoy', len: 1500,
    steps: [
      { t: 0, text: 'A Wood Wall (' + need('woodWall') + ') is a cheap wall with only ' + S.WOOD_WALL.hp + ' hp. A Gold Wall (' + need('goldWall') + ') has the same shape but ' + S.GOLD_WALL.hp + ' hp, against ' + S.WALL.hp + ' for stone. Place, repair and pick them up like a Wall.', keys: ['E'], hl: [120, 45, 160, 120] },
      { t: 340, text: 'A Decoy (' + need('decoy') + ') is a dummy that never shoots back. Bots shoot at it, and pick it over you unless you are much closer, which buys you time. It has ' + S.DECOY.hp + ' hp. Place it with E, repair it with a Hammer.', keys: ['E'], hl: [135, 70, 70, 80] },
      { t: 860, text: 'A Bed (' + need('bed') + ') lets you sleep through the night. Place it with E, then press E next to it after dark to wake up at the start of the next day. By day it does nothing.', keys: ['E'] },
      { t: 1250, text: 'F picks a decoy or bed up again. Wood walls, gold walls, decoys and beds are saved with your game.', keys: ['F'] },
    ],
    draw(t) {
      if (t < 340) {                                       // the three wall types side by side
        full(0);
        const P = path(t, [[0, 70, 150], [9999, 70, 150]]);
        tank('blue', P.x, P.y, 0, pop(t, 0), true);
        const kinds = [['wood', 150, S.WOOD_WALL.hp, '#e0a96a', 30], ['stone', 200, S.WALL.hp, '#d5d9e4', 100], ['gold', 250, S.GOLD_WALL.hp, '#ffd84a', 170]];
        for (const [k, x, hp, col, t0] of kinds) {
          wallK(x, 100, k === 'stone' ? undefined : k, pop(t, t0, 12));
          const a = pop(t, t0 + 14, 12);
          tag(k, x, 48, col, a, 9);
          ctx.globalAlpha = a; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 21, 150, 42, 6);
          ctx.fillStyle = col; ctx.fillRect(x - 20, 151, 40 * hp / S.GOLD_WALL.hp, 4); ctx.globalAlpha = 1;
          tag(hp + ' hp', x, 166, col, a, 8);
        }
      } else if (t < 860) {                                // decoy soaks up a bot's fire
        full(0);
        const P = path(t, [[340, 70, 150], [9999, 70, 150]]);
        tank('blue', P.x, P.y, 0, 1, true);
        if (t >= 350 && t < 390) keycap('E', P.x - 8, P.y - 34, 16, t >= 365 && t < 375);
        put(sp.decoy(), 170, 112, pop(t, 372, 16));
        if (t >= 380) tank('red', 330, 112, Math.PI, pop(t, 380));
        const hits = t < 450 ? 0 : Math.min(7, Math.floor((t - 450) / 60) + 1);
        if (t >= 390) hpbar(170, 102, 1 - 0.1 * hits);
        if (t >= 450) {
          const k = (t - 450) % 60, bx = 318 - (318 - 184) * (k / 52);
          if (k < 52) put(sp.bullet('red'), bx, 108);
          if (k >= 52) ring(180, 108, 3 + (k - 52) * 0.9, 1 - (k - 52) / 8, '255,200,120');
        }
        if (t >= 450 && t < 640) tag('shoots the decoy', 300, 80, '#ffb36b', Math.min(1, (t - 450) / 14) * clamp((640 - t) / 14), 8);
        if (t >= 660) tag('you are safe', P.x, P.y - 24, '#8fe3a0', pop(t, 660, 14), 8);
      } else {                                             // sleep through the night
        const night = t < 1080 ? 1 : clamp(1 - (t - 1080) / 40);
        full(night);
        const P = path(t, [[860, 60, 125], [950, 150, 125], [9999, 150, 125]]);
        tank('blue', P.x, P.y, 0, 1, true);
        const bedOn = t < 1290 ? 1 : clamp(1 - (t - 1290) / 20);
        if (t >= 880 && t < 1290 + 20) { ctx.globalAlpha = bedOn; put(sp.bed(), 200, 125, pop(t, 880, 14)); ctx.globalAlpha = 1; }
        if (t < 1080) tag('night', 340, 40, '#9fb4ff', clamp((t - 860) / 20), 9);
        if (t >= 990 && t < 1030) keycap('E', P.x - 8, P.y - 34, 16, t >= 1005 && t < 1015);
        if (t >= 1015 && t < 1085) for (let i = 0; i < 3; i++) {
          const u = clamp((t - 1015 - i * 14) / 40);
          if (u > 0 && u < 1) tag('z', 200 + i * 7, 100 - u * 26, '#cfe0f5', Math.sin(u * Math.PI), 8 + i * 2);
        }
        if (t >= 1085) tag('morning!', 200, 60, '#ffd84a', pop(t, 1085, 14) * clamp((1230 - t) / 14), 10);
        if (t >= 1250 && t < 1330) {
          keycap('F', P.x - 8, P.y - 34, 16, t >= 1280 && t < 1290);
          if (t >= 1290) tag('+1 Bed', 200, 100 - (t - 1290) * 0.3, '#8fe3a0', clamp(1 - (t - 1290) / 40), 8);
        }
      }
    },
  });

  const RA = route([[1, 1], [5, 1], [5, 5], [12, 5], [12, 3], [7, 3], [7, 1], [14, 1], [14, 5]]);
  const RB = route([[5, 3], [3, 3], [3, 5], [1, 5], [1, 2]]);
  const RC = route([[12, 5], [10, 5]]);

  CH.push({
    title: 'Bots: Movement', short: 'Roam', len: 700,
    steps: [
      { t: 0, text: 'Bots follow the corridors cell by cell, always along the shortest path to wherever they are heading.' },
      { t: 180, text: 'They pick the nearest place their team has not visited for a while (blue tint = visited), so they sweep side corridors and dead ends instead of all walking the main routes.' },
      { t: 380, text: 'Each bot claims its own goal, so teammates spread out instead of bunching up. They also nudge away from each other, and from you.' },
      { t: 490, text: 'Every now and then a bot stops at a bush, lake, tree or rock as if gathering, then wanders on.' },
    ],
    draw(t) {
      full(0);
      MAZE.forEach((row, r) => { for (let c = 0; c < 16; c++) if (row[c] === '#') wall(16 + c * CELL, 20 + r * CELL, CELL, CELL, pop(t, c * 2)); });
      const A = walker(RA, 10, 10, t), B = walker(RB, 400, 10, t), C = walker(RC, 500, 10, t);
      ctx.fillStyle = 'rgba(90,130,255,0.35)';
      for (const [w, R] of [[A, RA], [B, RB]])
        for (let i = 0; i < w.n; i++) { const c = R.cells[i]; ctx.fillRect(16 + c[0] * CELL, 20 + c[1] * CELL, CELL, CELL); }
      if (t >= 180 && t < 380) goalRing(RA, 10, 10, t, '255,211,107');
      if (t >= 400 && t < 490) goalRing(RB, 400, 10, t, '120,220,255');
      if (t >= 330 && t < 380) tag('dead end too', 318, 146, '#ffd36b', 1 - Math.abs(t - 355) / 25, 8);
      put(sp.bush(), cc(9, 5).x, cc(9, 5).y, pop(t, 490));
      tank('blue', A.x, A.y, A.aim, pop(t, 0));
      tank('blue', B.x, B.y, B.aim, pop(t, 392));
      tank('blue', C.x, C.y, C.aim, pop(t, 494));
      if (t >= 530) tag('gathering...', C.x - 10, C.y - 22, '#cfe0f5', pop(t, 530), 8);
    },
  });

  CH.push({
    title: 'Bots: Combat', short: 'Fight', len: 1160,
    steps: [
      { t: 0, text: 'A bot sees about one screen around it, and needs a clear line of sight to shoot. Walls block its view.' },
      { t: 200, text: 'After a short reaction delay it opens fire, aiming a little ahead of a moving target, with some aim error.' },
      { t: 400, text: 'In a fight it strafes sideways, keeps its favourite distance, and backs off if you get too close.' },
      { t: 600, text: 'Now and then it sidesteps an incoming bullet. Better shooters dodge more often.' },
      { t: 720, text: 'When badly hurt it flees, sometimes hiding in a cave, and the enemy chases the last spot it saw it.' },
      { t: 920, text: 'Check health bars: a shield means Armor (less damage from ramming, not bullets) and a green + means Regeneration. The number is its points.' },
    ],
    draw(t) {
      if (t >= 920) {                      // health bar markers
        full(0);
        [[80, 2, 0, 'Armor'], [195, 0, 1, 'Regen'], [320, 1, 3, 'Both']].forEach(([x, a, r, name]) => {
          ctx.save(); ctx.translate(x, 100); ctx.scale(2, 2);
          tank('red', 0, 0, Math.PI / 2);
          ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(-11, -15, 22, 4);
          ctx.fillStyle = 'green'; ctx.fillRect(-10, -14, 20, 2);
          S.drawBarBadges(ctx, 0, 0, a, r);
          ctx.restore();
          tag(name, x, 150, '#fff');
        });
        return;
      }
      full(0);
      wall(190, 20, 23, 92);
      if (t >= 700) { ctx.globalAlpha = pop(t, 700); ctx.fillStyle = '#000'; ctx.fillRect(39, 135, 23, 23); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.strokeRect(39.5, 135.5, 22, 22); ctx.globalAlpha = 1; }
      const B = path(t, [[0, 110, 70], [60, 110, 70], [100, 110, 150], [400, 110, 150], [420, 132, 150], [450, 132, 122], [480, 132, 172], [510, 132, 140],
        [520, 132, 140], [570, 60, 150], [600, 150, 150], [650, 150, 150], [660, 150, 118], [720, 150, 118], [800, 50, 146], [9999, 50, 146]]);
      const R = path(t, [[0, 290, 70], [60, 290, 70], [100, 290, 150], [230, 290, 150], [330, 290, 100], [400, 290, 150], [520, 290, 150], [570, 215, 150],
        [600, 290, 150], [720, 290, 150], [820, 130, 150], [9999, 130, 150]]);
      const bAlpha = t >= 800 ? 0 : 1;
      const bAim = t >= 720 ? Math.PI : Math.atan2(R.y - B.y, R.x - B.x), rAim = t >= 800 ? Math.PI : Math.atan2(B.y - R.y, B.x - R.x);
      if (t < 200) {                                    // line of sight
        const clear = t >= 100;
        ctx.strokeStyle = clear ? 'rgba(90,230,90,0.85)' : 'rgba(255,120,100,0.85)'; ctx.lineWidth = 1.5; ctx.setLineDash(clear ? [] : [4, 3]);
        ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(R.x, R.y); ctx.stroke(); ctx.setLineDash([]);
        tag(clear ? 'clear shot' : 'view blocked', 200, clear ? 134 : 60, clear ? '#8fe3a0' : '#ff9a8a', pop(t, 20));
      }
      if (t >= 400 && t < 600) dashRing(R.x, R.y, 160, 0.35 * pop(t, 400));
      tank('red', R.x, R.y, rAim, pop(t, 10));
      if (bAlpha) tank('blue', B.x, B.y, bAim, pop(t, 0));
      if (t >= 210 && t < 250) tag('!', B.x, B.y - 22, '#ffd36b', 1 - (t - 210) / 40, 12);
      if (t >= 240 && t < 316) { ring(290, 107.5, 5, 0.8, '255,211,107'); tag('aims ahead', 290, 90, '#ffd36b', 0.9, 8); }
      if (t >= 270 && t < 315) { const b = path(t, [[270, 110, 150], [315, 290, 107.5]]); put(sp.bullet('blue'), b.x, b.y); }
      if (t >= 315 && t < 345) ring(R.x, R.y, 4 + (t - 315) * 0.6, 1 - (t - 315) / 30, '255,120,100');
      if (t >= 430 && t < 500) tag('strafe', B.x, B.y - 22, '#ffd36b', 1 - Math.abs(t - 465) / 35, 8);
      if (t >= 525 && t < 570) tag('too close, back off', B.x + 10, B.y - 22, '#ffd36b', 1 - Math.abs(t - 548) / 25, 8);
      if (t >= 640 && t < 700) { const b = path(t, [[640, 276, 150], [700, 40, 150]]); put(sp.bullet('red'), b.x, b.y); }
      if (t >= 652 && t < 700) tag('dodge!', 150, 98, '#ffd36b', 1 - Math.abs(t - 676) / 24, 9);
      if (t >= 720 && bAlpha) hpbar(B.x, B.y, 0.18);
      if (t >= 800 && t < 860) tag('hidden', 50, 126, '#cfe0f5', 1 - (t - 800) / 60, 8);
      if (t >= 830) tag('?', 130, 128, '#ffd36b', pop(t, 830), 14);
    },
  });

  CH.push({
    title: 'Bots: Needs', short: 'Needs', len: 820,
    steps: [
      { t: 0, text: 'Bots get hungry, thirsty and cold too. When a stat runs low they walk to a lake or a bush, drink or eat, and carry a few spares.' },
      { t: 380, text: 'At night they look for warmth: a lit campfire, a cave or their own base, and wait there until morning. A bot with an empty stat slowly loses health.' },
    ],
    draw(t) {
      const night = clamp((t - 380) / 60);
      const hu = val(t, [[0, 0.5], [210, 0.3], [330, 0.9], [820, 0.85]]);
      const th = val(t, [[0, 0.55], [60, 0.22], [70, 0.22], [150, 0.8], [820, 0.75]]);
      const wa = val(t, [[0, 0.85], [380, 0.85], [500, 0.3], [560, 0.3], [640, 0.85], [820, 0.9]]);
      ctx.globalAlpha = pop(t, 0); panel(10, 14, 172, 100);
      [['Hunger', hu, '#ffb454'], ['Thirst', th, '#6cb8ff'], ['Warmth', wa, wa < 0.25 ? '#bfe6ff' : '#ff8a4a']]
        .forEach(([n, v, c], i) => bar(20, 22 + i * 20, 152, v, c, n + ':' + Math.round(v * 100), v < 0.25, t));
      ctx.fillStyle = '#aab4c8'; ctx.font = '8px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('carrying:', 20, 92);
      ctx.globalAlpha = 1;
      if (t >= 170) { item('water', 82, 92, 1, 14); ctx.fillStyle = '#fff'; ctx.fillText('x2', 92, 92); }
      if (t >= 330) { item('berry', 122, 92, 1, 14); ctx.fillStyle = '#fff'; ctx.fillText('x2', 132, 92); }
      ground(night, 200, 20, 8, 7);
      put(sp.bush(), 240, 70, pop(t, 10)); put(sp.lake(), 240, 130, pop(t, 20));
      if (t >= 380) {
        const p = pop(t, 390);
        ctx.globalAlpha = p; ctx.fillStyle = '#000'; ctx.fillRect(338, 112, 23, 23); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.strokeRect(338.5, 112.5, 22, 22); ctx.globalAlpha = 1;
        tag('cave', 349, 146, '#cfe0f5', p, 8);
        const fp = pop(t, 400);
        ctx.save(); ctx.beginPath(); ctx.rect(200, 20, 184, 161); ctx.clip();
        ctx.fillStyle = 'rgba(255,150,40,' + 0.14 * fp + ')'; ctx.beginPath(); ctx.arc(345, 62, 100, 0, TAU); ctx.fill(); ctx.restore();
        put(sp.campfire(true, Math.floor(t / 6) % 3), 345, 62, fp);
      }
      const P = path(t, [[0, 300, 110], [50, 268, 128], [170, 268, 128], [210, 262, 84], [380, 262, 84], [440, 325, 88], [9999, 325, 88]]);
      const tx = t < 190 ? 240 : t < 400 ? 240 : 345, ty = t < 190 ? 130 : t < 400 ? 70 : 62;
      tank('blue', P.x, P.y, Math.atan2(ty - P.y, tx - P.x), pop(t, 0));
      for (const a of [70, 110, 150]) if (t >= a && t < a + 30) tag('+', 252, 112 - (t - a) * 0.5, '#6cb8ff', 1 - (t - a) / 30, 12);
      for (const a of [230, 270, 310]) if (t >= a && t < a + 30) tag('+', 252, 66 - (t - a) * 0.5, '#ff8a8a', 1 - (t - a) / 30, 12);
    },
  });

  const ARCH = [    // name, share of the army (%), preferred fight range on the stage, what it likes to upgrade
    ['rusher', 16, 45, 'Body Damage + Armor'],
    ['sniper', 18, 129, 'Bullet Damage + Reload'],
    ['tank', 14, 83, 'Max Health, Armor, Regen'],
    ['scavenger', 20, 105, 'Speed (loves gathering)'],
    ['balanced', 32, 87, 'a bit of everything'],
  ];
  const ANG = [30, 180, -40, 20, 215];
  CH.push({
    title: 'Bots: Types', short: 'Types', len: 1560,
    steps: [
      { t: 0, text: 'Every bot has a name and a fixed personality, set by its team and number, so the same bot plays the same way every session. Each type has its own tank: rushers an arrowhead hull with a short cannon, snipers a slim hull with a long scoped barrel, tanks a wide treaded hull, scavengers a brass barrel, balanced bots a teal trim.' },
      { t: 250, text: 'It sets how far away a bot likes to fight: rushers charge in close, snipers hang back, and the rest sit in between.' },
      { t: 500, text: 'Personality also decides what a bot upgrades. Balanced bots are the most common, about a third of the army.' },
      { t: 760, text: 'On top of that, a bot may have a style. Yellow spikes ram (they flash first), a sandbag ring camps and shoots, white stripes run in and out.' },
      { t: 980, text: 'A white flag marks a coward. It runs from fair fights, but jumps in when you are hurt or a teammate is already shooting at you.' },
      { t: 1180, text: 'Bots hold grudges. When one dies it remembers who killed it, hunts that bot down, and gets revenge if it can. Gold text with a red target means a bot is hunting YOU. Bots that keep dying also change style: a failed rammer may start running, a camper may start charging.' },
    ],
    draw(t) {
      if (t >= 1180) {                     // grudge: a bot walks toward you with a target mark on its name
        full(0);
        const bx = 50 + 190 * ease(clamp((t - 1220) / 260)), nm = S.botName('red', 34), pr = pop(t, 1180);
        ctx.globalAlpha = 0.5 * pr; ctx.strokeStyle = '#ff2a2a'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.moveTo(50, 110); ctx.lineTo(bx, 110); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        tank('red', bx, 110, 0, pr, false, 'rusher');
        tag(nm, bx, 82, '#ffd400', pr, 8);
        ctx.strokeStyle = '#ff2a2a'; ctx.lineWidth = 1.5; ctx.globalAlpha = pr;
        const mx = bx - ctx.measureText(nm).width / 2 - 8;
        ctx.beginPath(); ctx.arc(mx, 82, 4, 0, TAU); ctx.moveTo(mx - 7, 82); ctx.lineTo(mx + 7, 82); ctx.moveTo(mx, 75); ctx.lineTo(mx, 89); ctx.stroke(); ctx.globalAlpha = 1;
        tank('blue', 330, 110, Math.PI, pop(t, 1190), true);
        tag('you', 330, 136, '#fff', pop(t, 1195), 8);
        tag('remembers who killed it', 200, 28, '#cfe0f5', pop(t, 1210), 8);
        if (t > 1480) tag('revenge!', 200, 170, '#ff7bd5', pop(t, 1480), 10);
        return;
      }
      if (t >= 760) {                      // play style markings
        full(0);
        [[55, 'rammer', 'Rammer'], [150, 'camper', 'Camper'], [250, 'runner', 'Runner'], [345, 'coward', 'Coward']].forEach(([x, k, name], i) => {
          const pp = t >= 980 || i < 3 ? 1 : 0;
          if (!pp) return;
          ctx.save(); ctx.translate(x, 100); ctx.scale(2, 2);
          tank('red', 0, 0, Math.PI / 2); S.drawStyle(ctx, 0, 0, k);
          ctx.restore();
          tag(name, x, 150, '#fff', i === 3 ? pop(t, 980) : 1);
        });
        return;
      }
      if (t < 500) full(0);
      if (t < 250) {
        ARCH.forEach((a, i) => {
          const x = 60 + i * 70, p = pop(t, 10 + i * 25);
          tank('blue', x, 100, 0, p, false, a[0]);
          tag(a[0], x, 128, '#fff', p, 8);
        });
      } else if (t < 500) {
        const cx = 200, cy = 100;
        ARCH.forEach((a, i) => dashRing(cx, cy, a[2], 0.3 * pop(t, 250 + i * 12)));
        tank('red', cx, cy, 0, pop(t, 250));
        tag('you', cx, cy + 22, '#fff', pop(t, 255), 8);
        ARCH.forEach((a, i) => {
          const r = a[2] + 0, x = cx + r * Math.cos(ANG[i] * Math.PI / 180), y = cy + r * Math.sin(ANG[i] * Math.PI / 180), p = pop(t, 270 + i * 20);
          tank('blue', x, y, Math.atan2(cy - y, cx - x), p, false, a[0]);
          tag(a[0], x, y + 21, '#fff', p, 8);
        });
      } else {
        ctx.globalAlpha = pop(t, 500); panel(10, 8, 380, 190); ctx.globalAlpha = 1;
        ctx.font = '8px monospace'; ctx.fillStyle = '#aab4c8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.globalAlpha = pop(t, 505); ctx.fillText('type', 66, 24); ctx.fillText('share', 140, 24); ctx.fillText('likes to upgrade', 250, 24); ctx.globalAlpha = 1;
        ARCH.forEach((a, i) => {
          const y = 34 + i * 31, p = pop(t, 515 + i * 14);
          ctx.globalAlpha = p;
          tank('blue', 38, y + 14, 0, 1, false, a[0]);
          ctx.font = 'bold 9px monospace'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(a[0], 66, y + 14);
          ctx.fillStyle = '#7fb0ff'; ctx.fillRect(140, y + 10, a[1] * 2.2 * p, 8);
          ctx.font = '8px monospace'; ctx.fillStyle = '#cfe0f5'; ctx.fillText(a[1] + '%', 146 + a[1] * 2.2, y + 14);
          ctx.fillStyle = '#ffd36b'; ctx.fillText(a[3], 250, y + 14);
          ctx.globalAlpha = 1;
        });
      }
    },
  });

  CH.push({
    title: 'Map & Tips', short: 'Map', len: 900,
    steps: [
      { t: 0, text: 'The minimap at the bottom-right shows nearby walls and paths. Blue dots are your team, red dots are enemies.' },
      { t: 200, text: 'Hold M to zoom the minimap way out and scout the area around you.', keys: ['M'] },
      { t: 520, text: 'A cave looks pitch black from the outside, and enemies inside one do not show on your map. Step in to see.', hl: [175, 42, 16, 16] },
      { t: 700, text: 'Press Esc to pause, rebind keys under Controls, or quit to the title. Good luck out there!', keys: ['Esc'] },
    ],
    draw(t) {
      const x0 = 125, y0 = 28, SZ = 150, cx = x0 + SZ / 2, cy = y0 + SZ / 2;
      const z = val(t, [[0, 0], [220, 0], [280, 1], [440, 1], [500, 0], [9999, 0]]);
      const px = 16.7 + (7.9 - 16.7) * z;
      ctx.globalAlpha = pop(t, 0); panel(x0 - 6, y0 - 6, SZ + 12, SZ + 12);
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, SZ, SZ); ctx.clip();
      const COL = ['#5b6a8e', '#111a2c', '#03050a'];
      for (let i = -10; i <= 10; i++)
        for (let j = -10; j <= 10; j++) {
          const c = i === 3 && j === -2 ? 2 : ((i & 1) === 0 && (j & 1) === 0) || hash(i + 20, j + 20) === 0 ? 0 : 1;
          ctx.fillStyle = COL[c]; ctx.fillRect(Math.round(cx + (i - 0.5) * px), Math.round(cy + (j - 0.5) * px), Math.ceil(px), Math.ceil(px));
        }
      const dot = (i, j, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(cx + i * px) - 1.5, Math.round(cy + j * px) - 1.5, 3, 3); };
      [[-2, 1], [-1, -3], [3, 3], [-4, -1], [-7, 2], [6, -3]].forEach(d => dot(d[0], d[1], '#7fb0ff'));
      [[4, -1], [5, 3], [-6, -5], [8, 1], [2, 7], [-8, 6]].forEach(d => dot(d[0], d[1], '#ff7b72'));
      ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
      tag('YOU', cx, y0 + SZ + 16, '#fff', pop(t, 20));
      if (t >= 200) {
        const down = t >= 220 && t < 440;
        ctx.globalAlpha = pop(t, 200); keycap('M', 310, 76, 36, down); ctx.globalAlpha = 1;
        if (down) tag('hold', 328, 124, '#ffd36b');
      }
      if (t >= 520 && t < 700) tag('cave', cx + 3 * px, cy - 2 * px - 14, '#ffd36b', pop(t, 520));
      if (t >= 700) {
        const p = pop(t, 700, 20);
        ctx.fillStyle = 'rgba(8,14,30,' + 0.7 * p + ')'; ctx.fillRect(0, 0, W, H);
        ['Resume', 'Controls', 'Quit to Title'].forEach((s, i) => {
          ctx.globalAlpha = p; ctx.fillStyle = 'rgb(20,28,48)'; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.roundRect(140, 50 + i * 38, 120, 28, 4); ctx.fill(); ctx.stroke();
          ctx.fillStyle = 'rgb(215,225,240)'; ctx.font = '10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(s, 200, 64 + i * 38); ctx.globalAlpha = 1;
        });
      }
    },
  });

  // ---------- the screen ----------
  function box(b, hot, active) {
    g.color(active ? 'rgb(255,211,107)' : hot ? 'rgb(90,230,90)' : 'rgba(255,255,255,0.3)');
    g.rect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
    g.color(active ? 'rgb(60,50,20)' : hot ? 'rgb(20,60,30)' : 'rgb(20,28,48)');
    g.rect(b.x, b.y, b.w, b.h);
  }
  function wrap(s, maxW) {
    const out = []; let line = '';
    for (const word of s.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > maxW) { out.push(line); line = word; } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  class TutorialScreen {
    enter() { this.go(0); }
    exit() {}
    update() { if (!this.paused && this.t < CH[this.i].len) this.t++; }
    onWheel() {}

    go(i) { this.i = i; this.t = 0; this.paused = false; }
    stepAt(t) { const s = CH[this.i].steps; let k = 0; for (let n = 0; n < s.length; n++) if (s[n].t <= t) k = n; return k; }
    next() {
      const ch = CH[this.i], k = this.stepAt(this.t);
      if (k < ch.steps.length - 1) this.t = ch.steps[k + 1].t;
      else if (this.i < CH.length - 1) this.go(this.i + 1);
      else Screens.pop();
    }
    prev() {
      const ch = CH[this.i], k = this.stepAt(this.t);
      if (this.t - ch.steps[k].t > 60) this.t = ch.steps[k].t;
      else if (k > 0) this.t = ch.steps[k - 1].t;
      else if (this.i > 0) this.go(this.i - 1);
      else this.t = 0;
    }
    replay() { this.t = 0; this.paused = false; }

    // Most lines any caption of this chapter wraps to at this card width (cached). The card is sized
    // for it, so long captions are never cut off and the buttons do not jump between steps.
    maxLines(textW) {
      const c = this._ml;
      if (c && c.i === this.i && c.w === textW) return c.n;
      const prev = ctx.font;
      ctx.font = '14px monospace';
      let n = 1;
      for (const st of CH[this.i].steps) n = Math.max(n, wrap(st.text, textW).length);
      ctx.font = prev;
      this._ml = { i: this.i, w: textW, n };
      return n;
    }

    layout() {
      const cw = Math.min(640, view.w - 40);
      const cardH = Math.max(118, 46 + (this.maxLines(cw - 28) - 1) * 20 + 16);   // 118 holds 4 lines
      const k = Math.max(0.5, Math.min((view.w - 40) / W, (view.h - 200 - cardH) / H, 2.4));
      const sw = W * k, sh = H * k, sx = Math.round((view.w - sw) / 2), sy = 100;
      const tl = { x: sx, y: Math.round(sy + sh + 12), w: sw, h: 10 };
      const card = { x: Math.round((view.w - cw) / 2), y: tl.y + 24, w: cw, h: cardH };
      const by = card.y + card.h + 12, bw = Math.min(100, Math.floor((view.w - 60) / 5)), gap = 10;
      const last = this.i === CH.length - 1 && this.stepAt(this.t) === CH[this.i].steps.length - 1;
      const defs = [
        ['Close', () => Screens.pop()], ['Prev', () => this.prev()], ['Replay', () => this.replay()],
        [this.paused ? 'Play' : 'Pause', () => { this.paused = !this.paused; }], [last ? 'Done' : 'Next', () => this.next()],
      ];
      const bx0 = Math.round((view.w - (5 * bw + 4 * gap)) / 2);
      const buttons = defs.map((d, n) => ({ label: d[0], act: d[1], x: bx0 + n * (bw + gap), y: by, w: bw, h: 32 }));
      const n = CH.length, cwid = Math.min(96, Math.floor((view.w - 40 - (n - 1) * 8) / n));
      const total = n * cwid + (n - 1) * 8, cx0 = Math.round((view.w - total) / 2);
      const chips = CH.map((c, n) => ({ x: cx0 + n * (cwid + 8), y: 60, w: cwid, h: 26, n }));
      return { k, sx, sy, sw, sh, tl, card, buttons, chips, cwid };
    }

    draw() {
      const L = this.layout(), ch = CH[this.i], t = this.t, cx = view.w / 2;
      const idx = this.stepAt(t), st = ch.steps[idx];
      g.color('rgb(8,14,30)'); g.rect(0, 0, view.w, view.h);
      ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.font = 'bold 22px monospace'; g.color('rgb(90,230,90)');
      g.text('Tutorial: ' + ch.title, cx, 30);

      ctx.font = '12px monospace';
      for (const c of L.chips) {
        box(c, Input.mouseOver(c.x, c.y, c.w, c.h), c.n === this.i);
        g.color(c.n === this.i ? 'rgb(255,236,190)' : 'rgb(215,225,240)');
        const full = (c.n + 1) + ' ' + CH[c.n].short;
        let label = full;
        if (ctx.measureText(label).width > c.w - 8) {      // 10 px, then 9 px, else just the number
          ctx.font = '10px monospace';
          if (ctx.measureText(label).width > c.w - 6) { ctx.font = '9px monospace'; if (ctx.measureText(label).width > c.w - 6) label = String(c.n + 1); }
        }
        g.text(label, c.x + c.w / 2, c.y + c.h / 2);
        ctx.font = '12px monospace';
      }

      // the scene
      ctx.save();
      ctx.translate(L.sx, L.sy); ctx.scale(L.k, L.k);
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      backdrop();
      ch.draw(t);
      if (st.hl) {
        ctx.strokeStyle = 'rgba(255,211,107,' + (0.55 + 0.45 * Math.sin(t / 7)) + ')'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
        ctx.strokeRect(st.hl[0], st.hl[1], st.hl[2], st.hl[3]); ctx.setLineDash([]);
      }
      ctx.restore();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(L.sx - 0.5, L.sy - 0.5, L.sw + 1, L.sh + 1);
      if (this.paused) { ctx.font = 'bold 12px monospace'; ctx.textAlign = 'right'; g.color('rgb(255,211,107)'); g.text('PAUSED', L.sx + L.sw - 8, L.sy + 14); }

      // timeline: filled to the current tick, one notch per step, click to seek
      const tl = L.tl;
      g.color('rgba(255,255,255,0.14)'); g.rect(tl.x, tl.y, tl.w, tl.h);
      g.color('rgb(255,211,107)'); g.rect(tl.x, tl.y, tl.w * t / ch.len, tl.h);
      g.color('rgb(8,14,30)');
      for (const s of ch.steps) if (s.t > 0) g.rect(tl.x + tl.w * s.t / ch.len - 1, tl.y, 2, tl.h);

      // caption card
      const cd = L.card;
      box(cd, false, false);
      ctx.textAlign = 'left';
      ctx.font = '11px monospace'; g.color('rgba(200,215,230,0.7)');
      g.text('Step ' + (idx + 1) + ' / ' + ch.steps.length, cd.x + 14, cd.y + 17);
      let kx = cd.x + 110;
      for (const k of st.keys || []) kx += keycap(k, kx, cd.y + 6, 20, false) + 6;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '14px monospace'; g.color('rgb(235,245,255)');
      let left = Math.floor((t - st.t) * 1.8) + 1;                    // typed-out reveal
      wrap(st.text, cd.w - 28).forEach((line, n) => {
        if (left > 0) g.text(line.slice(0, left), cd.x + 14, cd.y + 46 + n * 20);
        left -= line.length + 1;
      });

      ctx.font = '14px monospace'; ctx.textAlign = 'center';
      const done = t >= ch.len && !this.paused;
      for (const b of L.buttons) {
        box(b, Input.mouseOver(b.x, b.y, b.w, b.h), done && (b.label === 'Next' || b.label === 'Done') && Math.sin(performance.now() / 180) > 0);
        g.color('rgb(235,245,255)');
        g.text(b.label, b.x + b.w / 2, b.y + b.h / 2);
      }

      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = '10px sans-serif'; ctx.globalAlpha = 1;
    }

    onKey(key, repeat) {
      if (repeat) return;
      if (key === 'escape') Screens.pop();
      else if (key === 'arrowright' || key === 'enter') this.next();
      else if (key === 'arrowleft') this.prev();
      else if (key === ' ') this.paused = !this.paused;
      else if (key === 'r') this.replay();
    }

    onClick(x, y) {
      const L = this.layout(), hit = b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      for (const b of L.buttons) if (hit(b)) { b.act(); return; }
      for (const c of L.chips) if (hit(c)) { this.go(c.n); return; }
      const tl = L.tl;
      if (x >= tl.x && x <= tl.x + tl.w && y >= tl.y - 6 && y <= tl.y + tl.h + 6)
        this.t = Math.round(clamp((x - tl.x) / tl.w) * CH[this.i].len);
    }
  }

  S.TutorialScreen = TutorialScreen;
})(Skizzle);
