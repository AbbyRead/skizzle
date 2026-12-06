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
  // Easier targets: BOT_DODGE scales every bot's chance to sidestep an incoming bullet (1 = the
  // original odds); PLAYER_HIT_RADIUS is how close a player bullet must pass to a bot's position to
  // hit it (was 20; bot bullets keep their 10).
  S.BOT_DODGE = 0.35;
  S.PLAYER_HIT_RADIUS = 30;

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
