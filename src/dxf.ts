// Importación DXF (ASCII): CIRCLE, LINE, ARC, LWPOLYLINE, POLYLINE/VERTEX.
// Une líneas y arcos sueltos en contornos cerrados y reconoce círculos, rectángulos y rectángulos redondeados.
import type { Pair, Shape } from './geometry';
import { bulgeArc, ringArea, bulgedPoints } from './geometry';
import { T } from './i18n';

export interface DxfShape { shape: Shape; layer: string; source: string; area: number }
export interface DxfResult {
  shapes: DxfShape[];
  /** Factor a mm deducido de $INSUNITS (1 si no se indica). */
  unitScale: number;
  unitName: string;
  warnings: string[];
}

const UNITS = (): Record<number, [string, number]> => {
  const t = T();
  return { 0: [t.unitsNone, 1], 1: [t.unitsIn, 25.4], 2: [t.unitsFt, 304.8], 4: [t.unitsMm, 1], 5: [t.unitsCm, 10], 6: [t.unitsM, 1000], 14: [t.unitsDm, 100] };
};

type Pairs = [number, string][];

function readPairs(text: string): Pairs {
  const lines = text.split(/\r?\n/);
  const out: Pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) throw new Error(T().dxfBinary(i + 1));
    out.push([code, lines[i + 1].trim()]);
  }
  return out;
}

interface Seg { a: Pair; b: Pair; bulge: number; layer: string }
interface Loop { pts: Pair[]; bulges: number[]; layer: string; source: string }

