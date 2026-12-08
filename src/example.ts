import type { Scenario } from './geometry';
import { T } from './i18n';

/**
 * Sample case, with names in the current language: a latch lever that turns from −10° to 50° about an
 * off-centre pivot, inside a housing with a sloped lid, a stop pin and a rib. It uses every kind of input:
 * all feature types, lines by two points and by point + angle, shape constraints forbidden inside and
 * outside, clearance, rounded available area and corner rounding. One feature (the sensor magnet) ends up cut.
 */
export function exampleScenario(): Scenario {
  const t = T();
  return {
    units: 'mm',
    pivot: { x: 0, y: 0 },
    angles: { start: -10, end: 50 },
    outline: { type: 'roundrect', cx: 12, cy: 4, w: 100, h: 76, r: 10, angle: 0 },
    features: [
      { name: t.exBore, type: 'circle', cx: 0, cy: 0, r: 7 },
      { name: t.exWindow, type: 'rect', cx: 30, cy: -14, w: 16, h: 10, angle: 0 },
      { name: t.exSlot, type: 'roundrect', cx: -22, cy: -16, w: 22, h: 8, r: 4, angle: 30 },
      { name: t.exMagnet, type: 'circle', cx: 50, cy: 30, r: 4 },
      { name: t.exCable, type: 'polygon', points: [[6, 16], [22, 16], [22, 23], [6, 23]], bulges: [0, 1, 0, 0] },
    ],
    constraints: [
      { name: t.exHousing, kind: 'shape', shape: { type: 'rect', cx: 6, cy: -2, w: 132, h: 112, angle: 0 }, forbid: 'outside' },
      { name: t.exLid, p1: [-20, 50], p2: [60, 44], side: 'left', angleMode: true },
      { name: t.exPin, kind: 'shape', shape: { type: 'circle', cx: -50, cy: 26, r: 5 }, forbid: 'inside' },
      { name: t.exRib, kind: 'shape', shape: { type: 'polygon', points: [[32, -58], [72, -58], [72, -18]] }, forbid: 'inside' },
    ],
    clearance: 1,
    freeRadius: 6,
    cornerRadius: 3,
  };
}

export const EXAMPLE: Scenario = exampleScenario();
