'use strict';

// Bot names. Every bot gets a gamertag worked out from its team and number, so "xXShadowWolfXx" is the
// same bot every session. Nothing here is saved and nothing in the simulation reads it: names are for
// the death log and the tags above bots only.
(function (S) {
  const ADJ = ('Dark Shadow Toxic Savage Frost Blaze Neon Lethal Rogue Silent Crimson Cyber Turbo Mega Ultra Hyper Epic Salty ' +
    'Sweaty Dank Cursed Feral Wicked Rapid Iron Steel Ghost Night Storm Thunder Vortex Pixel Glitch Chaos Omega Alpha Sigma ' +
    'Nova Void Lunar Solar Atomic Nitro Rusty Spicy Cheesy Soggy Crispy Sneaky Lucky Wild Mad Evil Holy Fatal Brutal Cosmic ' +
    'Phantom Raging Zen Funky Jolly Grim Icy Fiery Shady Dirty Greedy Lazy Crazy Tiny Giant Clumsy Fuzzy Mystic Arctic Ember ' +
    'Onyx Jade Ruby Golden Silver Cobalt Apex Prime Elite Noob Pro Mini Dr Lil Big Odd Sus Based').split(' ');

  const NOUN = ('Wolf Fox Hawk Viper Cobra Tiger Panda Pickle Waffle Potato Muffin Noodle Taco Bacon Nugget Biscuit Pretzel ' +
    'Cookie Sniper Ninja Pirate Wizard Knight Samurai Reaper Hunter Slayer Killer Rider Racer Gamer Camper Rusher Tank Bolt ' +
    'Blade Fang Claw Talon Skull Ghost Demon Dragon Goblin Troll Zombie Robot Cyborg Alien Comet Meteor Rocket Laser Byte ' +
    'Turtle Llama Moose Badger Otter Raccoon Gator Shark Falcon Raven Mantis Spider Scorpion Hornet Rhino Bison Yeti Golem ' +
    'Titan Specter Banshee Jester Bandit Outlaw Mage Archer Brawler Boss Legend Hero Beast Flame Frost Shadow Vortex Storm ' +
    'Thunder Gremlin Wraith Pigeon Gnome Toast Meatball Banana').split(' ');

  const NA = ADJ.length, NN = NOUN.length, N = NA * NN;
  // Walking the (adjective, noun) grid with a step that shares no factor with N visits every
  // combination once before repeating, and looks shuffled. Teams start half a lap apart, so every
  // tag in a team is unique (the style and digits are only decoration on top of a unique pair).
  let STEP = 7919;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  while (gcd(STEP, N) !== 1) STEP += 2;

  const mix = x => { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
  const LEET = { a: '4', e: '3', i: '1', o: '0', s: '5', t: '7' };
  const leet = (str, h) => str.replace(/[aeiost]/gi, ch => ((h = mix(h + ch.charCodeAt(0))) & 3) ? (LEET[ch.toLowerCase()] || ch) : ch);

  S.botName = function (team, num) {
    const i = (Math.imul(num | 0, STEP) + (team === 'red' ? Math.floor(N / 2) : 0)) % N;
    const a = ADJ[i % NA], n = NOUN[Math.floor(i / NA) % NN], h = mix(i + 1), d2 = String(h % 100).padStart(2, '0');
    switch (h % 13) {
      case 0: return a + n;
      case 1: return a + '_' + n;
      case 2: return a + n + d2;
      case 3: return 'xX' + a + n + 'Xx';
      case 4: return leet(a + n, h);
      case 5: return (a + n).toLowerCase();
      case 6: return 'xx' + a + n + 'xx';
      case 7: return 'Its' + a + n;
      case 8: return a + n + 'TTV';
      case 9: return a + '_' + n + '_' + d2;
      case 10: return (a + n).toUpperCase();
      case 11: return a + n + '2k' + (h % 10);
      default: return n + a + d2;
    }
  };
  S.NAME_COUNT = N;

  // Named bots that are in every match, always the same bot number on the same team, so they are
  // easy to find again. Only the name and the look (draw only) are special: they keep the normal
  // archetype / style behaviour of that number, with no stat or gameplay change. `look` picks the
  // hull + barrel in sprites.js (`tank` / `drawTankTop`).
  S.VIPS = [
    { name: 'F3mboyPhoenix', team: 'blue', num: 77, look: 'phoenix' },
    { name: 'ApolloX939', team: 'red', num: 123, look: 'spaceship' },
    { name: 'Spooky', team: 'red', num: 31, look: 'bat' },
  ];
  S.vipFor = function (team, num) {
    for (let i = 0; i < S.VIPS.length; i++) if (S.VIPS[i].team === team && S.VIPS[i].num === num) return S.VIPS[i];
    return null;
  };
})(Skizzle);