export function parseDxf(text: string): DxfResult {
  const P = readPairs(text);
  const warnings: string[] = [];
  let unitScale = 1, unitName = UNITS()[0][0];

  // $INSUNITS en la cabecera
  for (let i = 0; i < P.length; i++) {
    if (P[i][0] === 9 && P[i][1] === '$INSUNITS') {
      const u = parseInt(P[i + 1]?.[1] ?? '0', 10);
      const e = UNITS()[u];
      if (e) { unitName = e[0]; unitScale = e[1]; } else warnings.push(T().dxfBadUnits(u));
      break;
    }
  }
  // Sección ENTITIES
  let start = P.findIndex((p, i) => p[0] === 2 && p[1] === 'ENTITIES' && P[i - 1]?.[1] === 'SECTION');
  if (start < 0) throw new Error(T().dxfNoEntities);
  start++;
  const ents: { type: string; data: Pairs }[] = [];
  for (let i = start; i < P.length; i++) {
    const [c, v] = P[i];
    if (c === 0) {
      if (v === 'ENDSEC') break;
      ents.push({ type: v, data: [] });
    } else ents[ents.length - 1]?.data.push([c, v]);
  }

  const circles: DxfShape[] = [];
  const loops: Loop[] = [];
  const segs: Seg[] = [];
  const ignored: Record<string, number> = {};
  const num = (d: Pairs, code: number, def = 0) => { const f = d.find((p) => p[0] === code); return f ? parseFloat(f[1]) : def; };
  const layerOf = (d: Pairs) => d.find((p) => p[0] === 8)?.[1] ?? '0';

  for (let i = 0; i < ents.length; i++) {
    const { type, data } = ents[i];
    const layer = layerOf(data);
    switch (type) {
      case 'CIRCLE': {
        const r = num(data, 40);
        circles.push({ shape: { type: 'circle', cx: num(data, 10), cy: num(data, 20), r }, layer, source: 'CIRCLE', area: Math.PI * r * r });
        break;
      }
      case 'LINE':
        segs.push({ a: [num(data, 10), num(data, 20)], b: [num(data, 11), num(data, 21)], bulge: 0, layer });
        break;
      case 'ARC': {
        const cx = num(data, 10), cy = num(data, 20), r = num(data, 40);
        const a0 = num(data, 50) * Math.PI / 180;
        let a1 = num(data, 51) * Math.PI / 180;
        while (a1 <= a0) a1 += 2 * Math.PI;
        const sweep = a1 - a0;
        const a: Pair = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], b: Pair = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
        if (sweep >= 2 * Math.PI - 1e-9) circles.push({ shape: { type: 'circle', cx, cy, r }, layer, source: 'ARC', area: Math.PI * r * r });
        else segs.push({ a, b, bulge: Math.tan(sweep / 4), layer });
        break;
      }
      case 'LWPOLYLINE': {
        const pts: Pair[] = [], bulges: number[] = [];
        for (const [c, v] of data) {
          if (c === 10) { pts.push([parseFloat(v), 0]); bulges.push(0); }
          else if (c === 20 && pts.length) pts[pts.length - 1][1] = parseFloat(v);
          else if (c === 42 && pts.length) bulges[bulges.length - 1] = parseFloat(v);
        }
        addPolyline(pts, bulges, (num(data, 70) & 1) === 1, layer, 'LWPOLYLINE');
        break;
      }
      case 'POLYLINE': {
        const flags = num(data, 70);
        const pts: Pair[] = [], bulges: number[] = [];
        let j = i + 1;
        for (; j < ents.length && ents[j].type === 'VERTEX'; j++) {
          pts.push([num(ents[j].data, 10), num(ents[j].data, 20)]);
          bulges.push(num(ents[j].data, 42));
        }
        if (ents[j]?.type === 'SEQEND') j++;
        i = j - 1;
        if (flags & (16 | 64)) { ignored['POLYLINE 3D/mesh'] = (ignored['POLYLINE 3D/mesh'] ?? 0) + 1; break; }
        addPolyline(pts, bulges, (flags & 1) === 1, layer, 'POLYLINE');
        break;
      }
      default:
        ignored[type] = (ignored[type] ?? 0) + 1;
    }
  }

  function addPolyline(pts: Pair[], bulges: number[], closed: boolean, layer: string, source: string) {
    // quita el último vértice si repite el primero
    if (pts.length > 2 && near(pts[0], pts[pts.length - 1])) { pts.pop(); bulges.pop(); closed = true; }
    if (closed && pts.length >= 2) loops.push({ pts, bulges, layer, source });
    else for (let k = 0; k + 1 < pts.length; k++) segs.push({ a: pts[k], b: pts[k + 1], bulge: bulges[k], layer });
  }

  // Encadenar segmentos sueltos en contornos cerrados
  const used = new Array(segs.length).fill(false);
  let open = 0;
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = true;
    const pts: Pair[] = [segs[s0].a], bulges: number[] = [segs[s0].bulge];
    let end = segs[s0].b;
    let closed = near(end, pts[0]);
    while (!closed) {
      let found = -1, rev = false;
      for (let j = 0; j < segs.length; j++) {
        if (used[j]) continue;
        if (near(segs[j].a, end)) { found = j; break; }
        if (near(segs[j].b, end)) { found = j; rev = true; break; }
      }
      if (found < 0) break;
      used[found] = true;
      const sg = segs[found];
      pts.push(end);
      bulges.push(rev ? -sg.bulge : sg.bulge);
      end = rev ? sg.a : sg.b;
      closed = near(end, pts[0]);
    }
    if (closed) loops.push({ pts, bulges, layer: segs[s0].layer, source: pts.length > 1 ? 'LINE/ARC' : 'ARC' });
    else open++;
  }
  if (open) warnings.push(T().dxfOpen(open));
  const ig = Object.entries(ignored).map(([t, n]) => `${t} (${n})`);
  if (ig.length) warnings.push(T().dxfIgnored(ig.join(', ')));

  const shapes = [...circles, ...loops.map((l) => {
    const shape = classify(l.pts, l.bulges);
    return { shape, layer: l.layer, source: l.source, area: Math.abs(ringArea(bulgedPoints(l.pts, l.bulges, 0.01))) };
  })];
  // escala a mm
  if (unitScale !== 1) shapes.forEach((s) => { s.shape = scaleShape(s.shape, unitScale); s.area *= unitScale * unitScale; });
  shapes.sort((a, b) => b.area - a.area);
  return { shapes, unitScale, unitName, warnings };
}

const EPS = 1e-6;
function near(a: Pair, b: Pair, tol = 1e-4) { return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol; }
const len = (a: Pair, b: Pair) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const r6 = (v: number) => Math.round(v * 1e9) / 1e9;

export function scaleShape(s: Shape, k: number): Shape {
  switch (s.type) {
    case 'circle': return { ...s, cx: s.cx * k, cy: s.cy * k, r: s.r * k };
    case 'rect': return { ...s, cx: s.cx * k, cy: s.cy * k, w: s.w * k, h: s.h * k };
    case 'roundrect': return { ...s, cx: s.cx * k, cy: s.cy * k, w: s.w * k, h: s.h * k, r: s.r * k };
    case 'polygon': return { ...s, points: s.points.map(([x, y]) => [x * k, y * k] as Pair) };
  }
}

