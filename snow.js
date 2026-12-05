/* Фоновый снегопад. Один canvas, без зависимостей.
   Уважает prefers-reduced-motion и не мешает кликам. */
(function () {
  'use strict';

  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var canvas = document.createElement('canvas');
  canvas.id = 'snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  var ctx = canvas.getContext('2d');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var W = 0, H = 0;
  var flakes = [];
  var raf = null;

  function isDark() {
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function makeFlake(initial) {
    var rnd = Math.random();
    var radius = (rnd < 0.66 ? 1.4 : rnd < 0.92 ? 2.8 : 4.2) * dpr * (0.8 + Math.random() * 0.55);
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : -radius * 4,
      r: radius,
      vy: (0.30 + Math.random() * 0.85) * dpr * (radius / dpr > 2.6 ? 1.3 : 1),
      vx: (Math.random() - 0.5) * 0.28 * dpr,
      phase: Math.random() * Math.PI * 2,
      speed: 0.008 + Math.random() * 0.018,
      alpha: 0.5 + Math.random() * 0.45
    };
  }

  function resize() {
    W = Math.floor(window.innerWidth * dpr);
    H = Math.floor(window.innerHeight * dpr);
    canvas.width = W;
    canvas.height = H;
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';

    // умеренное количество — гладко даже на слабом телефоне
    var count = Math.round(Math.min(90, Math.max(28, window.innerWidth / 15)));
    flakes = [];
    for (var i = 0; i < count; i++) flakes.push(makeFlake(true));
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var light = !isDark();

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.phase += f.speed;
      f.x += f.vx + Math.sin(f.phase) * 0.35 * dpr;
      f.y += f.vy;

      if (f.y - f.r > H) {           // улетел вниз — вверх
        f.y = -f.r * 2;
        f.x = Math.random() * W;
      }
      if (f.x < -f.r * 2) f.x = W + f.r;
      if (f.x > W + f.r * 2) f.x = -f.r;

      if (light) {
        ctx.fillStyle = 'rgba(86, 126, 191, ' + (f.alpha * 0.98).toFixed(3) + ')';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, ' + f.alpha.toFixed(3) + ')';
      }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();

      // у крупных — мягкое свечение
      if (f.r > 2.4 * dpr) {
        ctx.fillStyle = light
          ? 'rgba(126, 165, 222, ' + (f.alpha * 0.30).toFixed(3) + ')'
          : 'rgba(255, 255, 255, ' + (f.alpha * 0.30).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function tick() {
    draw();
    raf = window.requestAnimationFrame(tick);
  }

  function start() {
    if (raf === null) raf = window.requestAnimationFrame(tick);
  }

  function stop() {
    if (raf !== null) { window.cancelAnimationFrame(raf); raf = null; }
  }

  resize();
  start();

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 180);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });
})();