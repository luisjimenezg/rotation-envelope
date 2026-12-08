import { describe, it, expect } from 'vitest';
import { compute, bulgedPoints, shapeToRing, area, type Scenario, type Pair } from '../src/geometry';
import { exportDxf, fitRing, resultLoops } from '../src/dxfExport';
import { parseDxf } from '../src/dxf';
import { exampleScenario } from '../src/example';

function segDist(p: Pair, a: Pair, b: Pair): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function ringDist(p: Pair, r: Pair[]): number {
  let m = Infinity;
  for (let i = 0; i < r.length; i++) m = Math.min(m, segDist(p, r[i], r[(i + 1) % r.length]));
  return m;
}
/** Symmetric max distance between the original ring and the rebuilt (re-discretised) contour. */
function hausdorff(orig: Pair[], fitted: Pair[]): number {
  let m = 0;
  for (const p of orig) m = Math.max(m, ringDist(p, fitted));
  for (const p of fitted) m = Math.max(m, ringDist(p, orig));
  return m;
}

const luis = (): Scenario => ({
  pivot: { x: 0, y: 0 }, angles: { start: -45, end: 45 },
  outline: { type: 'circle', cx: 0, cy: 0, r: 5 },
  features: [{ type: 'circle', cx: -2.5, cy: 0, r: 2.5, name: 'Iman' }],
  constraints: [
    { name: 'R1', p1: [-12, 5], p2: [12, 5], side: 'left' },
    { name: 'R2', p1: [-12, -5], p2: [12, -5], side: 'right' },
    { name: 'R3', p1: [2, -12], p2: [2, 12], side: 'right' },
  ],
});

describe('DXF export', () => {
  it('rebuilds a discretised circle as a couple of arcs', () => {
    const ring = shapeToRing({ type: 'circle', cx: 3, cy: -2, r: 20 }, 0.001, 'inner');
    const l = fitRing(ring);
    expect(l.points.length).toBeLessThanOrEqual(3);
    expect(l.bulges.every((b) => b !== 0)).toBe(true);
    expect(hausdorff(ring, bulgedPoints(l.points, l.bulges, 0.0005))).toBeLessThan(2e-3);
  });
  it('keeps the corners of a rounded rectangle and fits its four arcs', () => {
    const ring = shapeToRing({ type: 'roundrect', cx: 0, cy: 0, w: 40, h: 20, r: 4, angle: 30 }, 0.001, 'inner');
    const l = fitRing(ring);
    expect(l.points.length).toBe(8);
    expect(l.bulges.filter((b) => b !== 0).length).toBe(4);
    for (const b of l.bulges.filter((b) => b)) expect(b).toBeCloseTo(Math.tan(Math.PI / 8), 3);
  });
  it('does not turn a coarse polygon into an arc', () => {
    const hex: Pair[] = Array.from({ length: 6 }, (_, k) => [10 * Math.cos(k * Math.PI / 3), 10 * Math.sin(k * Math.PI / 3)] as Pair);
    const l = fitRing(hex);
    expect(l.points.length).toBe(6);
    expect(l.bulges.every((b) => b === 0)).toBe(true);
  });
  for (const [name, mk] of [['example', exampleScenario], ['Luis 5 mm', luis]] as const) {
    it(`result of the ${name} case: compact, accurate and readable again`, () => {
      const s = mk();
      const r = compute(s);
      const loops = resultLoops(r.shape);
      const nIn = r.shape.flat().reduce((a, x) => a + x.length, 0);
      const nOut = loops.reduce((a, l) => a + l.points.length, 0);
      expect(nOut).toBeLessThan(nIn / 5);
      let k = 0;
      for (const poly of r.shape) for (const ring of poly) {
        expect(hausdorff(ring.slice(0, -1), bulgedPoints(loops[k].points, loops[k].bulges, 0.0005))).toBeLessThan(3e-3);
        k++;
      }
      const txt = exportDxf(s, r);
      const back = parseDxf(txt);
      expect(back.unitScale).toBe(1);
      const res = back.shapes.filter((x) => x.layer === 'RESULT');
      expect(res.length).toBe(loops.length);
      const a = res.reduce((acc, x) => acc + Math.abs(area([[shapeToRing(x.shape, 1e-5)]])), 0);
      expect(Math.abs(a - r.shapeArea) / r.shapeArea).toBeLessThan(1e-3);
      expect(back.shapes.filter((x) => x.layer === 'FEATURES').length).toBe(s.features.length);
    });
  }
});

describe('DXF export in inches', () => {
  it('writes inches and reads back the same geometry in mm', () => {
    const s = exampleScenario();
    const r = compute(s);
    const back = parseDxf(exportDxf(s, r, { unit: 'in' }));
    expect(back.unitScale).toBeCloseTo(25.4, 9);
    const res = back.shapes.filter((x) => x.layer === 'RESULT');
    const a = res.reduce((acc, x) => acc + Math.abs(area([[shapeToRing(x.shape, 1e-5)]])), 0);
    expect(Math.abs(a - r.shapeArea) / r.shapeArea).toBeLessThan(1e-3);
  });
});