/** Reconoce figuras simples; si no, devuelve un polígono (con arcos si los hay). */
export function classify(pts: Pair[], bulges: number[]): Shape {
  const n = pts.length;
  const allStraight = bulges.every((b) => Math.abs(b) < EPS);
  // Círculo: dos semicírculos del mismo sentido
  if (n === 2 && Math.abs(Math.abs(bulges[0]) - 1) < 1e-6 && Math.abs(bulges[1] - bulges[0]) < 1e-6) {
    return { type: 'circle', cx: r6((pts[0][0] + pts[1][0]) / 2), cy: r6((pts[0][1] + pts[1][1]) / 2), r: r6(len(pts[0], pts[1]) / 2) };
  }
  // Círculo con un único arco cerrado de 360° no es posible con bulge; un arco único se trata como polígono.
  if (allStraight && n === 4 && isRectangle(pts)) {
    const [a, b, , d] = pts;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
    return normRect({ type: 'rect', cx: r6(pts.reduce((s, p) => s + p[0], 0) / 4), cy: r6(pts.reduce((s, p) => s + p[1], 0) / 4), w: r6(len(a, b)), h: r6(len(a, d)), angle: r6(angle) });
  }
  const rr = roundRect(pts, bulges);
  if (rr) return rr;
  const shape: Shape = { type: 'polygon', points: pts.map(([x, y]) => [r6(x), r6(y)] as Pair) };
  if (!allStraight) shape.bulges = bulges.map(r6);
  return shape;
}

function isRectangle(p: Pair[]): boolean {
  for (let i = 0; i < 4; i++) {
    const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
    const dot = u[0] * v[0] + u[1] * v[1];
    if (Math.abs(dot) > 1e-6 * Math.hypot(...u) * Math.hypot(...v)) return false;
  }
  return true;
}

/** Lleva el ángulo de un rectángulo a (-90°, 90°]. */
function normRect<T extends Extract<Shape, { type: 'rect' | 'roundrect' }>>(s: T): T {
  let a = s.angle ?? 0;
  while (a > 90 + 1e-9) a -= 180;
  while (a <= -90 + 1e-9) a += 180;
  if (Math.abs(a) < 1e-9) a = 0;
  return { ...s, angle: r6(a) };
}

/** 4 tramos rectos + 4 arcos de 90° iguales, alternados → rectángulo redondeado. */
function roundRect(pts: Pair[], bulges: number[]): Shape | null {
  if (pts.length !== 8) return null;
  const q = Math.tan(Math.PI / 8);
  // busca el desfase en que los arcos ocupan las posiciones impares
  for (const off of [0, 1]) {
    const arcs = [0, 1, 2, 3].map((k) => (2 * k + 1 + off) % 8), lines = [0, 1, 2, 3].map((k) => (2 * k + off) % 8);
    if (!lines.every((i) => Math.abs(bulges[i]) < EPS)) continue;
    const sgn = Math.sign(bulges[arcs[0]]);
    if (!arcs.every((i) => Math.abs(bulges[i] - sgn * q) < 1e-6)) continue;
    const radii = arcs.map((i) => bulgeArc(pts[i], pts[(i + 1) % 8], bulges[i])!.r);
    if (radii.some((r) => Math.abs(r - radii[0]) > 1e-6 * Math.max(1, radii[0]))) continue;
    const r = radii[0];
    const L = lines.map((i) => len(pts[i], pts[(i + 1) % 8]));
    if (Math.abs(L[0] - L[2]) > 1e-6 * Math.max(1, L[0]) || Math.abs(L[1] - L[3]) > 1e-6 * Math.max(1, L[1])) continue;
    const i0 = lines[0];
    const a = pts[i0], b = pts[(i0 + 1) % 8];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
    const cx = pts.reduce((s, p) => s + p[0], 0) / 8, cy = pts.reduce((s, p) => s + p[1], 0) / 8;
    return normRect({ type: 'roundrect', cx: r6(cx), cy: r6(cy), w: r6(L[0] + 2 * r), h: r6(L[1] + 2 * r), r: r6(r), angle: r6(angle) });
  }
  return null;
}
