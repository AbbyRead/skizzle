# Skizzle (remake)

Open `index.html` by double-click. No server or build step.

- `src/core.js` namespace and constants
- `src/data.js` blocks, upgrades, items, recipes, loot tables
- `src/mapgen.js` generates the maze arena from a fixed seed
- `src/gfx.js`, `src/input.js` canvas and input (rebindable keys, scroll wheel; bindings saved under `skizzle.controls`)
- `src/sprites.js` cached offscreen-canvas sprites for map objects, fighters, bullets and item icons
- `src/world.js` map, spatial grid, teams, inventory, world tick
- `src/entities.js` bullets, player, bots, turrets, resources, campfire, teleport pad
- `src/brain.js` bot AI (movement, aiming, personalities)
- `src/hud.js` in-game HUD (survival bars, upgrades, hotbar) and the death log
- `src/save.js` versioned JSON save (localStorage key `skizzle.save`)
- `src/screens.js` screen stack and all screens
- `src/main.js` fixed 50 Hz loop
