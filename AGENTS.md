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

## Keep the tutorial current

- When you add a major feature, add it to the tutorial (`tutorial.js`) in the same change, without waiting to be asked.
- Whenever gameplay changes, check that the tutorial's captions, keys, numbers and scenes still match the code, and fix any that don't.

## Files and load order (`index.html`)

| File | Role |
|---|---|
| `src/core.js` | `Skizzle` namespace, constants (`BS`=500 px per map cell, 50 Hz tick, day length, counts), helpers |
| `src/names.js` | `S.botName(team, num)`: unique generated first + last name per bot (loaded right after `core.js`) |
| `src/data.js` | Blocks, upgrades, items (+ `use` callbacks), recipes, loot tables, rebindable action list (`S.ACTIONS`) |
| `src/mapgen.js` | Generates the arena (`S.MAP_ROWS`) from a fixed seed: maze + rooms + caves + 5x5 corner bases |
| `src/gfx.js` | Canvas, camera (`view`), draw helpers (`g.rect`, `g.text`, `g.sprite`, `g.icon`) |
| `src/sprites.js` | **Cached offscreen-canvas sprites** for map objects, tanks, bullets, item icons |
| `src/input.js` | Keyboard/mouse (`Input.held`, `Input.mouse`, `Input.mouseWorld`) |
| `src/world.js` | `GameMap` (also holds placed walls), spatial `Grid`, `Team`, `Inventory`, `World` (tick order, `deathSweep`, `critterAt`) |
| `src/entities.js` | `Bullet`, `Fighter`/`Player`/`Bot`/`Turret`, resources, wandering animals (`Critter`), campfire, teleport pad |
| `src/brain.js` | **Bot brain** (`S.BotBrain`, `S.getNav`): roam/gather/engage/chase/flee, aim with lead + error, dodging, contact avoidance, per-bot personality, upgrade builds |
| `src/needs.js` | **Bot survival stats** (`S.BotNeeds`): hunger / thirst / warmth plus carried berries and water |
| `src/hud.js` | In-game HUD (survival bars, upgrades, hotbar) and the **death log** (`S.deathLog`) |
| `src/save.js` | localStorage save/load |
| `src/screens.js` | Screen stack + title/pause/inventory (inventory + crafting in one)/game screens, `drawWorld` |
| `src/tutorial.js` | Ponder-style tutorial screen (`S.TutorialScreen`), loaded after `screens.js`; registered in `S.makeScreens` |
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
- **Player death** (`Player.die`) refills hp, hunger, thirst and warmth (explicitly requested fix) and resets upgrades to base.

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

## Tutorial (explicitly requested)

`tutorial.js` adds a **Tutorial** button to the title screen (`S.screens.tutorial`). It is draw-only: it reads `S.RECIPES`, `S.UPGRADES` and `S.BLOCKS` for its text and colours, and never changes the world, the save or any gameplay number. Chapters are entries in the `CH` array: `{ title, short, len, steps: [{ t, text, keys?, hl? }], draw(t) }`. A scene is a pure function of the tick counter `t` (50 per second), so pause, replay, step skipping and clicking the timeline just set `t`. Scenes are drawn in a 400x205 logical stage scaled to fit, using the game's own cached sprites. If gameplay text changes (recipes, reach, campfire time, hotbar size), update the captions in `CH`. Stone, campfire and teleport pad have no 32px icon in `sprites.js`, so the tutorial borrows their world sprites (`FALLBACK`). Keys: Left/Right step, Space pause, R replay, Esc close.

The bot chapters (Roam, Fight, Needs, Types) describe `brain.js` / `needs.js` in words and pictures: shortest-path corridor walking toward cells the team has not visited lately, claimed goals and separation, line of sight, reaction delay, lead + aim error, strafing at a preferred range, dodging, fleeing and chasing, shelter at night, and the archetype table (`ARCH` in `tutorial.js` mirrors the names, shares, ranges and favourite upgrades of `ARCHETYPES` in `brain.js`). If those tables change, update `ARCH` and the captions.

