# AGENTS.md

Skizzle: top-down 2D survival/war game on an HTML canvas. Open `index.html` directly. No build, server, deps or tests. Plain `<script>` tags (works from `file://`); everything hangs off the global `Skizzle` (`S`). **Numbers live in `core.js` / `data.js`: grep them, don't guess.**

## Deeper docs (read only when working in that area)

- `docs/bots.md`: bot AI, needs, styles, grudges, names/VIPs, looks.
- `docs/buildings.md`: items, buildables, walls/gates/traps, producers, animals, tools, cooking, base safe zones, minimap, save `placed` formats.

## Hard rules

1. **Gameplay numbers are fixed** (speeds, damage, ranges, hit radii, loot, recipes, counts, hp, regen, timers, map, spawns in `core.js`, `data.js`, `world.js`/`entities.js` update code) unless the task says to change them. Visual work never touches them.
2. **No new or reordered `Math.random()` in update paths.** Keep call order (e.g. `t.die(w)` then `s.awardKill(w)` in `Bullet.update`). Seeded RNGs exist: `S.critterRand`, tiles' own RNG. New update code should not be random.
3. No ES modules/bundler/npm. New files go in `index.html` in load order.
4. **Save is versioned** (`skizzle.save`, `VERSION = 1`, `save.js`). Bots are matched by creation order per team: don't change bot creation order. Never save draw-only/transient state (aim, `lastHit`, log, needs, brain style, names, herd). New fields are optional so old saves load; bump `VERSION` + migrate only for breaking changes.
5. Player = blue tank with white rim; keep it distinguishable.
6. **Tutorial:** a major new feature gets a `tutorial.js` chapter in the same change. After any gameplay change, check tutorial captions/keys/numbers still match.

## Files (load order matters at load time; runtime references to later files are fine)

`core.js` namespace/constants/helpers (`BS`=500px cell, 50 Hz, `S.BN` bot needs, `S.TOOL`, etc.) · `names.js` bot names, `S.VIPS` · `data.js` blocks, upgrades, items (+`use`), recipes, loot, `S.SPECIES`, `S.ACTIONS` · `mapgen.js` fixed-seed arena `S.MAP_ROWS` · `gfx.js` canvas/camera/draw helpers · `sprites.js` cached offscreen sprites + item `ICONS` · `tiles.js` textured blocks (draw-only, right after sprites) · `input.js` keys/mouse/wheel/rebinding · `world.js` `GameMap` (incl. walls), `Grid`, `Team`, `Inventory`, `World` · `entities.js` bullets, fighters, buildables, resources, critters · `brain.js` bot AI + `Nav` · `needs.js` bot hunger/thirst/warmth · `hud.js` HUD, minimap, `S.deathLog`, `S.pickupNote` · `save.js` · `screens.js` all screens, `drawWorld` · `tutorial.js` (after screens; registered in `S.makeScreens`) · `main.js` loop.

## Architecture

- **Tick vs draw:** `Screens.tick()` is fixed 50 Hz (max 5 catch-up); `draw()` every frame. Never mutate gameplay state in `draw`.
- Entities live in `world.entities` (creation order = update = draw order); dead are `gone`, compacted end of tick. `flat` entities (traps) draw first.
- Teams have spatial `Grid`s: use `grid.query` + exact distance, never scan all bots (400+).
- **Coordinates:** world px; screen = `x + view.ox`. Visual anchors: trees/rocks/lakes/bushes centred on `(x,y)`; bots/player `(x+5,y+5)`; bullets `(x+1.5,y+1.5)`; campfire/pad/turret `(x+16,y+16)`. Hit/use ranges are independent of sprite size; resizing a sprite must not change them.
- **Zoom:** `S.ZOOM` scales the world only (`g.beginWorld/endWorld` around `drawWorld`). Inside, `view.w/h` are zoomed; `Input.mouseWorld` divides by zoom, so compute anything needing mouse-world (wall plan) BEFORE `beginWorld`. Use `g.circle`, not raw `setTransform`.
- `S.BOT_SPEED`/`PLAYER_SPEED` scale walking only (`Brain.applyMove`, `GameScreen.update`). `S.BOT_DODGE`, `S.PLAYER_HIT_RADIUS`, `S.BOT_STRAFE_HOLD` are tuning knobs.
- **Map:** `mapgen.js` 153x113 cells from `SEED` (W/H odd), 5x5 corner bases. Cells drawn as 2x2 250px blocks; collision/nav/caves/minimap per 500px cell. `World.randomSpawn` re-rolls inside walls.
- `Player.die` refills hp/hunger/thirst/warmth and resets upgrades.
- **Known quirks (leave):** player movement checks top-left point per axis (diagonals faster); no hotbar click handling.

