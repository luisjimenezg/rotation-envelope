import { describe, it, expect } from 'vitest';
import { parseDxf } from '../src/dxf';
import { shapeToRing, ringArea } from '../src/geometry';

const ent = (type: string, pairs: [number, number | string][]) => `0\n${type}\n8\nCAPA\n` + pairs.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
const dxf = (body: string, units = 4) =>
  `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${units}\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;
const lw = (pts: [number, number, number?][], closed = true) =>
  ent('LWPOLYLINE', [[90, pts.length], [70, closed ? 1 : 0], ...pts.flatMap(([x, y, b]) => [[10, x], [20, y], ...(b ? [[42, b]] : [])] as [number, number][])]);

describe('DXF', () => {
  it('círculo, rectángulo girado y unidades', () => {
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const rot = (x: number, y: number): [number, number] => [10 + x * c - y * s, 5 + x * s + y * c];
    const body = ent('CIRCLE', [[10, 1], [20, 2], [40, 3]]) + lw([rot(-4, -2), rot(4, -2), rot(4, 2), rot(-4, 2)]);
    const r = parseDxf(dxf(body, 5)); // cm
    expect(r.unitScale).toBe(10);
    const rect = r.shapes.find((x) => x.shape.type === 'rect')!.shape as any;
    expect(rect.cx).toBeCloseTo(100); expect(rect.cy).toBeCloseTo(50);
    expect(rect.w).toBeCloseTo(80); expect(rect.h).toBeCloseTo(40); expect(rect.angle).toBeCloseTo(30);
    const circ = r.shapes.find((x) => x.shape.type === 'circle')!.shape as any;
    expect(circ.r).toBeCloseTo(30); expect(circ.cx).toBeCloseTo(10);
  });
  it('rectángulo redondeado como polilínea con bulges', () => {
    const q = Math.tan(Math.PI / 8), R = 2, W = 10, H = 6; // 20x6 total? W,H semiejes
    const pts: [number, number, number?][] = [
      [-W + R, -H, 0], [W - R, -H, q], [W, -H + R, 0], [W, H - R, q], [W - R, H, 0], [-W + R, H, q], [-W, H - R, 0], [-W, -H + R, q],
    ];
    const r = parseDxf(dxf(lw(pts)));
    const s = r.shapes[0].shape as any;
    expect(s.type).toBe('roundrect');
    expect(s.w).toBeCloseTo(20); expect(s.h).toBeCloseTo(12); expect(s.r).toBeCloseTo(2); expect(s.angle).toBeCloseTo(0);
  });
  it('líneas y arcos sueltos se unen en un contorno (ranura)', () => {
    // ranura: dos rectas y dos semicírculos de radio 5, centros (0,0) y (20,0); una recta va al revés
    const body = ent('LINE', [[10, 0], [20, -5], [11, 20], [21, -5]])
      + ent('ARC', [[10, 20], [20, 0], [40, 5], [50, 270], [51, 90]])
      + ent('LINE', [[10, 0], [20, 5], [11, 20], [21, 5]])
      + ent('ARC', [[10, 0], [20, 0], [40, 5], [50, 90], [51, 270]])
      + ent('SPLINE', [[10, 0]]);
    const r = parseDxf(dxf(body));
    expect(r.shapes.length).toBe(1);
    const sh = r.shapes[0].shape as any;
    expect(sh.type).toBe('polygon');
    const area = Math.abs(ringArea(shapeToRing(sh)));
    expect(area).toBeCloseTo(20 * 10 + Math.PI * 25, 1);
    expect(r.warnings.join(' ')).toContain('SPLINE');
  });
  it('dos semicírculos forman un círculo', () => {
    const r = parseDxf(dxf(lw([[0, 0, 1], [10, 0, 1]])));
    expect(r.shapes[0].shape).toMatchObject({ type: 'circle', cx: 5, cy: 0, r: 5 });
  });
});
