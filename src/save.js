'use strict';

// Versioned JSON save in localStorage: inventory (items by id), upgrades, upgrade
// points and every bot's upgrades.
(function (S) {
  const KEY = 'skizzle.save';
  const VERSION = 1;

  function validUpgrades(a) {
    if (!Array.isArray(a) || a.length !== S.UPGRADES.length) return null;
    for (const v of a) if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
    return a.slice();
  }

  const Save = {
    enabled: true,   // turned off while resetting so the page unload can't re-save

    write(world) {
      if (!this.enabled) return;
      const bots = team => team.members.filter(m => m instanceof S.Bot).map(b => b.upgrades);
      const p = world.player;
      const data = {
        version: VERSION,
        inventory: p.inv.slots.map(s => [s.item.id, s.count]),
        upgrades: p.upgrades,
        kills: p.kills,
        bots: { blue: bots(world.blue), red: bots(world.red) },
      };
      try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* storage unavailable or full */ }
    },

    // Returns true if a save was found and applied. Anything malformed is skipped.
    load(world) {
      let data;
      try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return false;
        data = JSON.parse(raw);
      } catch (e) { return false; }
      if (!data || data.version !== VERSION) return false;

      const p = world.player;
      if (Array.isArray(data.inventory)) {
        for (let i = 0; i < S.INV_SIZE; i++) {
          const entry = data.inventory[i];
          const slot = p.inv.slots[i];
          const item = Array.isArray(entry) ? S.ITEM_BY_ID.get(entry[0]) : null;
          const count = Array.isArray(entry) ? Math.floor(entry[1]) : 0;
          if (item && item !== S.ITEMS.none && count > 0) { slot.item = item; slot.count = count; }
        }
      }
      const up = validUpgrades(data.upgrades);
      if (up) p.upgrades = up;
      if (typeof data.kills === 'number' && Number.isFinite(data.kills) && data.kills >= 0)
        p.kills = Math.floor(data.kills);

      const apply = (team, list) => {
        if (!Array.isArray(list)) return;
        const bots = team.members.filter(m => m instanceof S.Bot);
        for (let i = 0; i < bots.length && i < list.length; i++) {
          const u = validUpgrades(list[i]);
          if (u) bots[i].upgrades = u;
        }
      };
      if (data.bots) { apply(world.blue, data.bots.blue); apply(world.red, data.bots.red); }
      return true;
    },

    clear() {
      this.enabled = false;
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    },
  };

  S.Save = Save;
})(Skizzle);
