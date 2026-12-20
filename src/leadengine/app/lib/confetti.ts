/** Confetti in the brand colours on the confirmation page. No library, ~3 seconds, skipped when motion is reduced. */
export function confetti(colours: string[]) {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch {
    /* ignore */
  }
  const cv = document.createElement('canvas');
  cv.className = 'fk-confetti';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr;
  cv.height = innerHeight * dpr;
  const P = Array.from({ length: 170 }, (_, i) => ({
    x: Math.random() * cv.width,
    y: -Math.random() * cv.height * 0.4,
    w: (6 + Math.random() * 6) * dpr,
    h: (8 + Math.random() * 10) * dpr,
    c: colours[i % colours.length],
    vx: (Math.random() - 0.5) * 2.4 * dpr,
    vy: (2.2 + Math.random() * 3) * dpr,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.22,
    o: 1,
  }));
  const t0 = performance.now();
  const frame = (now: number) => {
    const t = now - t0;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of P) {
      p.x += p.vx + Math.sin(now / 280 + p.r) * 0.7 * dpr;
      p.y += p.vy;
      p.r += p.vr;
      if (t > 2300) p.o -= 0.025;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(p.o, 0);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < 3400) requestAnimationFrame(frame);
    else cv.remove();
  };
  requestAnimationFrame(frame);
}
