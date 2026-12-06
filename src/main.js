'use strict';

// Boot: build the world, load the save, run a fixed 50 Hz update with requestAnimationFrame drawing.
(function (S) {
  S.world = new S.World();
  S.Save.load(S.world);
  S.makeScreens();
  S.Screens.set(S.screens.title);

  const save = () => S.Save.write(S.world);
  window.addEventListener('pagehide', save);
  window.addEventListener('beforeunload', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    acc += Math.min(now - last, 250);
    last = now;
    let steps = 0;
    while (acc >= S.TICK_MS && steps < 5) {
      S.Screens.tick();
      acc -= S.TICK_MS;
      steps++;
    }
    if (steps === 5) acc = 0;   // fell too far behind; don't spiral
    S.Screens.draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(Skizzle);
