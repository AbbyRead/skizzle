# AGENTS.md

Guidance for AI agents (and humans) working on Skizzle. Read this before changing anything.

## What this is

A top-down 2D survival/war game on an HTML canvas. Open `index.html` by double-click; there is **no build step, no server, no dependencies, no tests framework**. Plain `<script>` tags (not ES modules) so it works from `file://`.

## Hard rules

1. **Gameplay numbers are sacred.** Speeds, damage, ranges, hit radii, loot tables, recipes, counts, hp, regen, timers, map data and spawn rules (`core.js`, `data.js`, update logic in `world.js`/`entities.js`) must not change unless the task explicitly says so. Visual work (sprites, HUD, screens) never touches them.
2. **Don't reorder or add `Math.random()` calls in update paths** unless asked. Keep logic call order identical (e.g. `t.die(w)` then `s.awardKill(w)` in `Bullet.update`).
3. **No ES modules, no bundler, no npm.** Everything hangs off the single global `Skizzle` namespace (`S`). New files must be added to `index.html` in the right order.
4. **Save format is versioned** (`skizzle.save`, `VERSION = 1` in `save.js`). Saved bots are matched by creation order within each team, so don't change how/in what order bots are created without handling that. Never put draw-only or transient state (aim angles, `lastHit`, log entries) in the save.
5. **The player's bot-style visuals must stay distinguishable**: player = blue tank with a white rim.

## Files and load order (`index.html`)

| File | Role |
|---|---|
| `src/core.js` | `Skizzle` namespace, constants (`BS`=500 px per map cell, 50 Hz tick, day length, counts), helpers |
| `src/data.js` | Blocks, upgrades, items (+ `use` callbacks), recipes, loot tables, rebindable action list (`S.ACTIONS`) |
| `src/mapgen.js` | Generates the arena (`S.MAP_ROWS`) from a fixed seed: maze + rooms + caves + 5x5 corner bases |
| `src/gfx.js` | Canvas, camera (`view`), draw helpers (`g.rect`, `g.text`, `g.sprite`, `g.icon`) |
| `src/sprites.js` | **Cached offscreen-canvas sprites** for map objects, tanks, bullets, item icons |
| `src/input.js` | Keyboard/mouse (`Input.held`, `Input.mouse`, `Input.mouseWorld`) |
| `src/world.js` | `GameMap`, spatial `Grid`, `Team`, `Inventory`, `World` (tick order, `deathSweep`) |
| `src/entities.js` | `Bullet`, `Fighter`/`Player`/`Bot`/`Turret`, resources, campfire, teleport pad |
| `src/brain.js` | **Bot brain** (`S.BotBrain`, `S.getNav`): roam/gather/engage/chase/flee, aim with lead + error, dodging, contact avoidance, per-bot personality, upgrade builds |
| `src/needs.js` | **Bot survival stats** (`S.BotNeeds`): hunger / thirst / warmth plus carried berries and water |
| `src/hud.js` | In-game HUD (survival bars, upgrades, hotbar) and the **death log** (`S.deathLog`) |
| `src/save.js` | localStorage save/load |
| `src/screens.js` | Screen stack + title/pause/inventory (inventory + crafting in one)/game screens, `drawWorld` |
| `src/main.js` | Boot, fixed 50 Hz update with `requestAnimationFrame` drawing |

Order matters: a file may only use things defined by files above it **at load time**. Using later-defined things inside functions called at runtime is fine (e.g. `hud.js` calls `S.Player`).

## Architecture notes

