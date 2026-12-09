import { describe, it, expect } from 'vitest';
import { compute, rotatePts, constraintHalfPlane, type Scenario, type Pair, type LineConstraint } from '../src/geometry';
import { difference as diff } from '../src/bool';

const lines = (): Scenario => ({
  pivot: { x: 0, y: -20 }, angles: { start: 0, end: 60 },
  outline: { type: 'circle', cx: 0, cy: 0, r: 50 }, features: [],
  constraints: [
    { name: 'Ceiling', p1: [-80, 40], p2: [80, 40], side: 'left' },
    { name: 'Wall', p1: [45, -80], p2: [45, 80], side: 'right' },
  ],
});

/** Worst signed distance (negative = gap) of the result vertices to the line constraints over the rotation. */
function minGap(s: Scenario): number {
  const r = compute(s);
  const P: Pair = [s.pivot.x, s.pivot.y];
  let m = Infinity;
  for (const c of s.constraints as LineConstraint[]) {
    const { n, c: k } = constraintHalfPlane(c);
    for (let i = 0; i <= 600; i++) {
      const th = s.angles.start + ((s.angles.end - s.angles.start) * i) / 600;
      for (const poly of r.shape) for (const q of rotatePts(poly[0], P, th)) m = Math.min(m, k - (n[0] * q[0] + n[1] * q[1]));
    }
  }
  return m;
}

describe('clearance and corner rounding', () => {
  it('lines: the piece keeps the clearance during the whole rotation, and touches it', () => {
    const s = lines(); s.clearance = 2.5;
    const g = minGap(s);
    expect(g).toBeGreaterThan(2.5 - 1e-6);
    expect(g).toBeLessThan(2.5 + 0.01);
    expect(minGap(lines())).toBeLessThan(0.01);
  });
  it('a container that the clearance shrinks to nothing leaves no piece', () => {
    const s = lines(); s.constraints = [{ kind: 'shape', name: 'C', shape: { type: 'circle', cx: 0, cy: 0, r: 3 }, forbid: 'outside' }];
    s.clearance = 3;
    expect(compute(s).shape.length).toBe(0);
  });
  it('corner radius on a square: exact area, only removes material', () => {
    const s: Scenario = { pivot: { x: 0, y: 0 }, angles: { start: 0, end: 0 }, outline: { type: 'rect', cx: 0, cy: 0, w: 100, h: 60 }, features: [], constraints: [] };
    const sharp = compute(s);
    s.cornerRadius = 5;
    const round = compute(s);
    expect(round.shapeArea).toBeCloseTo(6000 - (4 - Math.PI) * 25, 1);
    expect(diff(round.shape, sharp.shape).length).toBe(0);
  });
  it('corner radius on the rotation case: convex corners rounded, the piece still respects the constraints', () => {
    const s = lines(); s.cornerRadius = 4;
    const sharp = compute(lines()), round = compute(s);
    expect(round.shapeArea).toBeLessThan(sharp.shapeArea);
    expect(round.shapeArea).toBeGreaterThan(sharp.shapeArea - 50);
    expect(minGap(s)).toBeGreaterThan(-1e-6);
  });
  it('a feature that the rounding cuts is reported', () => {
    const s: Scenario = { pivot: { x: 0, y: 0 }, angles: { start: 0, end: 0 }, outline: { type: 'rect', cx: 0, cy: 0, w: 100, h: 60 },
      features: [{ type: 'circle', cx: 48, cy: 28, r: 1.5, name: 'Corner hole' }], constraints: [], cornerRadius: 10 };
    const f = compute(s).features[0];
    expect(f.cut).toBe(true);
    expect(f.cutBy).toContain('\u0000rounding');
  });
});

import { resultLoops } from '../src/dxfExport';
describe('DXF of a rounded result', () => {
  it('rounded corners come out as true arcs', () => {
    const s: Scenario = { pivot: { x: 0, y: 0 }, angles: { start: 0, end: 0 }, outline: { type: 'rect', cx: 0, cy: 0, w: 100, h: 60, angle: 15 }, features: [], constraints: [], cornerRadius: 5 };
    const l = resultLoops(compute(s).shape);
    expect(l.length).toBe(1);
    expect(l[0].points.length).toBe(8);
    expect(l[0].bulges.filter((b) => b).length).toBe(4);
  });
});