## Pickup, ammo display, steadier strafing (explicitly requested)

- `pickup` action (default F, `GameScreen.pickup`) returns the nearest turret / campfire / pad to the backpack. A re-placed turret has full hp.
- `hud.js` `ammo()` shows ready/out bullets, bounces left and reload (draw only). Player bullets use `sprites.playerBullet()`.
- `S.BOT_STRAFE_HOLD` (core.js, 2.5) lengthens bot strafe legs; 1 = original.

## Food and water (explicitly requested)

- `S.BERRY_FOOD` / `S.WATER_DRINK` (core.js, 100 each, were 10) set what one berry / water restores for the player. Bots use `S.BN`.

## Regeneration (explicitly requested)

- `Fighter.regen` heals `S.REGEN_PER_SEC` (1) hp per second per point, spread over ticks, for the player and bots. hp can be fractional.

## Health bar markers (explicitly requested)

- `S.drawBarBadges` (entities.js, draw only) marks bots with Armor or Regeneration. Armor only reduces body damage, never bullet damage.

## Farm, well, saved buildings (explicitly requested)

- `Farm` / `Well` (entities.js) produce for the player only (`S.PRODUCE_TICKS`, `S.PRODUCE_MAX`).
- The save has an optional `placed` list (turret, campfire, pad, farm, well, planted tree). VERSION stays 1 so older saves load. A new buildable must be added to `placed`, `restore` and `GameScreen.pickup`.

## Stats panel (explicitly requested)

- `stats` action (default C) toggles `S.hud.showStats`, which keeps the upgrade list visible.

## Bot play styles (explicitly requested)

- `brain.style` (rammer / camper / runner / coward / '') comes from the bot number (per 10: 1 rammer, 2 camper, 2 runner, 1 coward, 4 normal), is never saved, and sits on top of the archetype. Rammers don't shoot; they flash, charge, hit and back off. Campers hold still 24 of every 30 s and never flee a fight. Runners weave at 1.7x speed, shoot for ~4 s, then flee.
- **Coward** (`brain.opening`, `decide`): flees any target it sees unless it has an *opening*: the target is under half health, it is ENGAGEd with someone else, or a teammate is already ENGAGEd on it with line of sight. Then it pounces (`pounceUntil`, 200 ticks) as a long-range shooter (range >= 380, flees earlier) and flees again when that runs out. Always flees when shot from out of sight. Re-checked every 8 ticks.

## Looks, names, grudges (explicitly requested)

- **Looks** (draw only, `entities.js`): the archetype now changes the tank itself instead of a corner badge (`S.drawArch` is gone): `sprites.tank(team, isPlayer, arch)` picks the hull (rusher arrowhead with orange chevrons, sniper slim camo hull, tank wide treaded hull with a steel plate, scavenger cube with a loot sack, balanced cube with teal trim) and `sprites.drawTankTop(ctx, x, y, angle, arch)` the barrel (short orange cannon, long scoped barrel, thick banded barrel, brass barrel, teal-banded standard). The player and unknown arch use the original cube. Hulls are cached per team/arch; the barrel is drawn live. `S.drawStyle` still marks the style (spikes / sandbag ring / stripes / white flag). Hit radii and speeds are unchanged. The tutorial's Types chapter passes the arch to its `tank()` helper.
- **Names** (`names.js`): `bot.name` is set in `World.addBot` from (team, num) by walking a 154 x 151 first/last grid with a coprime step, so names are unique within a team (checked for 600/team), stable, and never saved. Used by the death log (`nameOf` in `hud.js`) and by `Bot.drawName` (tag above the health bar; `S.SHOW_NAMES` in `core.js` turns tags off). A gold name with a red target mark means that bot holds a grudge against the player.
- **Grudges** (`brain.js`): `S.noteDeath(victim, killer)` is called *before* `victim.die()` from exactly two places: the lethal branch of `Bullet.update`, and `World.deathSweep` (body damage, using `lastHit` if it is under 150 ticks old). The victim remembers the killer (`brain.grudge`, kept across respawns, 6 min, only bots with `aggr >= 0.4` that are not cowards; at most `MAX_AVENGERS` = 5 bots hunt the same killer). `hunt()` runs from `decide`: a peaceful bot (roam / idle / gather, campers excepted) walks toward the killer's cell, re-aimed every 100 ticks, using the CHASE state, if the walk is under `HUNT_CELLS`. On sight it prefers the grudge target (`sense`), fights it more boldly (flee threshold x0.4) and never gives up the line. Killing the grudge target calls `settled()`, clears it and the death log adds "revenge!". No new `Math.random()` calls were added. Nothing is saved.
- **Adapting after death** (`brain.adapt`, `setStyle`, `SWITCH` in `brain.js`): `respawn()` counts a death and, in about 4 of 10 deaths (decided by a hash of bot number and death count, no `Math.random()`), swaps the style per the `SWITCH` table (a styled bot picks another style or drops back to normal, normal picks any, so normal shooters stay common in the long run; see the table). `setStyle` re-derives range, flee threshold and grudge eligibility from the archetype's base values (`baseRange`, `baseFlee`); the markings follow `brain.style` automatically. Styles are transient, so a reload starts every bot back on its number-based style.