- **Tick vs draw:** `Screens.tick()` runs at fixed 50 Hz (up to 5 catch-up steps); `Screens.draw()` runs every frame. Game logic lives in `update()`, drawing in `draw()`. Do not mutate gameplay state in `draw`.
- **Entities** are in `world.entities` (creation order = update order = draw order). Dead things are marked `gone` and compacted at end of tick (`world.dirty`).
- **Teams** (`world.blue`, `world.red`) each have a spatial `Grid`; use `grid.query` + exact distance checks rather than scanning all bots (500+ red bots).
- **Coordinates:** world px; screen = `x + view.ox`, `y + view.oy`. The visual anchor differs per entity, and sprites must keep it:
  - Trees, rocks, lakes, bushes: centered on `(x, y)`.
  - Bots/player: visual centre is `(x + 5, y + 5)`; bullets `(x + 1.5, y + 1.5)`.
  - Campfire, teleport pad, turret: centre is `(x + 16, y + 16)`.
  - Hit/use ranges are unrelated to sprite size (bullet hit radius 10, player 20, turret 50, use range 40). Resizing a sprite must not change them.
- **Player death** (`Player.die`) resets hp/hunger/thirst/warmth to 100 and upgrades to base; hunger/thirst bars on the HUD therefore look nearly empty right after respawn. That is original behaviour, not a bug.

## Rendering conventions

- **Sprites** (`sprites.js`): each is painted once into an offscreen canvas and cached (`cached(key, build)`); each canvas carries `.ax/.ay`, its anchor point, used by `g.sprite(img, x, y)`. Variants are chosen by `hash(x, y)` so a given object keeps its look. Add new sprites by adding a cached builder plus one `g.sprite(...)` call in the entity's `draw`.
- **Animated** sprites use a small number of cached frames selected with `sprites.frame(n, seed)` (campfire flame, pad pulse). Don't repaint per frame.
- **Tanks:** hull is cached (`tank(team, isPlayer)`); barrel + hub are drawn live with `drawTankTop(ctx, sx, sy, angle)`. Player barrel follows the mouse; bots aim along a bullet in flight, otherwise their walk direction (`DIR_ANGLE`), easing via `sprites.turn`. The turret aims at its flying bullet. These angles (`this.aim`) are draw-only memory.
- **Item icons** are 32x32 sprites keyed by item `key` (`sprites.icon(key)`), drawn by `g.icon`. The old `icon` op lists in `data.js` are legacy/unused; new items need an entry in `ICONS` in `sprites.js`.
- **HUD text state:** `S.hud.draw` sets `ctx.font/textAlign/textBaseline` and restores `10px sans-serif`, left, alphabetic when done. Other screens assume those defaults, so any new drawing code must restore them too.
- Blocks/tiles still use the original flat style. Every menu screen (title, pause, controls, dev, inventory) uses the dark panel style (`darkBox`, monospace, green titles, gold highlight).

## Death log

`S.deathLog` (in `hud.js`) is fed by exactly two hooks:
1. `Bullet.update` on a lethal hit: `S.deathLog.kill(victim, killer, upgradeIdx, vx, vy)` (position captured *before* the victim respawns).
2. `World.deathSweep`: `S.deathLog.death(f)` called **before** `f.die()` so stats are intact for the cause (thirst/hunger/cold).

Supporting draw-only fields: `Bot.num` (per-team number for "red bot 34"), `fighter.lastHit`/`lastHitAt` (set in `bodyDamage`, non-lethal bullet hits, campfire), `Bot.awardKill` returns the upgrade index it rolled. Events are only logged if they involve the player/turret or happen within one screen of the player. `deathLog.tick()` is called from `GameScreen.update` (so it freezes while paused).

## How to verify changes

There is no test suite. Check with a headless browser and look at the pixels:

```js
// node, with Playwright available
const { chromium } = require('playwright');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
p.on('pageerror', e => console.log('ERR', e.message));
p.on('console', m => m.type() === 'error' && console.log('ERR', m.text()));
await p.goto('file:///ABSOLUTE/PATH/TO/index.html');
await p.evaluate(() => {
  const S = Skizzle, w = S.world;
  S.Screens.set(S.screens.game);          // skip the title screen
  // stage a scene: move the player, add entities, set stats, then tick/draw
  for (let i = 0; i < 1000; i++) S.Screens.tick();
});
await p.screenshot({ path: 'shot.png' });
```