describe('rounded available area', () => {
  it('a rectangular housing with rounded free space equals a rounded-rectangle housing', () => {
    const mk = (shape: any, fr?: number): Scenario => ({ pivot: { x: 0, y: -10 }, angles: { start: -20, end: 30 },
      outline: null, features: [],
      constraints: [{ kind: 'shape', name: 'H', shape, forbid: 'outside' }], freeRadius: fr });
    const a = compute(mk({ type: 'rect', cx: 0, cy: 0, w: 100, h: 80 }, 12));
    const b = compute(mk({ type: 'roundrect', cx: 0, cy: 0, w: 100, h: 80, r: 12 }));
    const c = compute(mk({ type: 'rect', cx: 0, cy: 0, w: 100, h: 80 }));
    expect(a.shapeArea).toBeLessThan(c.shapeArea - 0.1);
    expect(Math.abs(a.shapeArea - b.shapeArea) / b.shapeArea).toBeLessThan(2e-4);
    expect(a.freeCorners.length).toBe(4);
  });
  it('two lines meeting in a corner: brute force against the exact rounded corner', () => {
    const s = lines(); s.freeRadius = 10;
    const r = compute(s);
    const P: Pair = [s.pivot.x, s.pivot.y];
    // exact rounded free space: x ≤ 45, y ≤ 40, and the corner square replaced by a quarter disc
    const viol = (q: Pair) => {
      const [x, y] = q;
      let v = Math.max(x - 45, y - 40);
      if (x > 35 && y > 30) v = Math.max(v, Math.hypot(x - 35, y - 30) - 10);
      return v;
    };
    const worst = (q: Pair) => { let w = -Infinity; for (let i = 0; i <= 720; i++) w = Math.max(w, viol(rotatePts([q], P, (60 * i) / 720)[0])); return w; };
    let rng = 99; const rand = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
    const bad: string[] = []; let n = 0;
    for (let i = 0; i < 2500; i++) {
      const q: Pair = [-50 + 100 * rand(), -50 + 100 * rand()];
      if (Math.hypot(q[0], q[1]) > 49.99) continue;
      n++;
      const w = worst(q), ins = inside(r.shape, q);
      if (ins && w > 1e-6) bad.push(`in ${q} ${w}`);
      if (!ins && w < -0.01) bad.push(`out ${q} ${w}`);
    }
    expect(bad.slice(0, 4).join(' | ') + ` (${bad.length})`).toBe(' (0)');
    expect(n).toBeGreaterThan(1500);
    expect(r.shapeArea).toBeLessThan(compute(lines()).shapeArea);
  });
});

describe('rounded available area with obstacles inside the housing', () => {
  const mk = (fr?: number, pins = true): Scenario => ({ pivot: { x: 0, y: 0 }, angles: { start: -10, end: 50 },
    outline: { type: 'circle', cx: 0, cy: 0, r: 36 }, features: [],
    constraints: [
      { kind: 'shape', name: 'Housing', shape: { type: 'rect', cx: 0, cy: 0, w: 300, h: 120 }, forbid: 'outside' },
      ...(pins ? [{ kind: 'shape' as const, name: 'Pin', shape: { type: 'circle' as const, cx: 7, cy: -33, r: 2 }, forbid: 'inside' as const }] : []),
      { kind: 'shape', name: 'Block', shape: { type: 'rect', cx: 100, cy: -60, w: 20, h: 20 }, forbid: 'inside' },
    ], freeRadius: fr });
  it('a pin closer to a wall than 2·radius fills nothing between them (not a corner)', () => {
    const a = compute(mk(15)), b = compute(mk());
    // nothing added around the pin: every added piece is far from it
    for (const poly of a.freeCorners) for (const [x, y] of poly[0]) expect(Math.hypot(x - 7, y + 33)).toBeGreaterThan(30);
    // the housing corners are far from the piece, so the rounding does not change it
    expect(Math.abs(a.shapeArea - b.shapeArea)).toBeLessThan(0.1); // polygonal vs analytic sweep of the pin
    expect(a.shapeArea).toBeLessThan(compute(mk(undefined, false)).shapeArea - 10);
  });
  it('corners where an obstacle meets the wall are still rounded', () => {
    const a = compute(mk(5));
    // 4 housing corners + 2 where the block sticks out of the floor
    expect(a.freeCorners.length).toBe(6);
    expect(a.freeCorners.filter((poly) => poly[0].every(([x, y]) => Math.abs(x - 100) < 16 && y < -45)).length).toBe(2);
  });
});

function inside(g: import('../src/geometry').MultiPolygon, [x, y]: Pair): boolean {
  let ins = false;
  for (const poly of g) poly.forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
  });
  return ins;
}

describe('corner rounding together with the rounded available area', () => {
  it("Luis's case: no sharp convex corner is left", () => {
    const s: Scenario = { pivot: { x: 0, y: 0 }, angles: { start: -45, end: 45 }, outline: { type: 'circle', cx: 0, cy: 0, r: 6 },
      features: [{ type: 'circle', cx: -2.5, cy: 0, r: 2.5, name: 'Magnet' }],
      constraints: [{ name: 'R1', p1: [-12, 5], p2: [12, 5], side: 'left' }, { name: 'R2', p1: [-12, -5], p2: [12, -5], side: 'right' }, { name: 'R3', p1: [3, 10], p2: [3, -10], side: 'left' }],
      clearance: 0.2, freeRadius: 2, cornerRadius: 1 };
    const ring = compute(s).shape[0][0].slice(0, -1);
    const n = ring.length;
    let worst = 0;
    for (let k = 0; k < n; k++) {
      const p = ring[(k + n - 1) % n], q = ring[k], t = ring[(k + 1) % n];
      let d = Math.atan2(t[1] - q[1], t[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]);
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      if (d > 0) worst = Math.max(worst, d); // convex turns (CCW ring)
    }
    expect(worst * 180 / Math.PI).toBeLessThan(6);
  });
});