## Gathering tools (explicitly requested)

- Ten tools plus a Fish item (`data.js`, ids 16-26): Pickaxe (rocks), Axe (trees), Hoe (bushes, farms), Bucket (lakes, wells), Fishing Rod (lakes), each with a Gold version. Recipes are appended after the original five; the gold ones need 3 gold nuggets.
- **Only the selected hotbar item counts** and there is no durability (saves are unchanged, `VERSION = 1`; new item ids simply load). `S.toolTier(world, kind)` returns 0/1/2 for the selected tool of that `kind` (pickaxe, axe, hoe, bucket, rod). Every number is in `S.TOOL` (core.js), indexed by tier: extra loot rolls for rocks and trees, extra berries / water per E, `produceBonus` for Farm / Well collection, `fishChance`, `fishFood`, `fishHeal`.
- Used in `Tree/Rock/Bush/Lake.use` and `Producer.use` (entities.js). The first loot roll happens exactly as before; extra rolls (and the fish roll) only happen when a tool is selected, so bots and the no-tool path are untouched. The rock's 11 uses are unchanged.
- The fishing rod takes the place of the water drop (a Fish instead of water), so a Bucket and a Rod can't be combined. Fish are eaten with E like a berry, or cooked at a lit campfire (see "Food, bandage, torch").
- HUD shows a chip with the selected tool's name and `hint`. `InventoryScreen`'s recipe list now scrolls with the mouse wheel (clipped window, scroll bar), because there are 15 recipes. Icons are in `sprites.js` (`paintPickaxe` etc.). Dev menu: "Give All Tools". Tutorial: new **Tools** chapter (7); the Craft chapter still draws only the first five recipes.

## Bases are safe zones (explicitly requested)

- Blocks 3 (red base) and 4 (blue base) belong to a team (`Team.homeBlock`). **A bullet that enters the ENEMY team's base is destroyed** (recalled to its shooter) in `Bullet.update`, before the hit check, so nothing inside a base can be shot from outside. Own-team bullets inside their own base are unaffected, and turret bullets follow the same rule.
- **An enemy tank standing in a base burns** `S.BASE_BURN` (core.js, 0.1) of its max health per second: `Fighter.baseBurn(w)` runs from `Player.update` and `Bot.update` (never turrets) and subtracts `upgrades[1] * BASE_BURN * TICK_MS / 1000` per tick, so it always dies in 10 s whatever its max health, armor or regeneration (armor is ignored, regen is skipped while burning). A pulsing red ring (`S.drawBurn`, draw only) shows it, and the death log says "destroyed in the enemy base" (`lastBurn` / `burning()`).
- **Bots keep out:** `S.getNav(world, team)` now returns one `Nav` per team that treats the enemy base cells as walls, so bots never route into them (a goal deep inside one is unreachable, they stop at the edge). A bot that somehow ends up inside just burns and respawns. Measured over 6000 ticks with 400 bots: no bot was ever in an enemy base and none burned.
- No new `Math.random()` calls. Nothing is saved. Tutorial: The Goal chapter has two new steps (safe zone, burn).

