import { describe, it, expect } from 'vitest';
import { compute, rotatePts, type Scenario, type Pair, type Shape, type MultiPolygon } from '../src/geometry';

/** Exact signed distance to a shape (negative inside). */
function sdf(sh: Shape, p: Pair): number {
  const local = (cx: number, cy: number, ang = 0): Pair => {
    const a = -ang * Math.PI / 180, dx = p[0] - cx, dy = p[1] - cy;
    return [Math.abs(dx * Math.cos(a) - dy * Math.sin(a)), Math.abs(dx * Math.sin(a) + dy * Math.cos(a))];
  };
  const box = (q: Pair, hx: number, hy: number) => {
    const qx = q[0] - hx, qy = q[1] - hy;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
  };
  switch (sh.type) {
    case 'circle': return Math.hypot(p[0] - sh.cx, p[1] - sh.cy) - sh.r;
    case 'rect': return box(local(sh.cx, sh.cy, sh.angle), sh.w / 2, sh.h / 2);
    case 'roundrect': return box(local(sh.cx, sh.cy, sh.angle), sh.w / 2 - sh.r, sh.h / 2 - sh.r) - sh.r;
    case 'polygon': {
      const P = sh.points; let ins = false, d = Infinity;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [xi, yi] = P[i], [xj, yj] = P[j];
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) ins = !ins;
        const dx = xi - xj, dy = yi - yj, L2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((p[0] - xj) * dx + (p[1] - yj) * dy) / L2));
        d = Math.min(d, Math.hypot(p[0] - xj - t * dx, p[1] - yj - t * dy));
      }
      return ins ? -d : d;
    }
  }
}
function inside(g: MultiPolygon, [x, y]: Pair): boolean {
  let ins = false;
  for (const poly of g) poly.forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
  });
  return ins;
}

const base = (shape: Shape, forbid: 'inside' | 'outside', over: Partial<Scenario> = {}): Scenario => ({
  pivot: { x: 0, y: -20 }, angles: { start: 0, end: 60 },
  outline: { type: 'circle', cx: 0, cy: 0, r: 50 }, features: [],
  constraints: [{ kind: 'shape', name: 'S', shape, forbid }], ...over,
});

const cases: [string, Scenario][] = [
  ['círculo obstáculo', base({ type: 'circle', cx: 40, cy: 40, r: 15 }, 'inside')],
  ['círculo obstáculo que contiene el pivote', base({ type: 'circle', cx: 5, cy: -25, r: 12 }, 'inside', { angles: { start: -30, end: 200 } })],
  ['círculo contenedor', base({ type: 'circle', cx: 5, cy: 0, r: 55 }, 'outside')],
  ['círculo contenedor giro completo', base({ type: 'circle', cx: 3, cy: -18, r: 58 }, 'outside', { angles: { start: 0, end: 360 } })],
  ['rectángulo obstáculo girado', base({ type: 'rect', cx: 45, cy: 30, w: 20, h: 12, angle: 25 }, 'inside')],
  ['rect. redondeado contenedor', base({ type: 'roundrect', cx: 0, cy: -5, w: 130, h: 115, r: 20, angle: 10 }, 'outside', { angles: { start: -20, end: 35 } })],
  ['polígono cóncavo obstáculo', base({ type: 'polygon', points: [[30, 30], [70, 30], [70, 70], [50, 45], [30, 70]] }, 'inside', { angles: { start: -45, end: 45 } })],
];

for (const clr of [0, 3]) describe(`restricciones con forma (fuerza bruta), holgura ${clr}`, () => {
  cases.forEach(([name, s0]) => it(name, () => {
    const s: Scenario = { ...s0, clearance: clr };
    const t0 = performance.now();
    const r = compute(s);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(5000);
    const c = s.constraints[0] as any;
    const sign = c.forbid === 'inside' ? -1 : 1; // violation = sign * sdf (> 0 = invades)
    const P: Pair = [s.pivot.x, s.pivot.y];
    const N = 721;
    const f = (q: Pair, th: number) => sign * sdf(c.shape, rotatePts([q], P, th)[0]) + clr;
    const maxViol = (q: Pair) => {
      let w = -Infinity, bi = 0;
      const step = (s.angles.end - s.angles.start) / (N - 1);
      for (let i = 0; i < N; i++) { const v = f(q, s.angles.start + step * i); if (v > w) { w = v; bi = i; } }
      // refine around the best sample (the violation can have sharp peaks at concave corners)
      for (let j = -100; j <= 100; j++) w = Math.max(w, f(q, Math.min(s.angles.end, Math.max(s.angles.start, s.angles.start + step * (bi + j / 100)))));
      return w;
    };
    let rng = 777;
    const rand = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
    let nIn = 0, nOut = 0; const bad: string[] = [];
    for (let i = 0; i < 2500; i++) {
      const q: Pair = [-50 + 100 * rand(), -50 + 100 * rand()];
      if (Math.hypot(q[0], q[1]) > 49.99) continue;
      const v = maxViol(q);
      if (inside(r.shape, q)) { nIn++; if (v > 1e-6) bad.push(`seguro ${q} v=${v}`); }
      else { nOut++; if (v <= -0.01) bad.push(`eliminado ${q} v=${v}`); }
    }
    expect(bad.slice(0, 5).join(' | ') + ` (${bad.length})`).toBe(' (0)');
    expect(nIn + nOut).toBeGreaterThan(500);
  }));
});
