'use strict';

// Bot survival stats and the small inventory a bot carries (hunger, thirst, warmth, berries,
// water). The brain (brain.js) decides where to go when a stat runs low; this file only keeps the
// numbers. Everything is transient: not saved, reset on death. S.BOT_NEEDS = false disables it.
(function (S) {
  class BotNeeds {
    constructor(bot) {
      this.bot = bot;
      this.inited = false;
      this.hunger = 100; this.thirst = 100; this.warmth = 100;
      this.berries = 0; this.water = 0;
      this.starving = false;
    }

    // Deterministic from the bot's number (no Math.random), so every bot isn't hungry at once.
    reset() {
      const n = this.bot.num | 0;
      this.hunger = 70 + ((n * 29) % 31);
      this.thirst = 70 + ((n * 53) % 31);
      this.warmth = 100;
      this.berries = 0; this.water = 0;
      this.starving = false;
      this.inited = true;
    }

    // Harvest one unit. Eats/drinks on the spot when low, otherwise carries it. False if it can't.
    take(kind) {
      const B = S.BN;
      if (kind === 'water') {
        if (this.thirst <= B.takeBelow) { this.thirst = Math.min(100, this.thirst + B.drink); return true; }
        if (this.water < B.carryMax) { this.water++; return true; }
      } else {
        if (this.hunger <= B.takeBelow) { this.hunger = Math.min(100, this.hunger + B.berry); return true; }
        if (this.berries < B.carryMax) { this.berries++; return true; }
      }
      return false;
    }

    update(w) {
      if (!this.inited) this.reset();
      const b = this.bot, B = S.BN, br = b.brain;
      this.thirst -= B.thirst;
      this.hunger -= B.hunger;

      const ready = br.ready;
      const sheltered = ready && br.sheltered();      // caves and the home base keep the cold off
      if (w.isDay()) this.warmth += B.dayWarm;
      else if (!sheltered) this.warmth -= B.nightCold;
      if (ready && this.warmth < 100 && ((br.t + b.num) & 7) === 0) {
        const fires = br.nav.fires;
        for (let i = 0; i < fires.length; i++) {
          const f = fires[i];
          if (f.gone || !f.lit) continue;
          const dx = f.x - b.x, dy = f.y - b.y;
          if (dx * dx + dy * dy < B.fireR * B.fireR) { this.warmth += B.fireWarm * 8; break; }
        }
      }

      // use what it carries when it gets low
      if (this.thirst < B.seekAt && this.water > 0) { this.water--; this.thirst += B.drink; }
      if (this.hunger < B.seekAt && this.berries > 0) { this.berries--; this.hunger += B.berry; }

      if (this.thirst > 100) this.thirst = 100;
      if (this.hunger > 100) this.hunger = 100;
      if (this.warmth > 100) this.warmth = 100;
      this.starving = this.thirst <= 0 || this.hunger <= 0 || this.warmth <= 0;
      if (this.thirst < 0) this.thirst = 0;
      if (this.hunger < 0) this.hunger = 0;
      if (this.warmth < 0) this.warmth = 0;
      if (this.starving) b.hp -= B.starveDmg;
    }
  }

  S.BotNeeds = BotNeeds;
})(Skizzle);