## Rendering

- Sprites are painted once into cached offscreen canvases (`cached(key, build)`), carry `.ax/.ay` anchors for `g.sprite`, variants by `hash(x,y)`. Add a sprite = cached builder + one `g.sprite` call in the entity's `draw`. Animation = few cached frames via `sprites.frame(n, seed)`; never repaint per frame.
- Tanks: hull cached `tank(team, isPlayer, arch, vip)`; barrel drawn live `drawTankTop(ctx,x,y,angle,arch,vip)`; `this.aim` is draw-only memory.
- Item icons: 32x32, keyed by item `key`, in `ICONS` (sprites.js); a new item needs one. `icon` op lists in data.js are legacy.
- `hud.draw` restores `10px sans-serif`, left, alphabetic; any new drawing code must too.
- Menus use the dark panel style (`darkBox`, monospace, green titles, gold highlight). Block look: edit its painter in `tiles.js`; minimap/title use flat `color`.

## Death log

`S.deathLog` (hud.js) has exactly two hooks: `Bullet.update` lethal hit `kill(victim, killer, upgradeIdx, vx, vy)` (position before respawn), and `World.deathSweep` `death(f)` **before** `f.die()`. Related draw-only: `Bot.num`, `lastHit`/`lastHitAt` (a string like `'a spike trap'` is valid), `awardKill` return. Logged only if it involves player/turret or is within a screen of the player. `tick()` runs from `GameScreen.update`.

## Verify

No tests. Use headless Playwright and look at screenshots:

```js
const { chromium } = require('playwright');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
p.on('pageerror', e => console.log('ERR', e.message));
p.on('console', m => m.type() === 'error' && console.log('ERR', m.text()));
await p.goto('file:///ABS/PATH/index.html');
await p.evaluate(() => { const S = Skizzle; S.Screens.set(S.screens.game);
  for (let i = 0; i < 1000; i++) S.Screens.tick(); });
await p.screenshot({ path: 'shot.png' });
```

Tips: clear `localStorage` first; stage scenes with `world.entities = world.entities.filter(e => e === world.player)`; `world.time < 5000` is day; drive with `Screens.tick()`/`draw()`. Always `node --check src/*.js`, check console errors, crop-zoom small sprites. Perf: ~60 `draw()` calls in a crowded scene (~8 ms worst frame).

## Controls and screens

- Actions/default keys in `S.ACTIONS` (data.js); live bindings in `input.js`: `Input.key/isDown/setBind/resetBinds` (swap on conflict; Escape and 0-9 reserved). **Always look keys up via `Input.key(...)`**, never hard-code letters (exceptions: 0-9, Esc, Enter on title/crafting). Stored separately in `skizzle.controls` (not the save, so Reset Save keeps them). Actions added after a save get a spare key if the default is taken.
- Defaults: WASD, E use (everything within 40px, then selected item), Q/Enter inventory+crafting, hold M minimap zoom-out (whole map in dev mode), Tab auto fire, F pickup/hammer, C stats, wheel/Z/X hotbar, 0-9 upgrades, Esc pause, `` ` `` dev.
- Wheel is read in `input.js`, delivered as `onWheel(dir)` once per tick. Tab/bound keys are `preventDefault`ed.
- **Dev menu** (`DevScreen.items()`): state only in `S.dev` (never saved); cheats touch player state, inventory, `world.time` only, never called from update paths. God mode = accessor on player `hp`. Add new cheats there.
- `PauseScreen` draws a dimmed frozen game; `ControlsScreen` click-to-rebind (`Input.capture`); `ResetScreen` shows `Save.peek()`, wipe via `Save.clear()` + reload (controls survive).
- `InventoryScreen` is the only inventory/crafting UI (held stack in `this.held`, returned on close; recipe list scrolls). `ChestScreen`: Shift+click moves a stack.
- Hotbar-selected item counts for tools (no durability). `S.toolTier(world, kind)` -> 0/1/2.
- `S.gain(w, item, n)` is the path for all world pickups (trees, rocks, lakes, bushes, animal drops, Producers); shows `S.pickupNote` or "Backpack full". Crafting, chests, dev menu, F pickup have their own messages.

## Tutorial (`tutorial.js`)

Draw-only; reads `S.RECIPES/UPGRADES/BLOCKS`. Chapters in `CH`: `{title, short, len, steps:[{t,text,keys?,hl?}], draw(t)}`. A scene is a pure function of tick `t`, drawn on a 400x205 stage with the game's own sprites (`FALLBACK` for items without icons). Caption card height is sized per chapter (`maxLines`). Tab labels shrink (10px, 9px, then number only). Keep recipe lists, reach, hotbar size etc. in captions current. New chapters go in logical order; later chapter numbers shift.
