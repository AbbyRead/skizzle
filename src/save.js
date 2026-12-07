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

  // Player-built things as [type, x, y, a, b].
  function placed(w) {
    const out = [];
    for (const e of w.entities) {
      if (e.gone) continue;
      if (e instanceof S.Turret) out.push(['turret', e.x, e.y, e.hp, e.bulletCount, e.tier]);
      else if (e instanceof S.Chest) out.push(['chest', e.x, e.y, 0, 0, e.inv.slots.map(s => [s.item.id, s.count])]);
      else if (e instanceof S.Campfire) out.push(['campfire', e.x, e.y, e.lit ? 1 : 0, e.timer]);
      else if (e instanceof S.TeleportPad) out.push(['pad', e.x, e.y, e.target.x, e.target.y]);
      else if (e instanceof S.Farm) out.push(['farm', e.x, e.y, e.stock, e.timer]);
      else if (e instanceof S.Well) out.push(['well', e.x, e.y, e.stock, e.timer]);
      else if (e instanceof S.Mine) out.push(['stonemine', e.x, e.y, e.stock, e.timer]);
      else if (e instanceof S.Sapling) out.push(['tree', e.x, e.y, e.stock, e.timer]);
      else if (e instanceof S.Gate) out.push(['gate', e.x, e.y, e.vert ? 1 : 0, e.hp]);
      else if (e instanceof S.GoldWall) out.push(['goldwall', e.x, e.y, e.vert ? 1 : 0, e.hp]);
      else if (e instanceof S.WoodWall) out.push(['woodwall', e.x, e.y, e.vert ? 1 : 0, e.hp]);
      else if (e instanceof S.Bed) out.push(['bed', e.x, e.y, 0, 0]);
      else if (e instanceof S.Beacon) out.push(['beacon', e.x, e.y, 0, 0]);
      else if (e instanceof S.Wall) out.push(['wall', e.x, e.y, e.vert ? 1 : 0, e.hp]);
      else if (e instanceof S.SpikeTrap) out.push(['spike', e.x, e.y, e.hits, 0]);
      else if (e instanceof S.Landmine) { if (e.boom <= 0) out.push(['mine', e.x, e.y, 0, 0]); }
    }
    return out;
  }

  function restore(w, list) {
    for (const it of list) {
      if (!Array.isArray(it) || !it.slice(1, 5).every(Number.isFinite)) continue;
      const [type, x, y, a, b, c] = it;
      if (type === 'turret') {
        w.placeTurret(x, y, c === 2 || c === 3 ? c : 1);
        const t = w.blue.members[w.blue.members.length - 1];
        t.hp = a;
        while (t.bullets.length < b && t.bullets.length < 100) t.newBullet(w);
      } else if (type === 'campfire') {
        w.placeCampfire(x, y);
        const c = w.entities[w.entities.length - 1];
        c.lit = a === 1; c.timer = b;
      } else if (type === 'pad') w.add(new S.TeleportPad(x, y, { x: a, y: b }));
      else if (type === 'farm' || type === 'well') {
        const e = w.add(new (type === 'farm' ? S.Farm : S.Well)(x, y));
        e.stock = a; e.timer = b;
      } else if (type === 'chest') {
        const ch = w.placeChest(x, y);
        if (Array.isArray(c)) c.slice(0, ch.inv.slots.length).forEach((en, i) => {
          const item = Array.isArray(en) ? S.ITEM_BY_ID.get(en[0]) : null, n = Array.isArray(en) ? Math.floor(en[1]) : 0;
          if (item && item !== S.ITEMS.none && n > 0) { ch.inv.slots[i].item = item; ch.inv.slots[i].count = n; }
        });
      } else if (type === 'stonemine' || type === 'tree') {      // 'tree' = planted sapling (older saves have a = b = 0)
        const e = type === 'tree' ? w.plantTree(x, y) : w.add(new S.Mine(x, y));
        e.stock = Math.max(0, Math.min(Math.floor(a), S.PRODUCE_MAX)); e.timer = Math.max(0, Math.min(Math.floor(b), S.PRODUCE_TICKS));
      }
      else if (type === 'wall') w.addWall(new S.Wall(x, y, a === 1, Math.min(b, S.WALL.hp)));
      else if (type === 'gate') w.addWall(new S.Gate(x, y, a === 1, Math.min(b, S.GATE.hp)));
      else if (type === 'goldwall') w.addWall(new S.GoldWall(x, y, a === 1, Math.min(b, S.GOLD_WALL.hp)));
      else if (type === 'woodwall') w.addWall(new S.WoodWall(x, y, a === 1, Math.min(b, S.WOOD_WALL.hp)));
      else if (type === 'bed') w.add(new S.Bed(x, y));
      else if (type === 'beacon') {          // reloading starts the player at the beacon instead of base
        if (w.beacon && !w.beacon.gone) continue;
        w.beacon = w.add(new S.Beacon(x, y));
        w.player.setPos(x, y);
      }
      else if (type === 'spike') w.add(new S.SpikeTrap(x, y, Math.max(1, Math.min(a, S.SPIKE.hits))));
      else if (type === 'mine') w.add(new S.Landmine(x, y));
    }
  }

  const Save = {
    enabled: true,   // turned off while resetting so the page unload can't re-save

    write(world) {
      if (!this.enabled) return;
      const bots = team => team.members.filter(m => m instanceof S.Bot).map(b => b.upgrades);
      const p = world.player;
      const data = {
        version: VERSION,
        gear: [p.gear.boots ? 1 : 0, p.gear.pack ? 1 : 0],
        inventory: p.inv.slots.map(s => [s.item.id, s.count]),
        upgrades: p.upgrades,
        kills: p.kills,
        placed: placed(world),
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
      if (Array.isArray(data.gear)) {                 // worn boots / backpack (a backpack must come first: it adds slots)
        if (data.gear[0] === 1) p.gear.boots = true;
        if (data.gear[1] === 1 && !p.gear.pack) { p.gear.pack = true; p.inv.grow(S.GEAR.backpackSlots); }
      }
      if (Array.isArray(data.inventory)) {
        for (let i = 0; i < p.inv.slots.length; i++) {
          const entry = data.inventory[i];
          const slot = p.inv.slots[i];
          const item = Array.isArray(entry) ? S.ITEM_BY_ID.get(entry[0]) : null;
          const count = Array.isArray(entry) ? Math.floor(entry[1]) : 0;
          if (item && item !== S.ITEMS.none && count > 0) { slot.item = item; slot.count = count; }
        }
      }
      if (Array.isArray(data.placed)) restore(world, data.placed);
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

    // A short summary of the stored save for the reset screen, or null if there is none.
    peek() {
      try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (!d || d.version !== VERSION) return null;
        const items = Array.isArray(d.inventory) ? d.inventory.reduce((n, e) => n + (Array.isArray(e) && e[1] > 0 ? e[1] : 0), 0) : 0;
        return { kills: Number.isFinite(d.kills) ? d.kills : 0, placed: Array.isArray(d.placed) ? d.placed.length : 0, items };
      } catch (e) { return null; }
    },

    clear() {
      this.enabled = false;
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    },
  };

  S.Save = Save;
})(Skizzle);