## Wandering animals (explicitly requested)

An easy, passive "enemy": cows, pigs and chickens that just wander. More animals are planned, so it is table driven.

- **Species** are rows of `S.SPECIES` (data.js): `hp`, `speed` (px/tick), `walk` / `idle` tick ranges, `drop` (`[item key, count]`) and `points` (upgrade points per kill). `S.CRITTERS` (core.js) is how many of each exist (30 cows, 20 pigs, 20 chickens, against 400 bots), `S.CRITTER_RESPAWN` is the respawn delay (3000 ticks). **To add an animal:** a `S.SPECIES` row, a count in `S.CRITTERS`, and a painter in `CRITTERS` in sprites.js (painted facing right on 40x30, body centre at 20,17; `sprites.critter(kind, dir, frame)` caches both directions and two walk frames). Then add it to the tutorial's `ANI` if it should appear there.
- **`S.Critter`** (entities.js) stands for a while, walks in a random direction for a while, pauses when blocked, and never attacks or flees. It treats walls and BOTH bases as solid (radius 10 corner checks), so animals never enter a base. It is **not on a team**: it lives in `world.entities` (created last in `World.build`, so nothing earlier changes) and in `world.critters` / `world.critterGrid`.
- **Hits:** in `Bullet.update`, right after the team hit check, a bullet fired by the **Player or a Turret** is tested against `w.critterAt(x, y, s.range)`; bot bullets pass straight through, and bots/turrets never target animals. A hit does `s.upgrades[3]` damage. A kill drops `drop` into the player's backpack (lost if the pack is full), calls `shooter.awardKill(w)` `points` times (a turret kill gives the player points), then the animal is out of the grid until it respawns at a new spot.
- **Randomness:** animals use their own seeded generator `S.critterRand` (core.js), never `Math.random()`, so adding them did not change the random sequence of anything else.
- **Meat** (item id 27, `S.MEAT` in core.js): E eats it for `food` hunger and `heal` hp, or cooks it beside a lit campfire (see "Food, bandage, torch").
- **Not saved** (save format unchanged, `VERSION = 1`): the herd is regenerated every session. Not on the minimap yet.
- Dev menu: "Teleport to Nearest Animal" (player position only) and Meat added to "Give Food & Water". Tutorial: new **Animals** chapter (8), and the Upgrades chapter tab label was shortened to "Upgrade" so 13 tabs still fit.

## Buildable wall (explicitly requested)

