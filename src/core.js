'use strict';

// Shared namespace. Every other file adds to it; nothing else is global.
const Skizzle = {};

(function (S) {
  S.BS = 500;           // size of one map cell in px (walls, paths, caves, bases)
  S.FINE = 2;           // each cell is drawn as FINE x FINE tinted 250 px blocks
  S.BLOCK = S.BS / S.FINE;
  S.TICK_MS = 20;       // fixed update step (50 Hz)
  S.DAY_LENGTH = 10000; // WorldTime runs 0..10000, day while < 5000
  S.DAY_END = 5000;
  S.INV_SIZE = 36;
  S.HOTBAR_SIZE = 10;

  // Tuning for "tanks are too small / bots too fast". ZOOM magnifies the world (not the HUD);
  // BOT_SPEED scales how fast bots walk; PLAYER_SPEED does the same for the player's walk.
  // Upgrade values (and so saves) are untouched; the Speed upgrade still adds on top.
  S.ZOOM = 1.5;
  S.BOT_SPEED = 0.3;
  S.PLAYER_SPEED = 0.6;
  S.SNEAK_SPEED = 1;              // px per tick while the Sneak key (default Shift) is held; fixed, ignores Speed upgrade and boots
  // Easier targets: BOT_DODGE scales every bot's chance to sidestep an incoming bullet (1 = the
  // original odds); PLAYER_HIT_RADIUS is how close a player bullet must pass to a bot's position to
  // hit it (was 20; bot bullets keep their 10).
  S.BOT_DODGE = 0.35;
  S.PLAYER_HIT_RADIUS = 30;
  // How much one berry / water restores for the player, out of 100.
  // Health regenerated per SECOND for each Regeneration point (was 1 per tick, i.e. 50 per second).
  S.REGEN_PER_SEC = 1;
  S.BERRY_FOOD = 1;
  // Player hunger and thirst run 0..STAT_MAX. Hunger drains per walking step (per axis), thirst per tick.
  S.STAT_MAX = 100;
  S.HUNGER_PER_STEP = 0.01;
  S.THIRST_PER_TICK = S.TICK_MS / 5000;   // 1 every 5 seconds
  // Bases are safe zones (explicitly requested): enemy bullets are destroyed the moment they enter a
  // team's base, and an enemy tank standing in it loses this share of its MAX health per second
  // (so it always dies in 10 s). It ignores armor and regeneration and blocks regeneration while inside.
  S.BASE_BURN = 0.1;
  S.PRODUCE_TICKS = 150;   // farm / well: ticks per berry / water (3 s)
  S.PRODUCE_MAX = 30;      // most one can hold until collected
  S.WATER_DRINK = 1;
  // Gathering tools (explicitly requested). Only the SELECTED hotbar item counts; no durability. Each
  // list is indexed by tier: 0 = no tool, 1 = basic, 2 = gold.
  S.TOOL = {
    rockRolls: [1, 2, 3],           // loot rolls per E on a rock (pickaxe)
    treeRolls: [1, 2, 3],           // loot rolls per E on a tree (axe)
    extraBerries: [0, 1, 2],        // extra berries per E on a bush (hoe)
    extraWater: [0, 1, 2],          // extra water per E on a lake (bucket)
    produceBonus: [0, 0.5, 1],      // extra share of a Farm (hoe) / Well (bucket) collection
    fishChance: [0, 0.25, 0.4],     // chance per E on a lake (fishing rod) of a Fish instead of water
    fishFood: 3,                    // hunger restored by a Fish (out of 100), a berry gives BERRY_FOOD
    fishHeal: 3,                    // hp restored by a Fish (a berry gives 1)
  };
  // How much longer a fighting bot keeps strafing one way before it may switch (1 = original jitter).
  S.BOT_STRAFE_HOLD = 2.5;
  S.SHOW_NAMES = true;   // name tags above bots (draw only)

  // Bot survival (explicitly requested). BOT_NEEDS = false switches the whole thing off (bots then
  // behave exactly as before). Stats run 0..100 and are gentler than the player's; nothing here is
  // saved (bots start every session with fresh stats and empty hands).
  S.BOT_NEEDS = true;
  S.BN = {
    hunger: 0.0025,       // per tick (100 -> 0 in ~13 min)
    thirst: 0.004,        // per tick (100 -> 0 in ~8 min)
    nightCold: 0.016,     // warmth lost per tick at night outside a cave / own base (a full night costs ~80)
    dayWarm: 0.05,        // warmth regained per tick by day
    fireWarm: 0.25,       // per tick within FIRE_R of a lit campfire
    fireR: 100,
    starveDmg: 0.05,      // hp per tick while any stat is 0 (regen is paused meanwhile)
    seekAt: 45,           // go looking for food / water below this
    coldAt: 55,           // at night, go looking for warmth (fire, cave or home base) below this
    takeBelow: 75,        // eat/drink on the spot below this, otherwise carry it
    berry: 25, drink: 30, // stat restored per berry / drink
    carryMax: 3,          // berries and water carried, each
    stockUp: 2,           // a bot keeps harvesting until it is topped up and carries this many
    takeTicks: 40,        // ticks to harvest one unit
    bushStock: 4, bushRegrow: 1500,   // berries a bush holds / ticks to regrow one
    lakeStock: 12, lakeRegrow: 200,   // drinks a lake holds / ticks to refill one
  };

  // The map (153 x 113 cells of 500 px) has 4x the area of the old one, so everything is 4x as many.
  S.COUNTS = { blueBots: 200, redBots: 200, trees: 400, rocks: 2000, lakes: 400, bushes: 400 };

  // Wandering animals (explicitly requested): an easy, passive "enemy" that just roams. Species live in
  // S.SPECIES (data.js); this is how many of each exist and how long a dead one takes to come back.
  // They use their own random generator (S.critterRand), so the Math.random sequence of everything
  // else is unchanged. Nothing about them is saved.
  S.CRITTERS = { cow: 30, pig: 20, chicken: 20 };
  S.CRITTER_RESPAWN = 3000;      // ticks until a killed animal reappears somewhere else (60 s)
  S.MEAT = { food: 5, heal: 5 };     // hunger (out of 100) and hp restored by one Meat

  // Small seeded generator (mulberry32) for animal behaviour and placement.
  let critterSeed = 0x5eed1234;
  S.critterRand = function () {
    critterSeed = (critterSeed + 0x6D2B79F5) >>> 0;
    let t = critterSeed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Buildable wall (explicitly requested). A straight slab len x thick px (len along its long side) that
  // bots, the player, animals and bullets cannot pass and bots cannot see through. Bullets bounce off it
  // (counting as a bounce) and wear it down by their damage; hp is in the same units as bullet damage.
  // `reach` is how far in front of the player it appears. Placed walls are saved.
  S.WALL = { len: 200, thick: 30, hp: 300, reach: 50 };

  // Hammer, chest, gold turret, boots and backpack (explicitly requested).
  // Hammer: with a Hammer selected, F next to a damaged Wall or Turret repairs this share of its max hp
  // (otherwise F picks the building up as before). Chest: a placed storage box with CHEST_SLOTS slots.
  // Gold turret: more hp, a faster reload (added to the Reload Speed upgrade, base turret 0) and a longer
  // sight (`view` x the screen-sized area a turret watches). Boots / backpack are used with E and kept for
  // good (saved, not lost on death): boots add `bootsSpeed` to the player's Speed upgrade when walking,
  // a backpack adds `backpackSlots` inventory slots.
  S.HAMMER = { reach: 40, repair: 0.25 };
  S.CHEST_SLOTS = 30;
  S.GOLD_TURRET = { hp: 1500, reload: 8, view: 1.5 };
  S.GEAR = { bootsSpeed: 1.5, backpackSlots: 14 };

  // Spike trap, landmine and gate (explicitly requested). Traps hurt only the ENEMY (red) team, ignore armor,
  // and are never avoided by bots (they cannot see them). Damage is in hp (a base tank has 100).
  //  SPIKE: an enemy tank within `radius` px of its centre takes `damage`; it then rests `every` ticks, and it
  //         wears out after `hits` triggers. A kill gives the player an upgrade point, like a turret kill.
  //  MINE:  the first enemy within `trigger` px sets it off: every enemy within `blast` px takes `damage`, then
  //         the mine is gone (`boom` ticks of explosion drawing).
  //  GATE:  a Wall (same slab, S.WALL.len x thick) that only the player's team can pass; `hp` is its health.
  S.SPIKE = { radius: 24, damage: 15, every: 20, hits: 40 };
  S.MINE = { trigger: 36, blast: 70, damage: 80, boom: 18 };
  S.GATE = { hp: 300 };

  // Wall variants, decoy and bed (explicitly requested). Wood / gold walls are Walls with the same slab, placement,
  // bullets, hammer and pick-up; only their hp differs (the stone wall is S.WALL.hp).
  //  DECOY: a placed dummy on the player's team that never shoots. Bots see it like any other blue target and
  //         shoot it; `pull` is subtracted from a bot's target score for it (see brain.sense), so bots prefer it
  //         over a player who is not much closer. `hp` is its health.
  //  BED:   E next to a placed bed at night skips to the start of the next day.
  S.WOOD_WALL = { hp: 100 };
  S.GOLD_WALL = { hp: 900 };
  S.DECOY = { hp: 500, pull: 120 };

  // Food and survival items (explicitly requested). Hunger is out of 100, hp is plain hp.
  //  COOK:    E on a raw Meat / Fish beside a LIT campfire turns one into the cooked version; the cooked
  //           food restores more hunger and hp than the raw one (S.MEAT, S.TOOL.fishFood / fishHeal).
  //  JERKY:   Meat + Salt (recipe in data.js). Needs no fire; eaten with E.
  //  BANDAGE: E heals `heal` hp at once (refused at full health, nothing is used up).
  //  TORCH:   a tool: only counts while selected in the hotbar. At night it cancels `warmth` of the 1 warmth
  //           the player loses per tick, and lights a glow of `light` px radius around the player (draw only).
  S.COOK = { meat: { food: 10, heal: 10 }, fish: { food: 6, heal: 6 } };
  S.JERKY = { food: 6, heal: 5 };
  S.BANDAGE = { heal: 20 };
  S.TORCH = { warmth: 0.5, light: 110 };

  S.dist = function (a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // Pick a key from a [[key, weight], ...] table (weights sum to 100).
  S.rollLoot = function (table) {
    let r = Math.random() * 100;
    for (const [key, weight] of table) {
      if (r < weight) return key;
      r -= weight;
    }
    return table[table.length - 1][0];
  };

  S.byIdx = function (a, b) { return a.idx - b.idx; };
})(Skizzle);
