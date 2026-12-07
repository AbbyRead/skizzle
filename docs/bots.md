# Bots (brain, needs, styles, grudges, looks)

Read when touching `brain.js`, `needs.js`, `names.js`, bot looks, or bot-related tutorial chapters.

- `Bot` owns tick order only: `brain.update` (move), `brain.fight` (aim/shoot), `pickUpgrade`, `respawn`, `onHit` (non-lethal branch of `Bullet.update`).
- Personality = f(team, number): stable, never saved. Knobs: `ARCHETYPES` and top constants. Bots never pick Bullet Speed. Nav = cached BFS fields per goal cell (`Nav`, `FIELD_CAP`); line of sight required to engage; cave enemies hidden unless same cell. `brain.clear` also calls `map.wallSeg`: anything needing LOS must use `clear`.
- **Roaming:** shared per-team visit map; `pickActivity` heads for the cheapest cell (path distance minus `ROAM_PULL` bonus for unvisited), goals claimed by teammates; `separate` pushes non-fighters off teammates (player counts too).
- **Needs** (`needs.js`, `S.BOT_NEEDS` switch, numbers in `S.BN`): hunger/thirst/warmth 0..100 + carried berries/water; runs from `Bot.update` after movement; at 0 loses hp, no regen, can die. Brain state `NEED` (`needsCheck` every 16 ticks, never mid-fight). `Bush`/`Lake` have `stock` that only bots draw down. All transient. No `Math.random()`.
- **Styles** (`brain.style`: rammer/camper/runner/coward/''), by bot number, on top of archetype, never saved. Coward flees unless it has an *opening* (`brain.opening`). `adapt`/`setStyle`/`SWITCH`: after ~4 in 10 deaths style changes (hash-based, no random).
- **Grudges:** `S.noteDeath(victim, killer)` called *before* `victim.die()` from exactly two places (lethal `Bullet.update`, `deathSweep`). `hunt()` runs from `decide`; `MAX_AVENGERS` cap; `settled()` on revenge. Not saved.
- **Looks** (draw only): archetype changes hull/barrel via `sprites.tank/drawTankTop`; `S.drawStyle` marks style. Names: `names.js`, set in `World.addBot`, unique per team, stable. **VIPs** (`S.VIPS`): same behaviour as their number, only name/look differ; to add one, add a row and a branch in `paintVipHull/paintVipTop`.
- Tutorial bot chapters describe `brain.js`/`needs.js`; `ARCH` in `tutorial.js` mirrors `ARCHETYPES`. Update both together.
- Old red-vs-blue balance sim (500 vs 99) was not redone for 200 vs 200.

