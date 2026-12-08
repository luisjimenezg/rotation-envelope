// DXF export of the computed result (AutoCAD R12 / AC1009 ASCII, readable by practically every CAD tool).
//
// The result shape is a polygon (arcs were discretised for the boolean operations). To get a clean CAD file,
// runs of vertices that lie on a common circle are rebuilt as true arcs (POLYLINE vertices with bulge) and
// runs of collinear vertices become single straight segments. Features, the base outline and the constraints
// are written from their exact definitions. Coordinates are in the piece frame at 0°, in mm.
import type { Pair, Scenario, Shape, Result, MultiPolygon } from './geometry';
import { isLine, DEFAULT_TOL, shapeToRing } from './geometry';

const DEG = Math.PI / 180;

/** A closed contour: vertices with the bulge of the segment that leaves each vertex. */
export interface BulgeLoop { points: Pair[]; bulges: number[] }

export interface FitOptions {
  /** Max distance (mm) of a vertex from the fitted line/arc. Default 2 × the default discretisation tolerance:
   *  the result's vertices come from several discretisations of the same arc and zigzag by about that much. */
  eps?: number;
  /** Max angle (deg) a single polygon edge may subtend to be considered part of a discretised arc. */
  maxStepDeg?: number;
}

function circumcenter(a: Pair, b: Pair, c: Pair): Pair | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
  return [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d,
    (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
}

function wrapPi(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Do v[i..j] lie on the segment v[i]–v[j] (within eps, advancing along it)? */
function fitsLine(v: Pair[], i: number, j: number, eps: number): boolean {
  const [x0, y0] = v[i], dx = v[j][0] - x0, dy = v[j][1] - y0;
  const L = Math.hypot(dx, dy);
  if (L < 1e-12) return false;
  const ux = dx / L, uy = dy / L;
  let prev = 0;
  for (let k = i + 1; k < j; k++) {
    const px = v[k][0] - x0, py = v[k][1] - y0;
    if (Math.abs(px * uy - py * ux) > eps) return false;
    const t = px * ux + py * uy;
    if (t < prev - eps || t > L + eps) return false;
    prev = t;
  }
  return true;
}

/** Do v[i..j] lie on one circular arc? Returns its signed sweep (rad) or null. */
function fitsArc(v: Pair[], i: number, j: number, eps: number, maxStep: number): number | null {
  if (j - i < 3) return null;
  const c = circumcenter(v[i], v[(i + j) >> 1], v[j]);
  if (!c) return null;
  const r = Math.hypot(v[i][0] - c[0], v[i][1] - c[1]);
  if (r > 1e6) return null;
  let sweep = 0, sign = 0;
  let aPrev = Math.atan2(v[i][1] - c[1], v[i][0] - c[0]);
  for (let k = i + 1; k <= j; k++) {
    if (Math.abs(Math.hypot(v[k][0] - c[0], v[k][1] - c[1]) - r) > eps) return null;
    const a = Math.atan2(v[k][1] - c[1], v[k][0] - c[0]);
    const d = wrapPi(a - aPrev);
    aPrev = a;
    if (Math.abs(d) > maxStep || d === 0) return null;
    // the arc must also stay close to each polygon edge (not only to the vertices)
    if (r * (1 - Math.cos(d / 2)) > eps) return null;
    const s = Math.sign(d);
    if (sign && s !== sign) return null;
    sign = s;
    sweep += d;
  }
  if (Math.abs(sweep) > 350 * DEG) return null;
  return sweep;
}

/** Rebuilds a discretised closed ring as straight segments and true arcs. */
export function fitRing(ringIn: Pair[], opt: FitOptions = {}): BulgeLoop {
  const eps = opt.eps ?? 2 * DEFAULT_TOL;
  const maxStep = (opt.maxStepDeg ?? 20) * DEG;
  let ring = ringIn.slice();
  if (ring.length > 1) {
    const a = ring[0], b = ring[ring.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) ring.pop();
  }
  // drop repeated vertices
  ring = ring.filter((p, k) => { const q = ring[(k + ring.length - 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; });
  const n = ring.length;
  if (n < 3) return { points: ring, bulges: ring.map(() => 0) };

  // start at the sharpest corner, so that no arc or line gets split at the seam
  let best = 0, bestTurn = -1;
  for (let k = 0; k < n; k++) {
    const p = ring[(k + n - 1) % n], q = ring[k], r = ring[(k + 1) % n];
    const t = Math.abs(wrapPi(Math.atan2(r[1] - q[1], r[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0])));
    if (t > bestTurn) { bestTurn = t; best = k; }
  }
  // first pass from the sharpest corner; if there is no real corner (smooth contour) the seam may fall in
  // the middle of an arc, so a second pass starts where the first run ended, which is a real break.
  let res = pass(ring, best, eps, maxStep);
  if (res.runs.length > 1 && bestTurn < maxStep) res = pass(ring, (best + res.runs[1]) % n, eps, maxStep);
  return { points: res.points, bulges: res.bulges };
}

function pass(ring: Pair[], start: number, eps: number, maxStep: number) {
  const n = ring.length;
  const v = [...ring.slice(start), ...ring.slice(0, start)];
  v.push(v[0]); // closing vertex, index n
  const points: Pair[] = [], bulges: number[] = [], runs: number[] = [];
  let i = 0;
  while (i < n) {
    let jl = i + 1;
    while (jl + 1 <= n && fitsLine(v, i, jl + 1, eps)) jl++;
    let ja = -1, sweep = 0;
    for (let j = i + 3; j <= n; j++) {
      const s = fitsArc(v, i, j, eps, maxStep);
      if (s === null) break;
      ja = j; sweep = s;
    }
    points.push([v[i][0], v[i][1]]); runs.push(i);
    if (ja > jl) { bulges.push(Math.tan(sweep / 4)); i = ja; }
    else { bulges.push(0); i = jl; }
  }
  return { points, bulges, runs };
}

// ---------- Exact contours of the input shapes ----------

function xf(pts: Pair[], cx: number, cy: number, angleDeg: number): Pair[] {
  const c = Math.cos(angleDeg * DEG), s = Math.sin(angleDeg * DEG);
  return pts.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

type Entity = { kind: 'circle'; c: Pair; r: number } | { kind: 'loop'; loop: BulgeLoop };

export function shapeEntity(sh: Shape): Entity {
  switch (sh.type) {
    case 'circle': return { kind: 'circle', c: [sh.cx, sh.cy], r: sh.r };
    case 'rect': {
      const w = sh.w / 2, h = sh.h / 2;
      return { kind: 'loop', loop: { points: xf([[-w, -h], [w, -h], [w, h], [-w, h]], sh.cx, sh.cy, sh.angle ?? 0), bulges: [0, 0, 0, 0] } };
    }
    case 'roundrect': {
      const w = sh.w / 2, h = sh.h / 2;
      const r = Math.max(0, Math.min(sh.r, w, h));
      if (r <= 0) return shapeEntity({ type: 'rect', cx: sh.cx, cy: sh.cy, w: sh.w, h: sh.h, angle: sh.angle });
      const b = Math.tan(Math.PI / 8);
      const pts: Pair[] = [], bl: number[] = [];
      const add = (p: Pair, bulge: number) => {
        const q = pts[pts.length - 1];
        if (q && Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9) { bl[bl.length - 1] = bulge; return; }
        pts.push(p); bl.push(bulge);
      };
      // CCW, starting at the bottom edge: each corner = arc start (bulge) + arc end (straight edge follows)
      add([w - r, -h], b); add([w, -h + r], 0);
      add([w, h - r], b); add([w - r, h], 0);
      add([-w + r, h], b); add([-w, h - r], 0);
      add([-w, -h + r], b); add([-w + r, -h], 0);
      // closing duplicates (when r = w or r = h)
      const f = pts[0], l = pts[pts.length - 1];
      if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-9) { pts.pop(); bl.pop(); }
      return { kind: 'loop', loop: { points: xf(pts, sh.cx, sh.cy, sh.angle ?? 0), bulges: bl } };
    }
    case 'polygon':
      return { kind: 'loop', loop: { points: sh.points.map((p) => [p[0], p[1]] as Pair), bulges: sh.points.map((_, k) => sh.bulges?.[k] ?? 0) } };
  }
}

// ---------- DXF writer ----------

export const LAYERS = [
  { name: 'RESULT', color: 5 },      // blue
  { name: 'FEATURES', color: 3 },    // green
  { name: 'OUTLINE', color: 8 },     // grey
  { name: 'CONSTRAINTS', color: 1 }, // red
  { name: 'PIVOT', color: 6 },       // magenta
] as const;
export type LayerName = typeof LAYERS[number]['name'];

class Writer {
  lines: string[] = [];
  g(code: number, value: string | number) {
    this.lines.push(String(code).padStart(3, ' '));
    this.lines.push(typeof value === 'number' ? num(value) : value);
  }
}

function num(x: number): string {
  if (!Number.isFinite(x)) x = 0;
  const s = (Math.abs(x) < 1e-12 ? 0 : x).toFixed(9);
  return s.replace(/\.?0+$/, '') || '0';
}

/** Output scale: mm per drawing unit (25.4 when exporting in inches). */
let S = 1;

function writeEntity(w: Writer, e: Entity, layer: LayerName) {
  if (e.kind === 'circle') {
    w.g(0, 'CIRCLE'); w.g(8, layer); w.g(10, e.c[0] / S); w.g(20, e.c[1] / S); w.g(30, 0); w.g(40, e.r / S);
    return;
  }
  writeLoop(w, e.loop, layer);
}

function writeLoop(w: Writer, loop: BulgeLoop, layer: LayerName) {
  w.g(0, 'POLYLINE'); w.g(8, layer); w.g(66, 1); w.g(10, 0); w.g(20, 0); w.g(30, 0); w.g(70, 1);
  loop.points.forEach((p, k) => {
    w.g(0, 'VERTEX'); w.g(8, layer); w.g(10, p[0] / S); w.g(20, p[1] / S); w.g(30, 0);
    if (loop.bulges[k]) w.g(42, loop.bulges[k]);
  });
  w.g(0, 'SEQEND'); w.g(8, layer);
}

function writeLine(w: Writer, a: Pair, b: Pair, layer: LayerName) {
  w.g(0, 'LINE'); w.g(8, layer); w.g(10, a[0] / S); w.g(20, a[1] / S); w.g(30, 0); w.g(11, b[0] / S); w.g(21, b[1] / S); w.g(31, 0);
}

export interface ExportOptions {
  /** Also write features, original outline, constraints and pivot on their own layers (default true). */
  extras?: boolean;
  fit?: FitOptions;
  /** Drawing units (default mm). */
  unit?: 'mm' | 'in';
}

/** Rings of a MultiPolygon as fitted loops (outer boundaries and holes). */
export function resultLoops(shape: MultiPolygon, fit?: FitOptions): BulgeLoop[] {
  const out: BulgeLoop[] = [];
  for (const poly of shape) for (const ring of poly) {
    const l = fitRing(ring, fit);
    if (l.points.length >= 2) out.push(l);
  }
  return out;
}

/** Builds the DXF text for a scenario and its computed result. */
export function exportDxf(s: Scenario, r: Result, opt: ExportOptions = {}): string {
  const w = new Writer();
  S = opt.unit === 'in' ? 25.4 : 1;
  // HEADER
  w.g(0, 'SECTION'); w.g(2, 'HEADER');
  w.g(9, '$ACADVER'); w.g(1, 'AC1009');
  w.g(9, '$INSUNITS'); w.g(70, opt.unit === 'in' ? 1 : 4); // inches / millimetres
  w.g(9, '$MEASUREMENT'); w.g(70, opt.unit === 'in' ? 0 : 1); // imperial / metric
  w.g(0, 'ENDSEC');
  // TABLES: line type + layers
  w.g(0, 'SECTION'); w.g(2, 'TABLES');
  w.g(0, 'TABLE'); w.g(2, 'LTYPE'); w.g(70, 1);
  w.g(0, 'LTYPE'); w.g(2, 'CONTINUOUS'); w.g(70, 0); w.g(3, 'Solid line'); w.g(72, 65); w.g(73, 0); w.g(40, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE'); w.g(2, 'LAYER'); w.g(70, LAYERS.length);
  for (const L of LAYERS) { w.g(0, 'LAYER'); w.g(2, L.name); w.g(70, 0); w.g(62, L.color); w.g(6, 'CONTINUOUS'); }
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
  // ENTITIES
  w.g(0, 'SECTION'); w.g(2, 'ENTITIES');
  if (!r.unbounded) for (const l of resultLoops(r.shape, opt.fit)) writeLoop(w, l, 'RESULT');
  if (opt.extras !== false) {
    for (const f of s.features) writeEntity(w, shapeEntity(f), 'FEATURES');
    if (s.outline) writeEntity(w, shapeEntity(s.outline), 'OUTLINE');
    // drawing size: the piece, its features and shape constraints (line end points may lie far away)
    let B = 1;
    const grow = (x: number, y: number) => (B = Math.max(B, Math.abs(x - s.pivot.x), Math.abs(y - s.pivot.y)));
    const growShape = (sh: Shape) => shapeToRing(sh, 0.5).forEach(([x, y]) => grow(x, y));
    if (s.outline) growShape(s.outline);
    s.features.forEach(growShape);
    s.constraints.forEach((c) => { if (!isLine(c)) growShape(c.shape); });
    if (!r.unbounded) r.shape.flat(2).forEach(([x, y]) => grow(x, y));
    const L = 1.5 * B;
    for (const c of s.constraints) {
      if (isLine(c)) {
        const dx = c.p2[0] - c.p1[0], dy = c.p2[1] - c.p1[1], d = Math.hypot(dx, dy);
        if (d === 0) continue;
        const ux = dx / d, uy = dy / d;
        // centred on the foot of the perpendicular from the pivot, long enough to cross the drawing
        const t = (s.pivot.x - c.p1[0]) * ux + (s.pivot.y - c.p1[1]) * uy;
        const fx = c.p1[0] + ux * t, fy = c.p1[1] + uy * t;
        writeLine(w, [fx - ux * L, fy - uy * L], [fx + ux * L, fy + uy * L], 'CONSTRAINTS');
      } else writeEntity(w, shapeEntity(c.shape), 'CONSTRAINTS');
    }
    // material that the rounding of the available area adds (fillets between constraints)
    for (const l of resultLoops(r.freeCorners, opt.fit)) writeLoop(w, l, 'CONSTRAINTS');
    const { x, y } = s.pivot, k = B / 30;
    w.g(0, 'POINT'); w.g(8, 'PIVOT'); w.g(10, x / S); w.g(20, y / S); w.g(30, 0);
    writeLine(w, [x - k, y], [x + k, y], 'PIVOT');
    writeLine(w, [x, y - k], [x, y + k], 'PIVOT');
  }
  w.g(0, 'ENDSEC');
  w.g(0, 'EOF');
  return w.lines.join('\r\n') + '\r\n';
}