Useful tricks: clear `localStorage` first so an old save doesn't interfere; `world.entities = world.entities.filter(e => e === world.player)` to stage a clean scene; set `world.time` (< 5000 is day); drive the sim directly with `Skizzle.Screens.tick()`; draw with `Skizzle.Screens.draw()`. Always run `node --check src/*.js` after edits, check for console errors, and look at screenshots of anything visual (zoom with a crop for small sprites). For perf, time ~60 `Screens.draw()` calls in a crowded scene; a worst-case frame was ~8 ms in software rendering.

## Zoom and bot speed (explicitly requested change)

- `S.ZOOM` (core.js, default 1.5) magnifies the world only: `GameScreen.draw` wraps `drawWorld` in `g.beginWorld(S.ZOOM)` / `g.endWorld()`. Inside that window `view.w/h` are the zoomed (smaller) size; outside they are the real canvas size, so the HUD and `enemiesOnScreen` are unaffected. `Input.mouseWorld` divides by `S.ZOOM`. Use `g.circle`, not raw `setTransform`, in world drawing.
- `S.BOT_SPEED` (core.js, default 0.3) multiplies bot walking speed in `Brain.applyMove` only, and `S.PLAYER_SPEED` (default 0.6) does the same for the player's walk in `GameScreen.update`. Upgrade values, bullets and saves are unchanged; the stuck-detection distances in `unstick` scale with it.
- Easier targets (explicitly requested): `S.BOT_DODGE` (default 0.35) multiplies every bot's chance to dodge a bullet (`brain.dodge`, 1 = original odds); `S.PLAYER_HIT_RADIUS` (default 30, was 20) is the player's bullet hit radius. Bot bullets keep radius 10.
- Bot sight (`SIGHT_X/Y`, `MAX_SHOT`) was left alone, so bots can still see and shoot slightly beyond the zoomed screen edge.

## Map (explicitly requested change)

- `mapgen.js` builds a 153 x 113 cell map (500 px cells, 76 500 x 56 500 px) from `SEED`; same map every session. Change `SEED`, `W/H` (keep both odd) or the room count there. Bases are 5x5 cells in the corners; `Team.spawn` uses their centres (cell 3 and `W-4`/`H-4`).
- Cells are drawn as 2x2 tinted 250 px blocks (`S.FINE`, `S.BLOCK`); collision, nav, caves and the minimap work per 500 px cell.
- `S.COUNTS` now has 200 bots per team (blue 200 + the player, red 200). The other counts are 4x the old ones (area is 4x). `World.randomSpawn` re-rolls until the spot is not inside a wall.
- `Nav` keeps at most `FIELD_CAP` BFS fields (least recently used are dropped); bot roam picks read the bot's own field (path distance is symmetric), so one field is built per pick, not six. Roam spots inside a cell are `BS * 0.5` wide.
- Caves hide a bot only from outside its own 500 px cell, so a cave is now a smaller window than before.
- The minimap is in `hud.js` (bottom-right HUD panel): a 23 x 23 cell window around the player, cached on an offscreen canvas and repainted every 400 ms (`MM_EVERY`). Enemies in caves are not shown. The pause screen no longer has a map.
- **Holding M (rebindable `map` action) zooms the minimap out** (`mapMode()` in `hud.js` reads `Input.isDown('map')` every frame, so there is no toggle state): a 61 x 61 cell window, pixel size chosen to leave room for the death log. **With dev mode on, holding M shows the whole 153 x 113 map instead** as a centred overlay (`fullMap` in `hud.js`): terrain is cached once per pixel size, every bot/turret dot is redrawn every frame, enemies in caves are shown, and a rectangle marks what the camera sees. Releasing M closes it; with dev mode off, holding M gives the zoomed-out window. `loadBinds` gives an action added after a save was made a spare key if its default is already taken.

## Known quirks (leave unless asked)

- Player movement checks only the top-left point per axis, so diagonals are faster. 
- There is no hotbar click handling.

## Controls (explicitly requested change)