- **Item/recipe:** Wall (item id 28, 20 stone + 10 wood, last recipe). `S.WALL` (core.js): 200 x 30 px slab, 300 hp, `reach` 50 px in front of the player.
- **Placement** (`S.wallPlan(w)`, entities.js; used by `World.placeWall` and the preview): the wall is centred `reach` px ahead of the player along the axis the mouse is further along, and turned ACROSS that look direction (looking left/right -> vertical wall, up/down -> horizontal). Axis-aligned only. It is refused (red preview) on rock, in either base, overlapping another wall, or with any tank within 16 px of it. The preview (`S.drawWallGhost`) is draw only; `GameScreen.draw` computes the plan BEFORE `g.beginWorld`, because `Input.mouseWorld` needs the real (unzoomed) view size.
- **Collision lives in `GameMap`** (world.js): `addWall/removeWall` bucket each `Wall` per 500 px cell (every cell its rectangle touches); `solidAt` now also returns true inside a wall, so bots, bullets, animals and the player all collide without further changes. `wallAt(x, y)`, `wallBox(x0, y0, x1, y1)` and `wallSeg(ax, ay, bx, by)` (exact slab test) are all no-ops while `wallCount` is 0. Register walls with `World.addWall`, never `add`. Remove with `Wall.remove(w)`.
- **Sight:** `brain.clear` samples every 90 px, which would skip a 30 px wall, so it also calls `map.wallSeg`. Anything that needs line of sight must use `clear`.
- **Bullets** (`Bullet.update`, checked before the enemy hit test so nothing behind a wall is hit through it): a bullet inside a wall steps back to where it was, flips the axis it came in through, counts as a bounce and does its damage (`upgrades[3]`) to the wall. Bot, turret and player bullets all do this. Bots never aim at walls (no line of sight), so walls mostly wear down from player fire and stray bounces; at 0 hp the wall is removed.
- **Player:** walking checks a 22 px box against walls (`GameScreen.update`), on top of the old top-left-point test. Animals treat walls as solid in `Critter.ok`.
- **Pick up:** F (reach 40 px from the wall's edge, `Wall.distTo`) returns a Wall to the backpack; its damage is forgotten.
- **Saved:** `placed` entry `['wall', x, y, vert ? 1 : 0, hp]` (save VERSION stays 1; older saves load without walls).
- **Known limits:** bot navigation (`Nav`) works per 500 px cell and does not know about walls. A bot whose corridor is fully walled off bumps into it, the existing `unstick` logic re-picks a goal after two stalls, and it may pick the same route again. Walls are not on the minimap. Walls may not be placed in bases, so a base can't be sealed in, but a corridor can.
- Tutorial: new **Walls** chapter (9). The chapter tab labels now drop to 10 px, then to just the number, so 14 tabs fit. Dev menu: Give Buildables now includes 10 walls.

## Hammer, chest, gold turret, boots, backpack (explicitly requested)

New items (`data.js`, ids 29-33, recipes appended after the Wall; numbers in `core.js`: `S.HAMMER`, `S.CHEST_SLOTS`, `S.GOLD_TURRET`, `S.GEAR`). Icons are in `ICONS` in `sprites.js`; the chest also has a world sprite (`sprites.chest()`) and the gold turret its own colours (`turretBase(tier)`, `drawTurretTop(..., gold)`).

- **Hammer** (tool kind `hammer`, so the HUD chip shows its hint): with it selected, F (`GameScreen.pickup` -> `GameScreen.hammer`) repairs the nearest *damaged* Wall or Turret within `S.HAMMER.reach` by `S.HAMMER.repair` (25%) of its max hp per press (`Wall.repair`, `Turret.repair`). If nothing in reach is damaged, F picks buildings up exactly as before. Damaged turrets draw a small hp bar (draw only).
- **Chest** (`S.Chest`, entities.js): a placed, non-solid storage box with its own `Inventory(S.CHEST_SLOTS)`. `Chest.use` only sets `world.chestOpen`; `GameScreen.use` then pushes `S.screens.chest` (`ChestScreen`, screens.js: chest on top, backpack below, click to pick up / drop, Shift+click moves a stack across) and does NOT use the selected item, so E next to a chest always opens it. F picks it up only while empty ("Empty the chest first" otherwise). Saved as `['chest', x, y, 0, 0, [[id, count], ...]]`.
- **Gold turret** (`Turret` has `tier`, 1 or 2): tier 2 gets `S.GOLD_TURRET.hp` max hp, `S.GOLD_TURRET.reload` added to its Reload Speed (base turret 0, so it fires every 13 ticks instead of 21) and watches `S.GOLD_TURRET.view` x the screen-sized area (`Fighter.enemiesOnScreen(k)`, k = 1 for everyone else). Bullet damage, speed, bounces and hit radius are the plain turret's. `World.placeTurret(x, y, tier)`; F returns the matching item with full hp. Saved as a 6th element of the `turret` entry (`tier`); older saves load as tier 1.
- **Boots / backpack**: used up with E (`Player.equip`, called from the item's `use`) and kept for good in `player.gear = { boots, pack }`: not reset by `Player.die`, saved as `gear: [boots, pack]` (VERSION stays 1, optional field). Boots add `S.GEAR.bootsSpeed` to the Speed upgrade in the player's walk only (`GameScreen.update`; the upgrade list, bots and bullets are unaffected). A backpack calls `inv.grow(S.GEAR.backpackSlots)`; the inventory size is therefore **no longer fixed at `S.INV_SIZE`**: use `inv.slots.length` (the inventory screen and `Save.load` already do; `S.INV_SIZE` is only the starting size). `Save.load` applies `gear` before it reads the inventory so the extra slots exist. One of each at a time; a second use is refused and not consumed.
- Dev menu: "Give Hammer, Chest, Gold Turret, Boots, Backpack". Tutorial: new **Gear** chapter (10).

## Spike trap, landmine, gate (explicitly requested)

New items (`data.js`, ids 34-36, recipes appended after the Backpack; numbers in `core.js`: `S.SPIKE`, `S.MINE`, `S.GATE`). Icons in `ICONS` in `sprites.js`; world sprites `sprites.spikes(wear)`, `sprites.mine()`, `sprites.gate(vert, tier)`.

- **Spike Trap** (20 wood + 20 stone; `S.SpikeTrap`, entities.js): E lays it at the player's feet (`World.placeTrap('spike')`, refused on rock, in either base or inside a wall; the item is kept). Every tick it looks up RED tanks in `world.red.grid` within `S.SPIKE.radius` of its centre; any it finds take `S.SPIKE.damage` (armor ignored) through `S.trapHurt`, then it rests `S.SPIKE.every` ticks and loses one of `S.SPIKE.hits` uses (gone at 0; the sprite rusts at 2/3 and 1/3 left). Blue tanks and bots are never hurt.
- **Landmine** (10 coal + 10 salt, i.e. gunpowder; `S.Landmine`): when a red tank comes within `S.MINE.trigger` px it hits EVERY red tank within `S.MINE.blast` px for `S.MINE.damage` once, then plays an explosion for `S.MINE.boom` ticks and is removed. F can pick it up until it blows.
- **Bots cannot see traps**: no brain, nav or fight code looks at them, so bots never route around or avoid them. Keep it that way (do not add trap awareness to `brain.js` without being asked).
- **Kill credit** (`S.trapHurt`): a lethal trap hit does `S.noteDeath(victim, player)` (grudge), `victim.die`, `player.awardKill` (+1 upgrade point, like a turret kill) and a death-log line "X killed by a spike trap / a landmine". A non-lethal hit sets `lastHit` to the string `'a spike trap'` / `'a landmine'` (strings are already understood by `deathLog.nameOf`). No `Math.random()` anywhere in the new code.
- **Draw order**: traps set `flat = true`; `drawWorld` draws `flat` entities first so tanks (created earlier in the list) are not hidden under them.
- **Gate** (20 stone + 20 wood; `S.Gate extends S.Wall`): same slab, `S.wallPlan` placement and preview, hammer repair (`Wall.maxHp`, `S.GATE.hp`) and F pick-up as a wall, saved as `['gate', x, y, vert ? 1 : 0, hp]`. It carries `gate = true`. **Team rule:** `GameMap.solidAt / wallAt / wallBox / wallSeg` take an optional last argument `pass`; when true they skip gates. The player's walk (`GameScreen.update`), blue bots (`brain.pass`, used by `free`, `clear`, `applyMove`) and blue bullets (`Bullet.update`, `own = shooter.team === w.blue`) pass true, so they walk, see and shoot through a gate; red bots and red bullets treat it as a wall (bullets bounce and wear it down). Animals, `randomSpawn` and `wallPlan` do not pass, so a gate is solid to them. Any new code that asks "can this fighter stand/see/shoot here" must pass the fighter's side the same way.
- **Saved** (VERSION stays 1): `['spike', x, y, hitsLeft, 0]`, `['mine', x, y, 0, 0]` (not while exploding), `['gate', ...]`; older saves load without them. Pick-up (`GameScreen.pickup`) returns all three; a worn spike trap comes back as a fresh item.
- Dev menu: "Give Buildables" now also gives 10 gates, 10 spike traps and 10 landmines. Tutorial: new **Traps & Gate** chapter (11); chapter tabs now try 9 px before falling back to just the number (16 tabs).
- Not done / limits: traps and gates are not on the minimap; bot `Nav` still does not know about gates, so red bots can keep bumping into a gate that seals a corridor (same as walls).

## Wood wall, gold wall, decoy, bed (explicitly requested)

New items (`data.js`, ids 37-40, recipes appended after the Gate; numbers in `core.js`: `S.WOOD_WALL`, `S.GOLD_WALL`, `S.DECOY`). Icons in `ICONS` in `sprites.js` (`paintWallIcon`, `paintDecoy`, `paintBed`); world sprites `sprites.wall(vert, wear, kind)`, `sprites.decoy()`, `sprites.bed()`.

- **Wood wall** (15 wood; `S.WoodWall extends S.Wall`, `kind = 'wood'`) and **gold wall** (2 gold + 20 stone + 10 wood; `S.GoldWall`, `kind = 'gold'`): the same slab, `S.wallPlan` placement and preview, bullets, hammer and F pick-up as a stone wall; only `maxHp` (`S.WOOD_WALL.hp` 100, `S.GOLD_WALL.hp` 900, stone is 300) and the palette (`WALL_PAL` in sprites.js) differ. `World.placeWall(kind)` takes `undefined` (stone), `true` / `'gate'`, `'wood'` or `'gold'`. Saved as `['woodwall' | 'goldwall', x, y, vert ? 1 : 0, hp]` (VERSION stays 1). Subclass checks must test `Gate`, `GoldWall`, `WoodWall` before plain `Wall` (save, pickup).
- **Decoy** (30 wood + 30 stick + 10 leaf): a `Turret` with `tier = 3` and `decoy = true`, so it sits in the blue grid and every existing turret path works unchanged (bots shoot it, death log, minimap square, hammer, F pick-up, save as `['turret', x, y, hp, 0, 3]`). It has `S.DECOY.hp` (500), no bullets (`bulletCount` 0) and `update` returns at once, so it never shoots. `brain.sense` subtracts `S.DECOY.pull` (120) from the target score of a decoy, so bots prefer it unless the player is clearly closer; this is the only brain change. Bots still need line of sight, and a bot that already has a target keeps it (the existing -150 stickiness is stronger than the pull). The death log calls it "Decoy".
- **Bed** (20 wood + 10 stick + 15 leaf; `S.Bed`, entities.js): placed at the player's feet (`World.placeBed`, refused on rock, inside a wall and in the red base; your own base is fine). E within 40 px **at night** sets `world.time = 0` (start of the next day; with dev Freeze Time on it also moves `S.dev.frozenAt`); by day it only logs "You can only sleep at night". Like the chest it sets `w.bedUsed`, so `GameScreen.use` does not also use the selected item. It is instant: nothing is simulated while skipping, bots just see the clock jump. Saved as `['bed', x, y, 0, 0]`; F picks it up.
- Dev menu: "Give Buildables" now also gives 10 wood walls, 10 gold walls, 3 decoys and a bed. Tutorial: new chapter **Wall Types, Decoy & Bed** (12, tab label "Decoy"), 17 chapters now.
- Not done / limits: bots do not path around decoys or beds (they are not solid); decoys and beds are not on the minimap (decoys show as the turret square); like walls, the wall variants are unknown to bot `Nav`.

## Food, bandage, torch (explicitly requested)

New items (`data.js`, ids 41-45, recipes appended after the Bed; numbers in `core.js`: `S.COOK`, `S.JERKY`, `S.BANDAGE`, `S.TORCH`). Icons in `ICONS` in `sprites.js`. Nothing new is random and the save format is unchanged (`VERSION = 1`; items are saved by id).

- **Cooking** (no recipe): raw Meat / Fish (`rawFood` in data.js). `Campfire.use` now sets `w.fireNear` (reset to 0 at the top of `GameScreen.use`): 1 = a lit fire is within 40 px, 2 = only fires that were out (they are relit by that same press, as before). With 1, E turns ONE raw unit into Cooked Meat / Cooked Fish (`S.COOK`: meat 1000 hunger + 10 hp, fish 600 + 6; raw is still `S.MEAT` / `S.TOOL.fishFood`). With 2, E only relights and the food is kept (so it is not wasted raw). With 0 it is eaten raw exactly as before. If the pack is full and it was the last raw unit, it is swapped in place. Holding E cooks a stack at key-repeat speed.
- **Jerky** (1 meat + 1 salt -> 2 jerky): eaten with E for `S.JERKY` (600 hunger + 5 hp), needs no fire. There is no spoilage in this game and no stack cap on any item, so "doesn't spoil / stacks high" is simply how every item already behaves; what jerky adds is a use for salt and food without a campfire.
- **Bandage** (5 leaf + 5 stick): E heals `S.BANDAGE.heal` (20) hp at once; at full health it logs "Already at full health" and is NOT used up.
- **Torch** (5 stick + 2 coal): a tool of kind `torch` (no `use()`, like the gathering tools; only the SELECTED hotbar item counts, no durability, HUD chip shows its hint). At night (`!w.isDay()`) `Player.update` takes `S.TORCH.warmth` (0.5) off the 1 warmth lost per tick, so warmth can be fractional. `S.drawTorchLight` (entities.js, draw only, called from `GameScreen.draw` inside the zoom window) paints a warm additive glow of `S.TORCH.light` (110) px radius and a small flame by the tank, flickering with the clock. The light is cosmetic: it does not change bot sight, and bots have no torches.
- Dev menu: "Give Cooking Kit" (raw food, salt, torches, bandages, a campfire). Tutorial: new chapter **Food, Bandage & Torch** (inserted after Animals, so it is chapter 9 and Walls onward each moved up by one: 18 chapters now); the Animals chapter caption now mentions cooking.


## Gain messages and "Backpack full" (explicitly requested)

- Everything the player gets from the world goes through `S.gain(w, item, n)` (entities.js): trees, rocks, lakes, bushes, animal drops and Farm / Well collection. It uses the new `Inventory.addAt` (returns the slot index, -1 if full; `add` is now a wrapper) and queues one log line per item per tick: `+N Item (hotbar)` for slots 0..`S.HOTBAR_SIZE`-1, `+N Item (backpack)` otherwise, or an orange `Backpack full: could not take N Item` when there is no room (nothing is added; a Farm / Well keeps its stock).
- `S.flushGains` writes the queued lines to the on-screen log (`S.deathLog`); `GameScreen.update` calls it right after `w.update()`. Several rolls in one press (axe, pickaxe, bucket) merge into one line.
- Not routed through it: crafting, chest transfers, the dev menu and the pick-up (F) key, which already had its own messages.

## Tutorial fixes

- **Caption card height** (`TutorialScreen.layout`, tutorial.js): the card is no longer fixed at 118 px. `maxLines(textW)` wraps every caption of the current chapter at the card's text width (cached per chapter / width) and the card is `max(118, 46 + (lines - 1) * 20 + 16)` px tall, so a 5-line caption (Bots: Types, step 1) is no longer cut off. It is sized per chapter, not per step, so the buttons do not jump between steps; the scene scale (`k`) subtracts the card height from the available space.
- **Craft & Build highlight**: the step-2 box is `[5, 2, 190, 201]`, framing all five recipe rows (x 10..190, y 6..198) instead of slicing through the first and last row.

## Reset save screen (redone)

- `ResetScreen` (screens.js) now uses the same dark UI as the pause / title screens: the title (map and logo) dimmed behind a centred panel with a red border. It shows a one-line summary of the stored save (`Save.peek()` in save.js: kills, placed buildings, total items), lists what a wipe ERASES (inventory and gear, upgrades and kills, placed buildings, bot upgrades) and what it KEEPS (key bindings, stored separately under `skizzle.controls`).
- Buttons: green **Keep my save** (also Esc / Enter) and red **Wipe save** (`Save.clear()` then reload, as before). With no stored save the panel says so and offers a single **Back** button.
