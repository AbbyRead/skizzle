'use strict';

// Textures for the map blocks (wall, path, cave, bases). Draw-only: nothing here touches gameplay,
// and it uses its own seeded generator, never Math.random.
//
// Each block is drawn as 250 px tiles (S.BLOCK). A tile texture is painted once into an offscreen
// canvas and cached per (block, variant, colour). Every texture is built from the block's own colour
// plus translucent black/white detail, so the day and night colours of a block share one painter.
// Textures wrap around their edges (bricks, speckles and tufts that cross an edge are drawn again on
// the opposite side), so neighbouring tiles join without seams.
//
// S.tiles.draw(ctx, map, fx, fy, sx, sy, day) paints one tile plus its edge shading; screens.js calls it.
(function (S) {
  const SZ = S.BLOCK;                  // 250 px tile
  const TAU = Math.PI * 2;
  const VARIANTS = 4;
  const cache = new Map();

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  const W = (a, b) => 'rgba(255,255,255,' + a.toFixed(3) + ')';
  const K = a => 'rgba(0,0,0,' + a.toFixed(3) + ')';

  // Run paint(c, dx, dy) at the tile origin and at the wrapped offsets, so anything that spills over
  // an edge reappears on the other side.
  let N = SZ;                          // size of the texture being painted (250, or 500 for the seamless ones)
  function wrapped(c, x, y, w, h, paint) {
    const xs = x < 0 ? [0, N] : x + w > N ? [0, -N] : [0];
    const ys = y < 0 ? [0, N] : y + h > N ? [0, -N] : [0];
    for (const dx of xs) for (const dy of ys) paint(c, dx, dy);
  }

  function tileCanvas(paint) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const c = cv.getContext('2d');
    paint(c);
    return cv;
  }

  // Chunky 3 px speckles (the game's circles are 3 px blocks too).
  function speckle(c, R, n, light, dark, size) {
    for (let i = 0; i < n; i++) {
      const x = Math.floor(R() * N / 3) * 3, y = Math.floor(R() * N / 3) * 3;
      const s = size || 3;
      c.fillStyle = R() < 0.5 ? W(light * (0.4 + R() * 0.6)) : K(dark * (0.4 + R() * 0.6));
      wrapped(c, x, y, s, s, (cc, dx, dy) => cc.fillRect(x + dx, y + dy, s, s));
    }
  }

  // ---------- wall: staggered stone bricks ----------
  // 4 rows of 62.5 px; the odd rows are shifted by half a brick. Brick width 125 = two per tile.
  function paintWall(c, color, v) {
    const R = rng(1000 + v * 77);
    c.fillStyle = color; c.fillRect(0, 0, SZ, SZ);
    const rows = 4, bh = SZ / rows, bw = SZ / 2;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let k = -1; k < 3; k++) {
        const x = Math.round(off + k * bw), y = Math.round(r * bh);
        const w = Math.round(bw), h = Math.round(bh);
        // each brick gets its own lightness
        const t = R() - 0.5;
        wrapped(c, x, y, w, h, (cc, dx, dy) => {
          cc.fillStyle = t > 0 ? W(t * 0.22) : K(-t * 0.30);
          cc.fillRect(x + dx, y + dy, w, h);
          // small pits and chips inside the brick
          for (let i = 0; i < 26; i++) {
            const px = x + 6 + Math.floor(R() * (w - 15) / 3) * 3, py = y + 6 + Math.floor(R() * (h - 15) / 3) * 3;
            cc.fillStyle = R() < 0.5 ? W(0.10 + R() * 0.12) : K(0.10 + R() * 0.16);
            cc.fillRect(px + dx, py + dy, 3, 3);
          }
          // lit top-left edge, shaded bottom-right edge: each brick reads as a raised block
          cc.fillStyle = W(0.20); cc.fillRect(x + dx + 3, y + dy + 3, w - 6, 3);
          cc.fillRect(x + dx + 3, y + dy + 3, 3, h - 6);
          cc.fillStyle = K(0.28); cc.fillRect(x + dx + 3, y + dy + h - 8, w - 6, 5);
          cc.fillRect(x + dx + w - 8, y + dy + 3, 5, h - 6);
          // mortar
          cc.fillStyle = K(0.55);
          cc.fillRect(x + dx, y + dy, w, 3); cc.fillRect(x + dx, y + dy, 3, h);
          cc.fillRect(x + dx, y + dy + h - 3, w, 3); cc.fillRect(x + dx + w - 3, y + dy, 3, h);
        });
        // cracks, a few chipped corners and moss in some variants
        if (R() < 0.32) {
          let cx = x + 14 + R() * (w - 28), cy = y + 10 + R() * (h - 20);
          c.strokeStyle = K(0.6); c.lineWidth = 2.5; c.beginPath(); c.moveTo(cx, cy);
          for (let i = 0; i < 4; i++) { cx += (R() - 0.5) * 26; cy += 5 + R() * 9; c.lineTo(cx, Math.min(y + h - 4, cy)); }
          c.stroke();
        }
        if (R() < 0.22) {
          const mx = x + 10 + R() * (w - 40), my = y + h - 14 - R() * 10;
          for (let i = 0; i < 9; i++) {
            c.fillStyle = 'rgba(60,140,50,' + (0.35 + R() * 0.3).toFixed(2) + ')';
            c.fillRect(Math.floor((mx + R() * 36) / 3) * 3, Math.floor((my - R() * 9) / 3) * 3, 3 + (R() < 0.4 ? 3 : 0), 3);
          }
        }
      }
    }
  }

  // ---------- path: grass ----------
  function paintGrass(c, color, v) {
    const R = rng(2000 + v * 91);
    c.fillStyle = color; c.fillRect(0, 0, N, N);
    // soft large patches of lighter and darker turf
    for (let i = 0; i < 24; i++) {
      const x = R() * N, y = R() * N, r = 30 + R() * 50;
      const col = R() < 0.5 ? '255,255,255' : '0,0,0', a = col[0] === '2' ? 0.05 : 0.06;
      wrapped(c, x - r, y - r, r * 2, r * 2, (cc, dx, dy) => {
        const gr = cc.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        gr.addColorStop(0, 'rgba(' + col + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)');
        cc.fillStyle = gr; cc.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      });
    }
    speckle(c, R, 1040, 0.13, 0.16);
    // grass tufts: three short blades fanning up
    for (let i = 0; i < 168; i++) {
      const x = Math.floor(R() * N / 3) * 3, y = Math.floor(R() * N / 3) * 3, hgt = 6 + Math.floor(R() * 3) * 3;
      const dark = R() < 0.55;
      wrapped(c, x - 6, y - hgt, 15, hgt + 3, (cc, dx, dy) => {
        cc.fillStyle = dark ? K(0.28) : W(0.26);
        cc.fillRect(x + dx, y + dy - hgt, 3, hgt); cc.fillRect(x + dx - 3, y + dy - hgt + 3, 3, hgt - 3); cc.fillRect(x + dx + 3, y + dy - hgt + 3, 3, hgt - 3);
        cc.fillStyle = K(0.16); cc.fillRect(x + dx - 3, y + dy, 9, 3);
      });
    }
    // a few small flowers (white / yellow) and pebbles
    for (let i = 0; i < 18; i++) {
      const x = 12 + Math.floor(R() * (N - 24) / 3) * 3, y = 12 + Math.floor(R() * (N - 24) / 3) * 3;
      c.fillStyle = i % 2 ? 'rgba(255,240,120,0.9)' : 'rgba(255,255,255,0.85)';
      c.fillRect(x - 3, y, 3, 3); c.fillRect(x + 3, y, 3, 3); c.fillRect(x, y - 3, 3, 3); c.fillRect(x, y + 3, 3, 3);
      c.fillStyle = 'rgba(230,140,20,0.95)'; c.fillRect(x, y, 3, 3);
    }
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(R() * (N - 12) / 3) * 3, y = Math.floor(R() * (N - 12) / 3) * 3;
      c.fillStyle = K(0.20); c.fillRect(x + 1, y + 2, 9, 6);
      c.fillStyle = 'rgba(160,160,150,0.8)'; c.fillRect(x, y, 9, 6);
      c.fillStyle = W(0.35); c.fillRect(x, y, 9, 2);
    }
  }

  // ---------- cave: rough rock floor ----------
  function paintCave(c, color, v) {
    const R = rng(3000 + v * 53);
    c.fillStyle = color; c.fillRect(0, 0, N, N);
    for (let i = 0; i < 32; i++) {
      const x = R() * N, y = R() * N, r = 20 + R() * 40;
      c.fillStyle = R() < 0.5 ? W(0.04) : K(0.045);
      wrapped(c, x - r, y - r, r * 2, r * 2, (cc, dx, dy) => { cc.beginPath(); cc.ellipse(x + dx, y + dy, r, r * 0.7, R() * 3, 0, TAU); cc.fill(); });
    }
    speckle(c, R, 1500, 0.18, 0.22);
    for (let i = 0; i < 50; i++) {                    // loose rocks with a lit top and a dark underside
      const x = Math.floor(R() * (N - 24) / 3) * 3, y = Math.floor(R() * (N - 24) / 3) * 3, w = 9 + Math.floor(R() * 4) * 3, h = w - 3;
      wrapped(c, x, y, w + 3, h + 3, (cc, dx, dy) => {
        cc.fillStyle = K(0.22); cc.fillRect(x + dx + 3, y + dy + 3, w, h);
        cc.fillStyle = K(0.12 + R() * 0.1); cc.fillRect(x + dx, y + dy, w, h);
        cc.fillStyle = W(0.32); cc.fillRect(x + dx, y + dy, w, 3); cc.fillRect(x + dx, y + dy, 3, h);
      });
    }
    for (let i = 0; i < 10; i++) {                    // hairline cracks in the floor
      let x = R() * N, y = R() * N;
      c.strokeStyle = K(0.35); c.lineWidth = 2; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 40; y += (R() - 0.5) * 40; c.lineTo(Math.max(1, Math.min(N - 1, x)), Math.max(1, Math.min(N - 1, y))); }
      c.stroke();
    }
  }

  // ---------- bases: laid slabs in the team colour ----------
  function paintBase(c, color, v) {
    const R = rng(4000 + v * 29);
    c.fillStyle = color; c.fillRect(0, 0, SZ, SZ);
    const n = 4, s = SZ / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = Math.round(i * s), y = Math.round(j * s), w = Math.round(s);
        const t = R() - 0.5;
        c.fillStyle = (i + j) & 1 ? W(0.06 + Math.max(0, t) * 0.08) : K(0.07 + Math.max(0, -t) * 0.08);
        c.fillRect(x, y, w, w);
        c.fillStyle = W(0.22); c.fillRect(x + 3, y + 3, w - 6, 3); c.fillRect(x + 3, y + 3, 3, w - 6);
        c.fillStyle = K(0.30); c.fillRect(x + 3, y + w - 6, w - 6, 3); c.fillRect(x + w - 6, y + 3, 3, w - 6);
        c.fillStyle = K(0.45); c.fillRect(x, y, w, 2); c.fillRect(x, y, 2, w);
      }
    speckle(c, R, 140, 0.15, 0.15);
  }

  const PAINT = [paintWall, paintGrass, paintCave, paintBase, paintBase];

  // Grass and cave floor are one 500 px texture (2 x 2 tiles) that wraps at its edges and is sampled by
  // world position, so tiles flow into each other with no visible corners. Walls and bases keep a few
  // 250 px variants.
  const SEAMLESS = [false, true, true, false, false];
  function tile(block, variant, color) {
    const seam = SEAMLESS[block.id];
    const key = block.id + ':' + (seam ? 0 : variant) + ':' + color;
    let t = cache.get(key);
    if (!t) {
      N = seam ? SZ * 2 : SZ;
      const cv = document.createElement('canvas');
      cv.width = cv.height = N;
      PAINT[block.id](cv.getContext('2d'), color, 0);
      N = SZ;
      t = cv; cache.set(key, t);
    }
    return t;
  }

  // ---------- edges ----------
  // Light comes from the top left. A wall tile next to open ground gets a lit lip on its top and left
  // sides and a dark one on its bottom and right; open ground right of or below a wall gets a cast shadow.
  const LIP = 9, SHADOW = [0.26, 0.18, 0.11, 0.06];
  function solidAt(map, fx, fy) {
    const F = S.FINE;
    if (fx < 0 || fy < 0 || fx >= map.w * F || fy >= map.h * F) return true;
    return S.BLOCKS[map.cells[Math.floor(fx / F) * map.h + Math.floor(fy / F)]].solid;
  }

  function draw(ctx, map, fx, fy, sx, sy, day, block) {
    const variant = (((fx * 73856093) ^ (fy * 19349663)) >>> 0) % VARIANTS;
    const col = !day && block.nightColor ? block.nightColor : block.color;
    if (SEAMLESS[block.id]) ctx.drawImage(tile(block, 0, col), (fx & 1) * SZ, (fy & 1) * SZ, SZ, SZ, sx, sy, SZ + 1, SZ + 1);   // +1 px overlap hides sub-pixel gaps under zoom
    else ctx.drawImage(tile(block, variant, col), sx, sy);
    if (block.solid) {
      if (!solidAt(map, fx, fy - 1)) { ctx.fillStyle = W(0.30); ctx.fillRect(sx, sy, SZ, LIP); }
      if (!solidAt(map, fx - 1, fy)) { ctx.fillStyle = W(0.22); ctx.fillRect(sx, sy, LIP, SZ); }
      if (!solidAt(map, fx, fy + 1)) { ctx.fillStyle = K(0.40); ctx.fillRect(sx, sy + SZ - LIP, SZ, LIP); }
      if (!solidAt(map, fx + 1, fy)) { ctx.fillStyle = K(0.34); ctx.fillRect(sx + SZ - LIP, sy, LIP, SZ); }
    } else {
      const wl = solidAt(map, fx - 1, fy), wu = solidAt(map, fx, fy - 1);
      for (let i = 0; i < SHADOW.length; i++) {
        ctx.fillStyle = K(SHADOW[i] * (day ? 1 : 0.6));
        if (wl) ctx.fillRect(sx + i * 8, sy, 8, SZ);
        if (wu) ctx.fillRect(sx, sy + i * 8, SZ, 8);
      }
    }
  }

  S.tiles = { draw, tile, VARIANTS };
})(Skizzle);
