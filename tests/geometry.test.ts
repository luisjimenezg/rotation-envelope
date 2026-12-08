import { describe, it, expect } from 'vitest';
import pc from 'polygon-clipping';
import { compute, constraintHalfPlane, rotatePts, type Scenario, type Pair, type MultiPolygon } from '../src/geometry';
import { EXAMPLE } from '../src/example';

const base = (over: Partial<Scenario>): Scenario => ({
  pivot: { x: 0, y: 0 },
  angles: { start: 0, end: 90 },
  outline: { type: 'circle', cx: 0, cy: 0, r: 50 },
  features: [],
  constraints: [{ name: 'techo', p1: [-100, 40], p2: [100, 40], side: 'left' }],
  ...over,
});

function inside(g: MultiPolygon, [x, y]: Pair): boolean {
  let ins = false;
  for (const poly of g)
    poly.forEach((ring) => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
      }
    });
  return ins;
}

describe('recorte por giro', () => {
  it('giro completo alrededor del centro → disco de radio igual a la distancia del pivote a la recta', () => {
    const r = compute(base({ angles: { start: 0, end: 360 } }));
    expect(Math.abs(r.shapeArea - Math.PI * 1600) / r.shapeArea).toBeLessThan(1e-4);
  });

  it('giro nulo → segmento circular cortado por la recta', () => {
    const r = compute(base({ angles: { start: 10, end: 10 } }));
    // con 10° de giro la recta y=40 vista desde la pieza sigue a distancia 40 → mismo segmento
    const R = 50, h = 40;
    const seg = R * R * Math.acos(h / R) - h * Math.sqrt(R * R - h * h);
    expect(Math.abs(r.shapeArea - (Math.PI * R * R - seg)) / r.shapeArea).toBeLessThan(1e-4);
  });

  it('pivote dentro de la zona prohibida y giro ≥ 180° → forma vacía', () => {
    const r = compute(base({ pivot: { x: 0, y: 45 }, angles: { start: 0, end: 200 } }));
    expect(r.shapeArea).toBe(0);
  });

  it('el lado prohibido se interpreta mirando de p1 a p2', () => {
    const { n } = constraintHalfPlane({ p1: [0, 0], p2: [1, 0], side: 'left' });
    expect(n[1]).toBeCloseTo(1);
    const { n: n2 } = constraintHalfPlane({ p1: [0, 0], p2: [1, 0], side: 'right' });
    expect(n2[1]).toBeCloseTo(-1);
  });

  it('el ejemplo detecta las figuras cortadas', () => {
    const r = compute(EXAMPLE);
    expect(r.features.some((f) => f.cut)).toBe(true);
    expect(r.features.some((f) => !f.cut)).toBe(true);
  });

  // Comprobación por fuerza bruta: todo punto de la forma resultante es seguro en todos los ángulos,
  // y todo punto del contorno que se eliminó entra en alguna zona prohibida (salvo tolerancia).
  const cases: Scenario[] = [
    { ...EXAMPLE, clearance: undefined, freeRadius: undefined, cornerRadius: undefined, constraints: EXAMPLE.constraints.filter((c) => c.kind !== 'shape') },
    base({ pivot: { x: 10, y: -30 }, angles: { start: -30, end: 75 } }),
    base({
      pivot: { x: 60, y: 0 }, angles: { start: 0, end: 240 },
      outline: { type: 'roundrect', cx: 0, cy: 0, w: 80, h: 50, r: 8, angle: 15 },
      constraints: [
        { p1: [-100, 70], p2: [100, 70], side: 'left' },
        { p1: [-60, -100], p2: [-60, 100], side: 'left' },
      ],
    }),
    base({ pivot: { x: 0, y: 45 }, angles: { start: -40, end: 40 } }), // pivote en zona prohibida, giro < 180°
  ];
  cases.forEach((s, k) =>
    it(`fuerza bruta, caso ${k + 1}`, () => {
      const r = compute(s);
      const pivot: Pair = [s.pivot.x, s.pivot.y];
      const hps = s.constraints.map((c) => constraintHalfPlane(c as any));
      const N = 721;
      const maxViolation = (p: Pair) => {
        let worst = -Infinity;
        for (let i = 0; i < N; i++) {
          const th = s.angles.start + ((s.angles.end - s.angles.start) * i) / (N - 1);
          const [q] = rotatePts([p], pivot, th);
          for (const h of hps) worst = Math.max(worst, h.n[0] * q[0] + h.n[1] * q[1] - h.c);
        }
        return worst;
      };
      const ol: MultiPolygon = [[r.outline]];
      let rng = 12345;
      const rand = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
      const bb = r.outline.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
      let nIn = 0, nOut = 0;
      for (let i = 0; i < 3000; i++) {
        const p: Pair = [bb[0] + rand() * (bb[2] - bb[0]), bb[1] + rand() * (bb[3] - bb[1])];
        if (!inside(ol, p)) continue;
        const v = maxViolation(p);
        if (inside(r.shape, p)) { nIn++; expect(v).toBeLessThanOrEqual(1e-6); }
        else { nOut++; expect(v).toBeGreaterThan(-0.01); } // eliminado ⇒ invade (salvo muestreo/tolerancia)
      }
      expect(nIn + nOut).toBeGreaterThan(100);
      void pc;
    }),
  );
});

import { clearance, measureAll } from '../src/measure';
import { shapeToRing } from '../src/geometry';
describe('mediciones', () => {
  const ring = shapeToRing({ type: 'circle', cx: 0, cy: 30, r: 5 });
  const techo = { p1: [-100, 40] as Pair, p2: [100, 40] as Pair, side: 'left' as const };
  it('holgura con el punto más alejado barriendo la normal', () => {
    const c = clearance(ring, techo, 'T', [0, 0], -10, 50);
    expect(c.value).toBeCloseTo(5, 2);
    expect(c.theta).toBeCloseTo(0, 0);
  });
  it('holgura en un extremo del rango', () => {
    const c = clearance(ring, techo, 'T', [0, 0], 30, 60);
    expect(c.value).toBeCloseTo(40 - (30 * Math.cos(30 * Math.PI / 180) + 5), 2);
    expect(c.theta).toBeCloseTo(30, 0);
    const c2 = clearance(ring, techo, 'T', [0, 0], -60, -30);
    expect(c2.theta).toBeCloseTo(-30, 0);
  });
  it('holgura coincide con fuerza bruta', () => {
    const piv: Pair = [7, -12];
    const c = clearance(ring, techo, 'T', piv, -20, 130);
    let best = Infinity;
    for (let i = 0; i <= 3000; i++) {
      const th = -20 + (150 * i) / 3000;
      for (const q of rotatePts(ring, piv, th)) best = Math.min(best, 40 - q[1]);
    }
    expect(c.value).toBeCloseTo(best, 3);
    const atTheta = Math.min(...rotatePts(ring, piv, c.theta).map((q) => 40 - q[1]));
    expect(atTheta).toBeCloseTo(c.value, 3);
  });
  it('distancia de figura al borde', () => {
    const s = base({ constraints: [], features: [{ type: 'circle', cx: 20, cy: 0, r: 5 }] });
    const m = measureAll(s, compute(s));
    expect(m[0].toEdge!.d).toBeCloseTo(25, 2);
  });
});
