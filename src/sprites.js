'use strict';

// Cached sprites. Every sprite is painted once into an offscreen canvas and then blitted with
// drawImage, so drawing the map costs a handful of image copies instead of hundreds of
// path fills. Each sprite canvas carries .ax/.ay: the point inside it that maps to the
// entity's anchor in the world (see gfx.sprite). Visual only: nothing here touches gameplay.
(function (S) {
  const TAU = Math.PI * 2;

  // ---------- helpers ----------
  function make(w, h, ax, ay, paint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.ax = ax; c.ay = ay;
    const x = c.getContext('2d');
    x.lineJoin = 'round'; x.lineCap = 'round';
    paint(x);
    return c;
  }

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  // Stable per-position variant so a tree keeps its look from frame to frame.
  function hash(x, y) {
    return (Math.imul(Math.floor(x), 73856093) ^ Math.imul(Math.floor(y), 19349663)) >>> 0;
  }

  function shadow(c, x, y, rx, ry, a) {
    c.fillStyle = 'rgba(0,0,0,' + (a === undefined ? 0.28 : a) + ')';
    c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
  }

  // One path made of several circles: [[x, y, r], ...], optionally grown/shifted.
  function blobs(c, list, dx, dy, dr) {
    c.beginPath();
    for (const b of list) {
      const r = b[2] + (dr || 0), x = b[0] + (dx || 0), y = b[1] + (dy || 0);
      c.moveTo(x + r, y);
      c.arc(x, y, r, 0, TAU);
    }
  }

  function radial(c, x, y, r0, r1, stops) {
    const g = c.createRadialGradient(x, y, r0, x, y, r1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }
  function linear(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }

  function poly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  }

  // Paint at an origin with a scale, for sprites shared between the map and the item icons.
  function at(c, x, y, s, fn) {
    c.save(); c.translate(x, y); c.scale(s, s); fn(c); c.restore();
  }

  // ---------- painters (draw around the origin) ----------
  function paintRock(c, r, seed) {
    const R = rng(seed), n = 9, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (R() - 0.5) * 0.45, d = r * (0.84 + R() * 0.28);
      pts.push([Math.cos(a) * d, Math.sin(a) * d * 0.88]);
    }
    shadow(c, 0, r * 0.72, r * 1.05, r * 0.36);
    poly(c, pts);
    c.fillStyle = linear(c, -r, -r, r, r, [[0, '#d7dadf'], [0.5, '#9aa0a9'], [1, '#5d626b']]);
    c.fill();
    c.lineWidth = Math.max(1, r / 9); c.strokeStyle = '#3d4148'; c.stroke();
    if (r >= 4) {
      // lit facet on the upper left
      poly(c, pts.slice(0, 5).map(p => [p[0] * 0.6 - r * 0.12, p[1] * 0.6 - r * 0.2]));
      c.fillStyle = 'rgba(255,255,255,0.28)'; c.fill();
    }
    if (r >= 7) {
      c.strokeStyle = 'rgba(30,32,38,0.4)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(r * 0.15, -r * 0.1); c.lineTo(r * 0.35, r * 0.25); c.lineTo(r * 0.1, r * 0.45); c.stroke();
    }
  }

  function flame(c, x, baseY, w, h, lean, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(x, baseY);
    c.bezierCurveTo(x - w, baseY - h * 0.25, x - w * 0.7, baseY - h * 0.7, x + lean, baseY - h);
    c.bezierCurveTo(x + w * 0.7, baseY - h * 0.62, x + w, baseY - h * 0.25, x, baseY);
    c.fill();
  }

  function paintCampfire(c, lit, f, noGlow) {
    shadow(c, 0, 11, 16, 5);
    if (lit && !noGlow) {
      c.fillStyle = radial(c, 0, 0, 2, 22, [[0, 'rgba(255,170,50,0.55)'], [1, 'rgba(255,120,20,0)']]);
      c.beginPath(); c.arc(0, 0, 22, 0, TAU); c.fill();
    }
    // stone ring
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      c.fillStyle = i % 2 ? '#8a8f97' : '#a6abb3';
      c.strokeStyle = '#4a4e55'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(Math.cos(a) * 13, Math.sin(a) * 9 + 3, 4.2, 3.2, 0, 0, TAU);
      c.fill(); c.stroke();
    }
    // crossed logs
    for (const rot of [-0.45, 0.45]) {
      c.save(); c.translate(0, 4); c.rotate(rot);
      c.fillStyle = linear(c, 0, -3, 0, 3, [[0, '#8a5a30'], [1, '#4f2f14']]);
      c.strokeStyle = '#2f1a0a'; c.lineWidth = 1;
      c.beginPath(); c.roundRect(-11, -2.6, 22, 5.2, 2.5); c.fill(); c.stroke();
      c.restore();
    }
    if (lit) {
      const lean = [-2, 0, 2][f % 3], hh = [1, 0.9, 1.08][f % 3];
      flame(c, 0, 5, 9, 22 * hh, lean, '#e0361a');
      flame(c, 0, 5, 7, 17 * hh, lean * 0.7, '#ff8a1f');
      flame(c, 0, 5, 4.6, 12 * hh, lean * 0.4, '#ffd23f');
      flame(c, 0, 5, 2.4, 6.5 * hh, 0, '#fff6c2');
    } else {
      c.fillStyle = '#3b3b3f';
      c.beginPath(); c.ellipse(0, 3, 9, 3.5, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(170,170,175,0.45)'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(-1, 0); c.bezierCurveTo(-5, -5, 3, -8, -1, -13); c.stroke();
    }
  }

  function paintPad(c, phase) {
    shadow(c, 0, 12, 16, 5);
    c.beginPath(); c.arc(0, 0, 16, 0, TAU);
    c.fillStyle = linear(c, -12, -14, 12, 14, [[0, '#c4c8cf'], [1, '#6c717a']]);
    c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#3d4148'; c.stroke();
    c.beginPath(); c.arc(0, 0, 11.5, 0, TAU); c.fillStyle = '#2b1a45'; c.fill();
    const glow = 0.4 + 0.25 * Math.sin(phase * (TAU / 4));
    c.fillStyle = radial(c, 0, 0, 1, 12, [[0, 'rgba(200,130,255,' + (glow + 0.3) + ')'], [1, 'rgba(160,80,255,0)']]);
    c.beginPath(); c.arc(0, 0, 12, 0, TAU); c.fill();
    c.strokeStyle = '#d3a0ff'; c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, 8, 0, TAU); c.stroke();
    c.lineWidth = 1;
    for (const off of [-Math.PI / 2, Math.PI / 2]) {      // hexagram
      poly(c, [0, 1, 2].map(i => [Math.cos(off + i * TAU / 3) * 6.5, Math.sin(off + i * TAU / 3) * 6.5]));
      c.stroke();
    }
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 1.4, 0, TAU); c.fill();
  }

  function paintTurretBase(c) {
    shadow(c, 0, 12, 16, 5);
    const pts = [];
    for (let i = 0; i < 8; i++) pts.push([Math.cos(i * TAU / 8 + TAU / 16) * 16, Math.sin(i * TAU / 8 + TAU / 16) * 16]);
    poly(c, pts);
    c.fillStyle = linear(c, -14, -14, 14, 14, [[0, '#b27a45'], [1, '#6a3d1b']]);
    c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#3a200d'; c.stroke();
    c.fillStyle = '#d8b07a';
    for (const [x, y] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
      c.beginPath(); c.arc(x, y, 1.4, 0, TAU); c.fill();
    }
  }
  // barrel + dome, drawn live so the barrel can point at what the turret is shooting
  function paintTurretTop(c, angle) {
    c.save(); c.rotate(angle);
    c.fillStyle = linear(c, 0, -3, 0, 3, [[0, '#8b9099'], [1, '#3e434b']]);
    c.strokeStyle = '#25282d'; c.lineWidth = 1;
    c.beginPath(); c.roundRect(2, -3, 15, 6, 1.5); c.fill(); c.stroke();
    c.fillStyle = '#20232a'; c.fillRect(15, -2, 3, 4);
    c.restore();
    c.beginPath(); c.arc(0, 0, 8, 0, TAU);
    c.fillStyle = radial(c, -3, -3, 1, 9, [[0, '#e1e4e9'], [1, '#6d727b']]);
    c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#2f3339'; c.stroke();
  }

  // ---------- map sprites ----------
  const cache = new Map();
  function cached(key, build) {
    let v = cache.get(key);
    if (!v) { v = build(); cache.set(key, v); }
    return v;
  }

  const TREE_PAL = [
    ['#17521f', '#2c8a3a', '#62c46d'],
    ['#14492a', '#26794a', '#5bbd86'],
    ['#2d5a16', '#5a9a28', '#9bd653'],
  ];

  const sprites = {
    tree(x, y) {
      const v = hash(x, y) % 3;
      return cached('tree' + v, () => make(46, 48, 23, 22, c => {
        const pal = TREE_PAL[v];
        shadow(c, 23, 40, 12, 4);
        c.fillStyle = linear(c, 19, 0, 27, 0, [[0, '#7a4e26'], [1, '#4a2c12']]);
        c.strokeStyle = '#2c1809'; c.lineWidth = 1;
        c.beginPath(); c.roundRect(19.5, 26, 7, 14, 1.5); c.fill(); c.stroke();
        const crown = [[14, 22, 9], [32, 22, 9], [23, 14, 11], [23, 24, 10]];
        blobs(c, crown, 0, 0, 0.8); c.fillStyle = '#10361a'; c.fill();       // outline
        blobs(c, crown); c.fillStyle = pal[0]; c.fill();
        blobs(c, crown, -1.2, -2.2, -1.8); c.fillStyle = pal[1]; c.fill();
        blobs(c, [[18, 14, 5], [28, 17, 3.5], [14, 22, 3]], -0.6, -1.4, -0.6); c.fillStyle = pal[2]; c.fill();
      }));
    },

    rock(size, x, y) {
      const r = Math.max(2, size + 1), v = hash(x, y) % 3;
      return cached('rock' + r + ':' + v, () => {
        const pad = 4, w = Math.ceil(r * 2.4) + pad * 2, h = Math.ceil(r * 2.2) + pad * 2;
        return make(w, h, w / 2, h / 2 - r * 0.1, c => at(c, w / 2, h / 2 - r * 0.1, 1, cc => paintRock(cc, r, v * 7919 + r)));
      });
    },

    lake() {
      return cached('lake', () => make(40, 32, 20, 16, c => {
        c.fillStyle = '#d6c18c'; c.strokeStyle = '#8e7a46'; c.lineWidth = 1;
        c.beginPath(); c.ellipse(20, 16, 18.5, 13.5, 0, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.ellipse(20, 16, 15.5, 10.8, 0, 0, TAU);
        c.fillStyle = linear(c, 0, 5, 0, 27, [[0, '#63bcff'], [1, '#1b58be']]);
        c.fill(); c.strokeStyle = '#15479a'; c.lineWidth = 1.2; c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.3;
        c.beginPath(); c.arc(16, 14, 5, Math.PI * 1.1, Math.PI * 1.75); c.stroke();
        c.beginPath(); c.arc(25, 19, 4, Math.PI * 0.1, Math.PI * 0.75); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.beginPath(); c.ellipse(13, 12, 3.2, 1.3, -0.4, 0, TAU); c.fill();
      }));
    },

    bush() {
      return cached('bush', () => make(38, 34, 19, 17, c => {
        shadow(c, 19, 26, 14, 4);
        const body = [[11, 19, 8], [27, 19, 8], [19, 13, 9], [19, 21, 9]];
        blobs(c, body, 0, 0, 0.8); c.fillStyle = '#12461e'; c.fill();
        blobs(c, body); c.fillStyle = '#2d8a3c'; c.fill();
        blobs(c, body, -1, -2, -2); c.fillStyle = '#44a853'; c.fill();
        c.fillStyle = 'rgba(190,255,190,0.35)';
        c.beginPath(); c.ellipse(15, 11, 4.5, 2.2, -0.5, 0, TAU); c.fill();
        for (const [bx, by] of [[11, 18], [25, 15], [20, 23], [16, 10], [28, 23]]) {
          c.fillStyle = '#c4161c'; c.strokeStyle = '#6e0a0e'; c.lineWidth = 0.9;
          c.beginPath(); c.arc(bx, by, 2.9, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = 'rgba(255,255,255,0.85)';
          c.beginPath(); c.arc(bx - 0.9, by - 1, 0.9, 0, TAU); c.fill();
        }
      }));
    },

    campfire(lit, frame) {
      const f = lit ? frame % 3 : 0;
      return cached('fire' + (lit ? 1 : 0) + f, () => make(48, 48, 24, 24, c => at(c, 24, 24, 1, cc => paintCampfire(cc, lit, f))));
    },

    pad(frame) {
      const f = frame % 4;
      return cached('pad' + f, () => make(40, 40, 20, 20, c => at(c, 20, 20, 1, cc => paintPad(cc, f))));
    },

    turretBase() {
      return cached('turret', () => make(40, 40, 20, 20, c => at(c, 20, 20, 1, paintTurretBase)));
    },
    // Barrel and dome, drawn straight onto the main canvas at (sx, sy).
    drawTurretTop(ctx, sx, sy, angle) {
      ctx.save(); ctx.translate(Math.round(sx), Math.round(sy));
      paintTurretTop(ctx, angle);
      ctx.restore();
    },

    // Block tanks: a cube hull per team (cached) plus a barrel and hub drawn live so the
    // barrel can swing toward whatever the tank is aiming at. The player gets a white rim.
    tank(team, isPlayer) {
      return cached('tank' + team + (isPlayer ? 'P' : ''), () => make(28, 28, 14, 13, c => {
        const red = team === 'red';
        const hi = red ? '#ff8f86' : '#6f98ff', mid = red ? '#d23a34' : '#2f5fd6', lo = red ? '#7a1712' : '#17389a';
        shadow(c, 14, 21, 9, 3);
        if (isPlayer) {
          c.beginPath(); c.roundRect(5.5, 4.5, 17, 17, 3);
          c.fillStyle = 'rgba(255,255,255,0.95)'; c.fill();
        }
        c.beginPath(); c.roundRect(7, 6, 14, 14, 2);
        c.fillStyle = linear(c, 7, 6, 21, 20, [[0, hi], [0.5, mid], [1, lo]]);
        c.fill(); c.lineWidth = 1.5; c.strokeStyle = red ? '#3d0a08' : '#0a1a4d'; c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(8.5, 18.5); c.lineTo(8.5, 7.5); c.lineTo(19.5, 7.5); c.stroke();
      }));
    },
    drawTankTop(ctx, sx, sy, angle) {
      ctx.save(); ctx.translate(Math.round(sx), Math.round(sy)); ctx.rotate(angle);
      ctx.lineJoin = 'round';
      ctx.fillStyle = linear(ctx, 0, -2.5, 0, 2.5, [[0, '#dfe2e7'], [1, '#aeb3bb']]);
      ctx.strokeStyle = '#6f747d'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.rect(2, -2.5, 12, 5); ctx.fill(); ctx.stroke();      // barrel
      ctx.fillStyle = '#7d828b'; ctx.fillRect(12, -2.5, 2, 5);                   // muzzle band
      ctx.fillStyle = '#c9ccd1'; ctx.strokeStyle = '#8d929b'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.rect(-3.5, -3.5, 7, 7); ctx.fill(); ctx.stroke();      // turret hub
      ctx.restore();
    },
    // Turn `cur` toward `target` (radians) by up to `step`, the short way round.
    turn(cur, target, step) {
      let d = target - cur;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
    },

    bullet(team) {
      return cached('bullet' + team, () => make(11, 11, 5.5, 5.5, c => {
        const red = team === 'red';
        c.fillStyle = radial(c, 5.5, 5.5, 0.5, 5.5, [[0, red ? 'rgba(255,90,70,0.85)' : 'rgba(90,150,255,0.85)'], [1, 'rgba(0,0,0,0)']]);
        c.beginPath(); c.arc(5.5, 5.5, 5.5, 0, TAU); c.fill();
        c.fillStyle = red ? '#b01010' : '#1038c0';
        c.beginPath(); c.arc(5.5, 5.5, 2.4, 0, TAU); c.fill();
        c.fillStyle = '#fff';
        c.beginPath(); c.arc(5, 5, 1, 0, TAU); c.fill();
      }));
    },

    // Animation frame (0..n-1), offset by a seed so neighbouring fires don't flicker in step.
    frame(n, seed) { return Math.floor(performance.now() / 130 + (seed || 0)) % n; },
  };

  // ---------- item icons (32x32, painted around (16,16)) ----------
  const ICONS = {
    sapling(c) {
      c.fillStyle = '#6b4423'; c.beginPath(); c.ellipse(16, 27, 9, 3.2, 0, 0, TAU); c.fill();
      c.strokeStyle = '#5a3a1a'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(16, 27); c.quadraticCurveTo(15, 19, 16, 11); c.stroke();
      for (const s of [-1, 1]) {
        c.save(); c.translate(16, s < 0 ? 15 : 11); c.rotate(s * 0.9);
        c.fillStyle = s < 0 ? '#3fae4a' : '#6fd36f'; c.strokeStyle = '#1f6a2a'; c.lineWidth = 1;
        c.beginPath(); c.ellipse(s * 5.5, 0, 6.5, 3.4, 0, 0, TAU); c.fill(); c.stroke();
        c.restore();
      }
    },
    stick(c) {
      c.strokeStyle = '#4a2c12'; c.lineWidth = 5;
      c.beginPath(); c.moveTo(6, 26); c.lineTo(26, 6); c.stroke();
      c.strokeStyle = '#8a5a30'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(6, 26); c.lineTo(26, 6); c.stroke();
      c.strokeStyle = '#4a2c12'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(15, 17); c.lineTo(10, 11); c.stroke();
      c.strokeStyle = '#8a5a30'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(15, 17); c.lineTo(10, 11); c.stroke();
      c.strokeStyle = 'rgba(255,230,190,0.5)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(9, 23); c.lineTo(23, 9); c.stroke();
    },
    leaf(c) {
      c.beginPath();
      c.moveTo(5, 27);
      c.bezierCurveTo(3, 12, 14, 3, 28, 4);
      c.bezierCurveTo(29, 18, 20, 29, 5, 27);
      c.fillStyle = linear(c, 5, 27, 28, 4, [[0, '#1d7a2c'], [1, '#6fd36f']]); c.fill();
      c.strokeStyle = '#14551f'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = 'rgba(230,255,230,0.8)'; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(5, 27); c.quadraticCurveTo(15, 17, 26, 6); c.stroke();
      c.lineWidth = 0.9;
      for (const [x, y, ex, ey] of [[11, 21, 9, 13], [16, 16, 14, 8], [20, 12, 24, 15], [12, 20, 18, 22]]) {
        c.beginPath(); c.moveTo(x, y); c.lineTo(ex, ey); c.stroke();
      }
    },
    wood(c) {
      c.fillStyle = linear(c, 0, 9, 0, 23, [[0, '#9a6636'], [0.5, '#7a4a22'], [1, '#4a2a10']]);
      c.strokeStyle = '#2f1a0a'; c.lineWidth = 1.3;
      c.beginPath(); c.roundRect(7, 9, 20, 14, 3); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(40,20,5,0.55)'; c.lineWidth = 1;
      for (const y of [13, 16, 19]) { c.beginPath(); c.moveTo(13, y); c.lineTo(25, y); c.stroke(); }
      c.beginPath(); c.ellipse(8, 16, 4.6, 7.4, 0, 0, TAU);
      c.fillStyle = '#e2b982'; c.fill(); c.strokeStyle = '#2f1a0a'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = '#a97a44'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(8, 16, 2.6, 4.6, 0, 0, TAU); c.stroke();
      c.beginPath(); c.ellipse(8, 16, 0.8, 1.6, 0, 0, TAU); c.stroke();
    },
    berry(c) {
      c.strokeStyle = '#3a8a3a'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(16, 11); c.quadraticCurveTo(17, 6, 21, 4); c.stroke();
      c.fillStyle = '#3fae4a'; c.strokeStyle = '#1f6a2a'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(21, 5.5, 5, 2.4, -0.5, 0, TAU); c.fill(); c.stroke();
      for (const [x, y, r] of [[11, 20, 7], [21, 20, 7], [16, 13, 6.5]]) {
        c.beginPath(); c.arc(x, y, r, 0, TAU);
        c.fillStyle = radial(c, x - 2, y - 2, 1, r, [[0, '#ff6b6b'], [0.6, '#d0161e'], [1, '#7a0a10']]);
        c.fill(); c.strokeStyle = '#5a070b'; c.lineWidth = 1; c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.85)';
        c.beginPath(); c.arc(x - r * 0.35, y - r * 0.4, r * 0.22, 0, TAU); c.fill();
      }
    },
    water(c) {
      c.beginPath();
      c.moveTo(16, 3);
      c.bezierCurveTo(16, 3, 6, 15, 6, 21);
      c.arc(16, 21, 10, Math.PI, 0, true);
      c.bezierCurveTo(26, 15, 16, 3, 16, 3);
      c.fillStyle = linear(c, 8, 8, 24, 30, [[0, '#7fd0ff'], [0.55, '#2a7be0'], [1, '#143f9a']]);
      c.fill(); c.strokeStyle = '#102f78'; c.lineWidth = 1.4; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.7)';
      c.beginPath(); c.ellipse(12, 20, 2, 4.2, 0.35, 0, TAU); c.fill();
    },
    teleportPad(c) { at(c, 16, 15, 0.84, cc => paintPad(cc, 1)); },
    campfire(c) { at(c, 16, 17, 0.88, cc => paintCampfire(cc, true, 1, true)); },
    stone(c) { at(c, 16, 15, 1, cc => paintRock(cc, 11.5, 2)); },
    salt(c) {
      const crystals = [[10, 22, 8, 1], [21, 22, 7, 1], [15.5, 15, 8, 1]];
      shadow(c, 16, 27, 12, 3);
      for (const [x, y, s] of crystals) {
        c.fillStyle = '#f4f8ff'; c.strokeStyle = '#7d8aa3'; c.lineWidth = 1.1;
        poly(c, [[x - s * 0.5, y - s * 0.5], [x + s * 0.5, y - s * 0.5], [x + s * 0.5, y + s * 0.5], [x - s * 0.5, y + s * 0.5]]);
        c.fill(); c.stroke();
        c.fillStyle = '#c9d4e8';
        poly(c, [[x + s * 0.5, y - s * 0.5], [x + s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5 + 3, y + s * 0.5 - 3], [x + s * 0.5, y + s * 0.5]]);
        c.fill(); c.stroke();
        c.fillStyle = '#ffffff';
        poly(c, [[x - s * 0.5, y - s * 0.5], [x - s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5, y - s * 0.5]]);
        c.fill(); c.stroke();
      }
    },
    coal(c) {
      shadow(c, 16, 27, 12, 3);
      for (const [x, y, r, seed] of [[11, 20, 8, 3], [21, 19, 7.5, 5], [16, 12, 7.5, 8]]) {
        const R = rng(seed * 101), pts = [];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + (R() - 0.5) * 0.5, d = r * (0.85 + R() * 0.25);
          pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
        }
        poly(c, pts);
        c.fillStyle = linear(c, x - r, y - r, x + r, y + r, [[0, '#4a4d55'], [0.5, '#1c1d21'], [1, '#0a0a0c']]);
        c.fill(); c.strokeStyle = '#000'; c.lineWidth = 1; c.stroke();
        c.fillStyle = 'rgba(190,200,230,0.35)';
        c.beginPath(); c.ellipse(x - r * 0.3, y - r * 0.35, r * 0.28, r * 0.14, -0.6, 0, TAU); c.fill();
      }
    },
    gold(c) {
      shadow(c, 16, 27, 11, 3);
      poly(c, [[5, 22], [8, 12], [15, 6], [23, 8], [28, 16], [25, 24], [14, 26]]);
      c.fillStyle = linear(c, 6, 6, 26, 26, [[0, '#fff3a0'], [0.4, '#f5c21c'], [1, '#b07a00']]);
      c.fill(); c.strokeStyle = '#7a5200'; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(9, 14); c.lineTo(15, 9); c.lineTo(20, 10); c.stroke();
      c.strokeStyle = 'rgba(120,80,0,0.45)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(14, 26); c.lineTo(15, 17); c.lineTo(25, 17); c.stroke();
      c.fillStyle = '#fff';                                  // sparkle
      poly(c, [[24, 2], [25.2, 5], [28, 6], [25.2, 7], [24, 10], [22.8, 7], [20, 6], [22.8, 5]]); c.fill();
    },
    turret(c) {
      at(c, 16, 15, 0.84, cc => { paintTurretBase(cc); paintTurretTop(cc, -Math.PI / 4); });
    },
  };

  sprites.icon = function (key) {
    return cached('icon' + key, () => {
      const paint = ICONS[key];
      return make(32, 32, 0, 0, c => { if (paint) paint(c); });
    });
  };

  S.sprites = sprites;
})(Skizzle);
