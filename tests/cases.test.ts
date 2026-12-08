import { describe, it, expect } from 'vitest';
import { compute, type Scenario } from '../src/geometry';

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

describe('casos reales', () => {
  it('una figura tangente al contorno no cuenta como cortada', () => {
    const r = compute(luis());
    expect(r.features[0].cut).toBe(false);
  });
  it('una figura que sobresale 0,05 mm sí está cortada', () => {
    const s = luis();
    (s.features[0] as any).r = 2.55;
    const r = compute(s);
    expect(r.features[0].cut).toBe(true);
    expect(r.features[0].cutBy.length).toBeGreaterThan(0);
  });
  it('sin contorno base: el caso de Luis queda cerrado (el giro de ±45° hace que las tres rectas encierren la pieza)', () => {
    const s = luis(); s.outline = null;
    const r = compute(s);
    expect(r.unbounded).toBe(false);
    expect(r.shapeArea).toBeGreaterThan(0);
  });
  it('sin contorno base y restricciones abiertas: se avisa de que no está acotada', () => {
    const s = luis(); s.outline = null; s.angles = { start: 0, end: 0 }; s.constraints.pop();
    const r = compute(s);
    expect(r.noOutline).toBe(true);
    expect(r.unbounded).toBe(true);
  });
  it('sin contorno base y restricciones cerradas: la pieza es lo más grande que cabe', () => {
    const s = luis(); s.outline = null;
    s.constraints.push({ kind: 'shape', name: 'Alojamiento', shape: { type: 'circle', cx: 0, cy: 0, r: 6 }, forbid: 'outside' });
    const r = compute(s);
    expect(r.unbounded).toBe(false);
    // con el contorno = el propio alojamiento, el resultado debe ser el mismo
    const s2 = luis(); s2.outline = { type: 'circle', cx: 0, cy: 0, r: 6 };
    const r2 = compute(s2);
    expect(Math.abs(r.shapeArea - r2.shapeArea)).toBeLessThan(0.01);
  });
});
