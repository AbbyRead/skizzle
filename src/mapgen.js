'use strict';

// Builds the arena (S.MAP_ROWS) from a fixed seed, so every session gets the same map.
//
// The map is a grid of 500 px cells (S.BS), 153 x 113 = a 76 500 x 56 500 px world. It is a
// maze with open rooms and caves, and a 5x5 base in each corner:
//   - a depth-first maze on every odd cell (76 x 56 junctions) with corridors one cell wide,
//   - a few walls knocked out so there are loops, and dead ends opened up,
//   - rooms of open ground, some of them caves (caves hide what is inside from outside),
//   - a cave complex in the middle.
// Row format: rows[x][y] is a digit: 0 wall, 1 path, 2 cave, 3 red base, 4 blue base.
(function (S) {
  const W = 153, H = 113;             // cells along x and y; both odd so the maze fits exactly
  const SEED = 20261206;

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generate(seed) {
    const R = mulberry32(seed);
    const rint = (a, b) => a + Math.floor(R() * (b - a + 1));
    const g = [];
    for (let x = 0; x < W; x++) g.push(new Uint8Array(H));

    // --- maze: randomized depth-first search over the odd cells ---
    const mw = (W - 1) / 2, mh = (H - 1) / 2;
    const seen = new Uint8Array(mw * mh);
    const stack = [[Math.floor(mw / 2), Math.floor(mh / 2)]];
    seen[stack[0][0] * mh + stack[0][1]] = 1;
    g[stack[0][0] * 2 + 1][stack[0][1] * 2 + 1] = 1;
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const opts = [];
      for (const [dx, dy] of DIRS) {
        const ni = i + dx, nj = j + dy;
        if (ni >= 0 && nj >= 0 && ni < mw && nj < mh && !seen[ni * mh + nj]) opts.push([ni, nj, dx, dy]);
      }
      if (!opts.length) { stack.pop(); continue; }
      const [ni, nj, dx, dy] = opts[Math.floor(R() * opts.length)];
      seen[ni * mh + nj] = 1;
      g[i * 2 + 1 + dx][j * 2 + 1 + dy] = 1;   // the wall between
      g[ni * 2 + 1][nj * 2 + 1] = 1;
      stack.push([ni, nj]);
    }

    // --- loops: knock out some interior walls between two open junctions ---
    for (let i = 0; i < mw; i++)
      for (let j = 0; j < mh; j++)
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const ni = i + dx, nj = j + dy;
          if (ni >= mw || nj >= mh) continue;
          const wx = i * 2 + 1 + dx, wy = j * 2 + 1 + dy;
          if (!g[wx][wy] && R() < 0.11) g[wx][wy] = 1;
        }

    // --- dead ends: most get a second exit ---
    const openCount = (i, j) => {
      let n = 0;
      for (const [dx, dy] of DIRS) if (g[i * 2 + 1 + dx][j * 2 + 1 + dy]) n++;
      return n;
    };
    for (let i = 0; i < mw; i++)
      for (let j = 0; j < mh; j++) {
        if (openCount(i, j) !== 1 || R() > 0.65) continue;
        const opts = DIRS.filter(([dx, dy]) => {
          const ni = i + dx, nj = j + dy;
          return ni >= 0 && nj >= 0 && ni < mw && nj < mh && !g[i * 2 + 1 + dx][j * 2 + 1 + dy];
        });
        if (opts.length) { const [dx, dy] = opts[Math.floor(R() * opts.length)]; g[i * 2 + 1 + dx][j * 2 + 1 + dy] = 1; }
      }

    // --- bases: 5x5 cells in each corner (red top-left and bottom-right, blue the other two) ---
    const base = (x0, y0, type) => {
      for (let x = x0; x < x0 + 5; x++) for (let y = y0; y < y0 + 5; y++) g[x][y] = type;
    };
    const keepClear = (cx0, cy0, cx1, cy1) =>     // is this junction rectangle clear of the bases?
      !(cx0 < 5 && cy0 < 5) && !(cx0 < 5 && cy1 > mh - 6) && !(cx1 > mw - 6 && cy0 < 5) && !(cx1 > mw - 6 && cy1 > mh - 6);

    // --- rooms: rectangles of open ground, a share of them caves ---
    const room = (i0, j0, rw, rh, type) => {
      for (let x = i0 * 2 + 1; x <= (i0 + rw - 1) * 2 + 1; x++)
        for (let y = j0 * 2 + 1; y <= (j0 + rh - 1) * 2 + 1; y++) g[x][y] = type;
    };
    for (let n = 0; n < 190; n++) {
      const cave = R() < 0.3;
      const rw = cave ? rint(2, 5) : rint(2, 7), rh = cave ? rint(2, 4) : rint(2, 6);
      const i0 = rint(0, mw - rw), j0 = rint(0, mh - rh);
      if (!keepClear(i0, j0, i0 + rw - 1, j0 + rh - 1)) continue;
      room(i0, j0, rw, rh, cave ? 2 : 1);
    }
    // cave complex in the middle
    const ci = Math.floor(mw / 2) - 3, cj = Math.floor(mh / 2) - 2;
    room(ci, cj, 7, 5, 2);

    base(1, 1, 3); base(W - 6, H - 6, 3);
    base(1, H - 6, 4); base(W - 6, 1, 4);

    // --- solid border ---
    for (let x = 0; x < W; x++) { g[x][0] = 0; g[x][H - 1] = 0; }
    for (let y = 0; y < H; y++) { g[0][y] = 0; g[W - 1][y] = 0; }

    return g.map(col => Array.from(col).join(''));
  }

  S.MAP_ROWS = generate(SEED);
})(Skizzle);