- Defaults: WASD move, **E use** (everything within 40 px, then the selected item), **Q inventory**, **hold M to zoom out the minimap (whole map in dev mode)**, **Tab auto fire**, Enter opens the inventory/crafting screen (same as Q; inside it, Enter crafts the selected recipe), **scroll wheel selects the hotbar slot** (wraps around; Z/X still work as Hotbar Previous/Next), mouse click/hold fires, 0-9 spend upgrade points, Escape pauses.
- `S.ACTIONS` (data.js) lists the rebindable actions and their default keys. `input.js` keeps the live bindings: `Input.key(action)`, `Input.isDown(action)`, `Input.setBind(action, key)` (swaps with whichever action already had that key; Escape and 0-9 are reserved), `Input.resetBinds()`. Screens must look keys up through `Input.key(...)` instead of hard-coding letters. Fixed exceptions: 0-9, Escape, and Enter on the title/crafting screens.
- Bindings and the invert-scroll option are stored in their own localStorage key `skizzle.controls` (versioned), **not** in `skizzle.save`, so Reset Save leaves them alone and the save format is unchanged.
- The wheel is read in `input.js` (trackpad deltas are accumulated; ctrl+wheel is left to browser zoom) and delivered as `onWheel(dir)` to the top screen once per tick. Tab and any bound key are `preventDefault`ed, including key repeats.
- **Dev menu:** the `dev` action (default `` ` ``, rebindable) toggles `S.dev.enabled` on the game screen, which shows a "DEV" tag at the top of the screen and adds a **Dev Menu** button to the pause menu (`DevScreen` in screens.js). Cheats: upgrade points, refill stats, give items, god mode, freeze time, set day/night, teleport to base. It replaces the old hidden Shift+Q / Shift+P cheat. State lives only in `S.dev` (never saved) and turning dev mode off clears god/freeze. God mode defines an accessor for the player's `hp` (reads max health, ignores writes) instead of touching any damage code. Add new cheats to `DevScreen.items()`; keep them to player state, inventory and `world.time`, and don't call them from update paths.
- **Pause menu:** `PauseScreen` draws a dimmed copy of the frozen game (`S.screens.game.draw`, draw-only) with Resume, Controls, Dev Menu (only while dev mode is on) and Quit to Title (saves first). Escape resumes. Buttons come from `layout()`.
- `ControlsScreen` (reachable from the title and pause screens) is click-to-rebind: click a row, press a key. While it listens, `Input.capture` makes every key `preventDefault`ed.

## Bot brain (`brain.js`)

- `Bot` (entities.js) only owns tick order; `bot.brain.update(w)` moves, `brain.fight(w)` aims/shoots, `brain.pickUpgrade(w)` replaces the old random upgrade roll, `brain.respawn()` runs on death, `brain.onHit(shooter)` is called from the non-lethal branch of `Bullet.update`.
- Personality is derived from (team, bot number), so it is stable across sessions and never saved. Tuning knobs are the `ARCHETYPES` table and the constants at the top (`SIGHT_X/Y`, `AVOID_R`, `MAX_SHOT`, `UPGRADE_CAP`).
- Navigation uses cached BFS distance fields per goal cell (`Nav`). Bots only engage with a clear line of sight; enemies in caves stay hidden unless in the same cell (original rule).
- **Spreading out / exploring (explicitly requested, reworked):** bots share a per-team "last visited" map (`teamVisit`, marked as bots walk and when a roam goal is picked/claimed). `pickActivity` scans every reachable cell and goes to the cheapest one, where cost = path distance in cells minus a bonus (`ROAM_PULL`) for cells the team has never visited or hasn't visited for up to `ROAM_HORIZON` ticks. Picking the *nearest* unexplored cell, not a random far one, is what makes bots sweep side corridors and dead ends instead of all re-walking the main routes (the old far-goal scoring left ~25% of cells and 56 of 57 dead ends unvisited after 20 minutes). Crowded bots reach out a bit farther, rushers lean toward the enemy base, goals are claimed so teammates choose different cells. Because roam legs are now short, the chance of choosing GATHER is multiplied by `GATHER_SCALE` and it heads for the closest of 5 random resources. `sepScan`/`separate` (every 4 ticks / every tick) still gently push a non-fighting bot away from teammates within `SEP_R`; the player counts as a teammate there (it has no `brain`, so `sepScan` checks `f instanceof S.Player` too), otherwise blue bots walk straight through you. Blind-shot alerts pull in fewer bots when teammates are already fighting. Nothing is saved. Measured with 200 bots a side (headless, ticks sampled every 5): cells ever visited after 10 min of game time 61% -> 99%, after 20 min 76% -> 100%; share of all bot traffic on the busiest 10% of cells 52% -> 32%.
- Bots never pick Bullet Speed (above 20 px/tick bullets skip the 10 px hit radius).
- Known (old counts, 500 red vs 99 blue): chokepoint fights favoured red heavily. Counts are now 200 vs 200; that sim was not redone.

## Inventory + crafting screen

`InventoryScreen` (screens.js) is the only inventory/crafting UI: a 10-column backpack grid (first row = hotbar, purple outline = selected hotbar slot; click a stack to pick it up, click a slot to drop it; drag also works) beside recipe cards with a Craft button (stacked below the grid in narrow windows). Q/Esc close it; the `craft` key (Enter) opens it from the game and crafts the selected recipe while it is open. There is no separate crafting screen any more. The held stack lives on the screen (`this.held`) and is returned to the backpack on close; it edits slot contents directly and calls `inv.craft`. Recipes and `Inventory` logic are untouched.

## Bot needs and gathering (explicitly requested, stages 1 and 2)

Bots now have to eat, drink and keep warm. `S.BOT_NEEDS` (core.js) switches the whole thing off; every number lives in `S.BN` (core.js).

- **Stats** (`needs.js`, `bot.needs`): hunger, thirst, warmth on a 0..100 scale (the player keeps its own 10000-scale values), plus `berries` / `water` carried (max `carryMax` each). `BotNeeds.update` runs from `Bot.update` right after movement. Drain is gentler than the player's (hunger ~13 min, thirst ~8 min from full). Warmth falls at night unless the bot stands in a cave or on its own team's base (`brain.sheltered()`), recovers by day, and recovers faster within `fireR` of a lit campfire (`nav.fires`, refreshed every 500 ticks). Carried food/water is used automatically below `seekAt`. At 0 in any stat a bot loses `starveDmg` hp per tick and **does not regenerate**; it can die of it (`deathSweep`, death log says "died of thirst / starved / froze to death" for bots too).
- **Brain** (`brain.js`): new state `NEED` (6, `'need'`). `needsCheck` runs every 16 ticks for bots that are roaming, idle or gathering (never mid-fight): thirst/hunger below `seekAt` with nothing carried, or warmth below `coldAt` at night. `seek(kind)` picks the nearest source by path distance (lake/bush with stock, lit campfire, own base or cave for warmth), `needAct` walks there and harvests one unit every `takeTicks` until topped up and carrying `stockUp`. Cold bots wait in shelter until day (or until the fire dies / they get thirsty). Ordinary "for show" gathering at a bush or lake now also takes one unit for real (`gatherTake`); trees and rocks are still for show. Nothing in the new code uses `Math.random()`.
- **Stock** (`entities.js`, `Stocked`): `Bush` (4 berries, +1 per 1500 ticks) and `Lake` (12 drinks, +1 per 200 ticks) have a `stock`. Only bots draw it down; the player's `use()` is unchanged and unlimited. Used-up ones are drawn faded. Plain counters, no randomness.
- **Saves:** unchanged (`VERSION = 1`). Needs, carried items and stock are transient: bots start every session with fresh stats and empty hands. If per-bot stats are ever saved, bump `VERSION` and add a migration (bots are matched by creation order).
- **Dev menu:** "Bot Info Overlay" draws state, H/T/W and carried items above every bot on screen (`Bot.drawInfo`, draw only, state in `S.dev.botInfo`); "Bot Needs" toggles `S.BOT_NEEDS` live.
- **Measured** (headless, 400 bots, two full day cycles): no deaths from needs, bush stock stayed ~75-95% full, lakes ~100%, no measurable tick-time change. Not built yet (stage 3): bots crafting campfires/turrets.
