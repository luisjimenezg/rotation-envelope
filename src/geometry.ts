// Geometry core. Units: mm. Input angles in degrees, positive counter-clockwise.
//
// Conservativeness rule: whatever is approximated must err on the safe side.
//  - Regions that are ALLOWED (piece outline, allowed regions) are under-approximated.
//  - Regions that are FORBIDDEN (obstacles, swept forbidden areas, features checked for cuts) are over-approximated.
// Arcs are discretised with chords (inscribed) or tangent polylines (circumscribed) accordingly.
import * as pc from './bool';
import type { Pair, Ring, MultiPolygon, Polygon } from 'polygon-clipping';

export type { Pair, Ring, MultiPolygon, Polygon };

export type Shape =
  | { type: 'circle'; cx: number; cy: number; r: number }
  | { type: 'rect'; cx: number; cy: number; w: number; h: number; angle?: number }
  | { type: 'roundrect'; cx: number; cy: number; w: number; h: number; r: number; angle?: number }
  | { type: 'polygon'; points: Pair[]; /** DXF bulge per segment (i → i+1): tan(angle/4), positive = CCW arc. */ bulges?: number[] };

export type Feature = Shape & { name?: string };

/** Straight-line constraint: the forbidden zone is the half-plane on one side of the line. */
export interface LineConstraint {
  kind?: 'line';
  name?: string;
  /** Two points on the line. */
  p1: Pair;
  p2: Pair;
  /** Forbidden side, looking from p1 to p2. */
  side: 'left' | 'right';
  /** UI only: edit as point + angle instead of two points. */
  angleMode?: boolean;
}

/** Closed-shape constraint: forbidden inside it (obstacle) or outside it (container). */
export interface ShapeConstraint {
  kind: 'shape';
  name?: string;
  shape: Shape;
  forbid: 'inside' | 'outside';
}

export type Constraint = LineConstraint | ShapeConstraint;
export const isLine = (c: Constraint): c is LineConstraint => c.kind !== 'shape';

export interface Scenario {
  units?: string;
  pivot: { x: number; y: number };
  angles: { start: number; end: number };
  /** Base outline; null = no outline: the result is the largest shape that fits. */
  outline: Shape | null;
  features: Feature[];
  constraints: Constraint[];
  /** Arc discretisation tolerance (mm). */
  tolerance?: number;
  /** Minimum gap (mm) the piece must keep to every constraint during the whole rotation. 0/absent = none. */
  clearance?: number;
  /** Radius (mm) used to round the convex corners of the result. 0/absent = sharp corners. */
  cornerRadius?: number;
  /** Radius (mm) of the corners of the available area, i.e. the free space the constraints leave
   *  (e.g. the inner corners of a housing). 0/absent = sharp. */
  freeRadius?: number;
}

export const DEFAULT_TOL = 0.001;
const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

/** Error text for a line with two equal points; the UI replaces it with a translated version. */
let samePointsMsg = (n: string) => `Constraint "${n}" has both points equal`;
export function setGeometryMessages(m: { samePoints: (n: string) => string }) { samePointsMsg = m.samePoints; }

// ---------- Discretisation ----------

export type Mode = 'inner' | 'outer';

function segmentsFor(r: number, sweep: number, tol: number): number {
  if (r <= tol) return Math.max(1, Math.ceil(sweep / (Math.PI / 4)));
  const step = 2 * Math.acos(Math.max(-1, 1 - tol / r));
  return Math.min(4096, Math.max(4, Math.ceil(sweep / step)));
}

/**
 * Points of an arc (centre c, radius r, from angle a0 with signed sweep), EXCLUDING the start point and
 * INCLUDING the end point. `circumscribe` = tangent polyline outside the circle; otherwise chords.
 */
function arcTail(c: Pair, r: number, a0: number, sweep: number, tol: number, circumscribe: boolean): Pair[] {
  const n = segmentsFor(r, Math.abs(sweep), tol);
  const step = sweep / n;
  const pts: Pair[] = [];
  if (circumscribe && r > 0) {
    const R = r / Math.cos(step / 2);
    for (let i = 0; i < n; i++) { const a = a0 + (i + 0.5) * step; pts.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]); }
  } else {
    for (let i = 1; i < n; i++) { const a = a0 + i * step; pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
  }
  const a1 = a0 + sweep;
  pts.push([c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)]);
  return pts;
}

/** Full circle as a polygon: inscribed ('inner') or circumscribed ('outer'). */
export function circleRing(c: Pair, r: number, tol: number, mode: Mode): Pair[] {
  const n = segmentsFor(r, TAU, tol);
  const step = TAU / n;
  const R = mode === 'outer' ? r / Math.cos(step / 2) : r;
  const pts: Pair[] = [];
  for (let i = 0; i < n; i++) { const a = i * step; pts.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]); }
  return pts;
}

function transform(pts: Pair[], cx: number, cy: number, angleDeg: number): Pair[] {
  const c = Math.cos(angleDeg * DEG), s = Math.sin(angleDeg * DEG);
  return pts.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

/**
 * Converts a shape into a closed CCW ring. mode 'inner' never covers more than the true shape,
 * 'outer' always covers it.
 */
export function shapeToRing(sh: Shape, tol = DEFAULT_TOL, mode: Mode = 'inner'): Ring {
  let ring: Pair[];
  switch (sh.type) {
    case 'circle':
      ring = circleRing([sh.cx, sh.cy], sh.r, tol, mode);
      break;
    case 'rect': {
      const w = sh.w / 2, h = sh.h / 2;
      ring = transform([[-w, -h], [w, -h], [w, h], [-w, h]], sh.cx, sh.cy, sh.angle ?? 0);
      break;
    }
    case 'roundrect': {
      const w = sh.w / 2, h = sh.h / 2;
      const r = Math.max(0, Math.min(sh.r, w, h));
      const local: Pair[] = [];
      const corners: [number, number, number][] = [
        [w - r, -h + r, -Math.PI / 2], [w - r, h - r, 0], [-w + r, h - r, Math.PI / 2], [-w + r, -h + r, Math.PI],
      ];
      for (const [x, y, a] of corners) {
        if (r > 0) {
          local.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
          local.push(...arcTail([x, y], r, a, Math.PI / 2, tol, mode === 'outer')); // corners are convex
        } else local.push([x, y]);
      }
      ring = transform(local, sh.cx, sh.cy, sh.angle ?? 0);
      break;
    }
    case 'polygon':
      ring = bulgedPoints(sh.points, sh.bulges, tol, mode);
      break;
  }
  if (ringArea(ring) < 0) ring.reverse();
  return close(ring);
}

/** Discretises a closed contour of vertices with bulges (straight segments or arcs). */
export function bulgedPoints(pts: Pair[], bulges: number[] | undefined, tol: number, mode: Mode = 'inner'): Pair[] {
  const n = pts.length;
  // orientation of the contour (+1 CCW), to know which arcs are convex
  let orient = 1;
  if (bulges?.some((b) => b)) {
    const coarse: Pair[] = [];
    for (let i = 0; i < n; i++) {
      coarse.push(pts[i]);
      const arc = bulges[i] ? bulgeArc(pts[i], pts[(i + 1) % n], bulges[i]) : null;
      if (arc) coarse.push(...arcTail(arc.c, arc.r, arc.a0, arc.sweep, arc.r / 50 + 1e-9, false).slice(0, -1));
    }
    orient = Math.sign(ringArea(coarse)) || 1;
  }
  const out: Pair[] = [];
  for (let i = 0; i < n; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % n];
    out.push([p1[0], p1[1]]);
    const b = bulges?.[i] ?? 0;
    if (!b) continue;
    const arc = bulgeArc(p1, p2, b);
    if (!arc) continue;
    const convex = Math.sign(arc.sweep) === orient;
    out.push(...arcTail(arc.c, arc.r, arc.a0, arc.sweep, tol, convex === (mode === 'outer')).slice(0, -1));
  }
  return out;
}

/** Arc defined by two points and a bulge. */
export function bulgeArc(p1: Pair, p2: Pair, b: number): { c: Pair; r: number; a0: number; sweep: number } | null {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
  const d = Math.hypot(dx, dy);
  if (d === 0 || b === 0) return null;
  const nx = -dy / d, ny = dx / d; // left normal
  const h = (d / 2) * (1 - b * b) / (2 * b);
  const c: Pair = [(p1[0] + p2[0]) / 2 + nx * h, (p1[1] + p2[1]) / 2 + ny * h];
  const r = Math.hypot(p1[0] - c[0], p1[1] - c[1]);
  return { c, r, a0: Math.atan2(p1[1] - c[1], p1[0] - c[0]), sweep: 4 * Math.atan(b) };
}

function close(r: Pair[]): Ring {
  if (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) r.push([r[0][0], r[0][1]]);
  return r;
}

export function ringArea(r: Pair[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function area(g: MultiPolygon): number {
  let a = 0;
  for (const poly of g) poly.forEach((ring, i) => (a += i === 0 ? Math.abs(ringArea(ring)) : -Math.abs(ringArea(ring))));
  return a;
}

/** Rotates points θ degrees about the pivot. */
export function rotatePts(pts: Pair[], pivot: Pair, deg: number): Pair[] {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return pts.map(([x, y]) => {
    const dx = x - pivot[0], dy = y - pivot[1];
    return [pivot[0] + dx * c - dy * s, pivot[1] + dx * s + dy * c];
  });
}

// ---------- Line constraints ----------

/** Unit normal pointing into the forbidden zone, and c such that forbidden ⇔ n·x > c. */
export function constraintHalfPlane(c: LineConstraint): { n: Pair; c: number } {
  const dx = c.p2[0] - c.p1[0], dy = c.p2[1] - c.p1[1];
  const L = Math.hypot(dx, dy);
  if (L === 0) throw new Error(samePointsMsg(c.name ?? ''));
  let n: Pair = [-dy / L, dx / L]; // left normal
  if (c.side === 'right') n = [-n[0], -n[1]];
  return { n, c: n[0] * c.p1[0] + n[1] * c.p1[1] };
}

/** Clips a convex polygon with the half-plane a·x + b·y ≤ k (Sutherland–Hodgman). */
export function clipConvex(poly: Pair[], a: number, b: number, k: number): Pair[] {
  const out: Pair[] = [];
  const f = (p: Pair) => a * p[0] + b * p[1] - k;
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    const fp = f(P), fq = f(Q);
    if (fp <= 0) out.push(P);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
    }
  }
  return out;
}

/**
 * Allowed region (in the piece frame, as drawn at 0°) for a line constraint: the points q that never
 * enter the forbidden half-plane while the piece rotates θ∈[start,end] about the pivot. It is the
 * intersection of the half-planes rotated by R(−θ); exact except for the arc, which uses inscribed chords.
 */
export function allowedRegion(
  con: LineConstraint, pivot: Pair, startDeg: number, endDeg: number, bound: number, tol = DEFAULT_TOL,
): Pair[] {
  const { n, c } = constraintHalfPlane(con);
  const d = c - (n[0] * pivot[0] + n[1] * pivot[1]); // signed distance from pivot to the line
  const alpha = Math.atan2(n[1], n[0]);
  const t0 = Math.min(startDeg, endDeg) * DEG, t1 = Math.max(startDeg, endDeg) * DEG;
  const S = t1 - t0;
  const bA = alpha - t1; // rotated normals sweep [bA, bA + S]
  const m = (b: number): Pair => [Math.cos(b), Math.sin(b)];

  const hp: [number, number, number][] = []; // half-planes m·r ≤ k relative to the pivot
  if (d <= 0) {
    if (S >= Math.PI - 1e-12) return []; // pivot in the forbidden zone and rotation ≥ 180°
    for (const b of [bA, bA + S]) hp.push([...m(b), d]);
  } else {
    const full = S >= TAU - 1e-12;
    const sweep = full ? TAU : S;
    if (!full) for (const b of [bA, bA + S]) hp.push([...m(b), d]);
    if (sweep > 0) {
      const nSeg = segmentsFor(d, sweep, tol);
      for (let i = 0; i < nSeg; i++) {
        const b0 = bA + (sweep * i) / nSeg, b1 = bA + (sweep * (i + 1)) / nSeg;
        hp.push([...m((b0 + b1) / 2), d * Math.cos((b1 - b0) / 2)]); // chord between d·m(b0) and d·m(b1)
      }
    }
  }
  let poly: Pair[] = [[-bound, -bound], [bound, -bound], [bound, bound], [-bound, bound]];
  for (const [a, b, k] of hp) {
    poly = clipConvex(poly, a, b, k);
    if (poly.length < 3) return [];
  }
  return close(poly.map(([x, y]) => [x + pivot[0], y + pivot[1]] as Pair));
}

// ---------- Shape constraints: swept regions ----------

const polar = (p: Pair, P: Pair) => ({ r: Math.hypot(p[0] - P[0], p[1] - P[1]), a: Math.atan2(p[1] - P[1], p[0] - P[0]) });

/** Annulus (outer circumscribed, inner hole inscribed) or disc, as a polygon. Over-approximates. */
function annulusOuter(P: Pair, rin: number, rout: number, tol: number): Polygon {
  const poly: Polygon = [close(circleRing(P, rout, tol, 'outer'))];
  if (rin > tol) poly.push(close(circleRing(P, rin, tol, 'inner').reverse()));
  return poly;
}

/**
 * Region swept by segment n→x rotating CCW by phi about P, where the distance to P grows
 * monotonically from n to x. Over-approximated (outer arc circumscribed, inner arc inscribed).
 */
function monotoneSegSweep(nP: Pair, xP: Pair, P: Pair, phi: number, tol: number): Polygon | null {
  const N = polar(nP, P), X = polar(xP, P);
  if (X.r - N.r <= 1e-12 && Math.hypot(xP[0] - nP[0], xP[1] - nP[1]) <= 1e-12) return null;
  if (phi >= TAU - 1e-12) return annulusOuter(P, N.r, X.r, tol);
  const ring: Pair[] = [nP, xP];
  ring.push(...arcTail(P, X.r, X.a, phi, tol, true)); // ends at R(phi)x
  const nEnd: Pair = [P[0] + N.r * Math.cos(N.a + phi), P[1] + N.r * Math.sin(N.a + phi)];
  ring.push(nEnd);
  if (N.r > 1e-12) ring.push(...arcTail(P, N.r, N.a + phi, -phi, tol, false).slice(0, -1)); // back to n (chords)
  return [close(ring)];
}

/** Region swept by a segment rotating CCW by phi about P (split at the foot of the perpendicular). */
function segSweep(a: Pair, b: Pair, P: Pair, phi: number, tol: number): Polygon[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  if (L2 === 0) return [];
  const t = ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / L2;
  const out: Polygon[] = [];
  const add = (n: Pair, x: Pair) => { const p = monotoneSegSweep(n, x, P, phi, tol); if (p) out.push(p); };
  if (t > 0 && t < 1) {
    const f: Pair = [a[0] + t * dx, a[1] + t * dy];
    add(f, a); add(f, b);
  } else {
    const ra = Math.hypot(a[0] - P[0], a[1] - P[1]), rb = Math.hypot(b[0] - P[0], b[1] - P[1]);
    if (ra <= rb) add(a, b); else add(b, a);
  }
  return out;
}

/** Union of the regions swept by every edge of a ring rotating CCW by phi. */
function edgeSweeps(ring: Ring, P: Pair, phi: number, tol: number): Polygon[] {
  const out: Polygon[] = [];
  for (let i = 0; i + 1 < ring.length; i++) out.push(...segSweep(ring[i], ring[i + 1], P, phi, tol));
  return out;
}

/** Fan wedge from P covering angles [a0, a0+span] out to a large radius L. */
function wedge(P: Pair, a0: number, span: number, L: number): Ring {
  if (span >= TAU - 1e-12) return close([[P[0] - L, P[1] - L], [P[0] + L, P[1] - L], [P[0] + L, P[1] + L], [P[0] - L, P[1] + L]]);
  const n = Math.max(1, Math.ceil(span / (Math.PI / 4)));
  const R = L / Math.cos(span / n / 2);
  const pts: Pair[] = [P];
  for (let i = 0; i <= n; i++) { const a = a0 + (span * i) / n; pts.push([P[0] + R * Math.cos(a), P[1] + R * Math.sin(a)]); }
  return close(pts);
}

const safeUnion = (polys: Polygon[]): MultiPolygon => pc.union(polys);

/**
 * For a shape constraint, the forbidden region in the piece frame (inside = obstacle) or the allowed
 * region (outside = container), considering the whole rotation. The environment moves by R(−θ),
 * i.e. it starts at R(−t1) and sweeps CCW by phi = t1 − t0.
 */
export function shapeConstraintRegion(con: ShapeConstraint, P: Pair, startDeg: number, endDeg: number, bound: number, tol = DEFAULT_TOL):
  { forbidden?: MultiPolygon; allowed?: MultiPolygon } {
  const t0 = Math.min(startDeg, endDeg), t1 = Math.max(startDeg, endDeg);
  const phi = Math.min(TAU, (t1 - t0) * DEG);
  const sh = con.shape;
  if (sh.type === 'circle') {
    const [c0] = rotatePts([[sh.cx, sh.cy]], P, -t1), [c1] = rotatePts([[sh.cx, sh.cy]], P, -t0);
    const { r: R, a } = polar(c0, P);
    if (con.forbid === 'inside') {
      // union of the end discs and the annular sector traced by the centre
      const rin = Math.max(0, R - sh.r), rout = R + sh.r;
      let sector: Polygon;
      if (phi >= TAU - 1e-12) sector = annulusOuter(P, rin, rout, tol);
      else {
        const ring: Pair[] = [[P[0] + rout * Math.cos(a), P[1] + rout * Math.sin(a)]];
        ring.push(...arcTail(P, rout, a, phi, tol, true));
        if (rin > 1e-12) {
          ring.push([P[0] + rin * Math.cos(a + phi), P[1] + rin * Math.sin(a + phi)]);
          ring.push(...arcTail(P, rin, a + phi, -phi, tol, false).slice(0, -1));
          ring.push([P[0] + rin * Math.cos(a), P[1] + rin * Math.sin(a)]);
        } else ring.push(P);
        sector = [close(ring)];
      }
      return { forbidden: safeUnion([[close(circleRing(c0, sh.r, tol, 'outer'))], [close(circleRing(c1, sh.r, tol, 'outer'))], sector]) };
    }
    // container: max distance from q to the arc of centres ≤ r
    const both = pc.intersection([close(circleRing(c0, sh.r, tol, 'inner'))], [close(circleRing(c1, sh.r, tol, 'inner'))]);
    let bad: MultiPolygon = [[wedge(P, a + Math.PI, phi, bound)]];
    if (sh.r - R > tol) bad = pc.difference(bad, [close(circleRing(P, sh.r - R, tol, 'inner'))]);
    return { allowed: both.length ? pc.difference(both, bad) : [] };
  }
  if (con.forbid === 'inside') {
    const F = shapeToRing(sh, tol, 'outer');
    const F0 = rotatePts(F, P, -t1) as Ring, F1 = rotatePts(F, P, -t0) as Ring;
    return { forbidden: safeUnion([[F0], [F1], ...edgeSweeps(F0, P, phi, tol)]) };
  }
  const F = shapeToRing(sh, tol, 'inner');
  const F0 = rotatePts(F, P, -t1) as Ring, F1 = rotatePts(F, P, -t0) as Ring;
  const both = pc.intersection([F0], [F1]);
  if (!both.length) return { allowed: [] };
  const sw = edgeSweeps(F0, P, phi, tol);
  return { allowed: sw.length ? pc.difference(both, pc.union(sw)) : both };
}

// ---------- Full computation ----------

export interface FeatureStatus {
  name: string;
  ring: Ring;
  cut: boolean;
  removedArea: number;
  /** Names of the constraints that cut the feature ('\u0000outline' if it already sticks out of the base outline). */
  cutBy: string[];
}

export interface ConstraintRegion {
  name: string;
  /** Allowed region (lines and "forbidden outside" shapes). Empty = nothing allowed. */
  allowed?: MultiPolygon;
  /** Forbidden swept region ("forbidden inside" shapes). */
  forbidden?: MultiPolygon;
}

export interface Result {
  /** Base outline ring (for no outline: a large box around the pivot). */
  outline: Ring;
  /** True when there is no base outline. */
  noOutline: boolean;
  /** No outline and the result reaches the working box: constraints do not enclose the piece. */
  unbounded: boolean;
  regions: ConstraintRegion[];
  shape: MultiPolygon;
  /** Part of the original outline that must be removed. */
  removed: MultiPolygon;
  originalArea: number;
  shapeArea: number;
  features: FeatureStatus[];
  bound: number;
  /** Material that the rounding of the available area adds to the environment (world frame, piece at 0°). */
  freeCorners: MultiPolygon;
  /** Band of the free space reserved for the clearance (world frame), for display. */
  clearanceBand: MultiPolygon;
}

const CUT_EPS = 1e-6; // mm²

/**
 * Whether a removed part of a feature is a real cut and not just a tangency artefact: features are
 * over-approximated and allowed regions under-approximated by up to `tol`, so a feature that only touches
 * the boundary would show a sliver about 2·tol thick. It is a cut if it is clearly larger than that.
 */
function isRealCut(removed: MultiPolygon, removedArea: number | undefined, tol: number): boolean {
  const a = removedArea ?? area(removed);
  if (a <= CUT_EPS) return false;
  if (a > 0.01) return true;
  // thickness of each sliver: 2 · area / perimeter (≈ the width of a thin strip)
  for (const poly of removed) {
    const outer = poly[0];
    let per = 0;
    for (let i = 0; i + 1 < outer.length; i++) per += Math.hypot(outer[i + 1][0] - outer[i][0], outer[i + 1][1] - outer[i][1]);
    const pa = area([poly]);
    if (per > 0 && (2 * pa) / per > 3 * tol) return true;
  }
  return false;
}

export function sceneBound(s: Scenario): number {
  let m = 1;
  const add = (x: number, y: number) => (m = Math.max(m, Math.abs(x), Math.abs(y)));
  const addShape = (sh: Shape) => shapeToRing(sh, 0.5).forEach(([x, y]) => add(x, y));
  if (s.outline) addShape(s.outline);
  s.features.forEach(addShape);
  s.constraints.forEach((c) => { if (isLine(c)) { add(...c.p1); add(...c.p2); } else addShape(c.shape); });
  add(s.pivot.x, s.pivot.y);
  return m * 10 + 1000;
}

/**
 * The same constraint with its forbidden zone grown by the clearance d (lines move towards the allowed side,
 * obstacles grow, containers shrink). Returns null when a container shrinks to nothing (nothing allowed).
 * Polygons are offset numerically (round joins), a little more than d to stay on the safe side.
 */
export function withClearance(c: Constraint, d: number, tol = DEFAULT_TOL): Constraint | null {
  if (!(d > 0)) return c;
  if (isLine(c)) {
    const { n } = constraintHalfPlane(c);
    return { ...c, p1: [c.p1[0] - n[0] * d, c.p1[1] - n[1] * d], p2: [c.p2[0] - n[0] * d, c.p2[1] - n[1] * d] };
  }
  const sh = c.shape;
  const grow = c.forbid === 'inside';
  const shape = (x: Shape): Constraint => ({ ...c, shape: x });
  switch (sh.type) {
    case 'circle': {
      const r = grow ? sh.r + d : sh.r - d;
      return r > 0 ? shape({ ...sh, r }) : null;
    }
    case 'rect':
    case 'roundrect': {
      const r0 = sh.type === 'roundrect' ? Math.max(0, Math.min(sh.r, sh.w / 2, sh.h / 2)) : 0;
      if (grow) return shape({ type: 'roundrect', cx: sh.cx, cy: sh.cy, w: sh.w + 2 * d, h: sh.h + 2 * d, r: r0 + d, angle: sh.angle });
      const w = sh.w - 2 * d, h = sh.h - 2 * d;
      if (w <= 0 || h <= 0) return null;
      const r = Math.max(0, r0 - d);
      return shape(r > 0 ? { type: 'roundrect', cx: sh.cx, cy: sh.cy, w, h, r, angle: sh.angle } : { type: 'rect', cx: sh.cx, cy: sh.cy, w, h, angle: sh.angle });
    }
    case 'polygon': {
      const ring = shapeToRing(sh, tol, grow ? 'outer' : 'inner');
      const off = pc.offset([[ring]], grow ? d + tol : -(d + tol), tol);
      if (!off.length) return null;
      // keep the largest piece (a container/obstacle is a single closed outline)
      let best = off[0], ba = 0;
      for (const poly of off) { const a = Math.abs(ringArea(poly[0])); if (a > ba) { ba = a; best = poly; } }
      return shape({ type: 'polygon', points: best[0].slice(0, -1) });
    }
  }
}

export function constraintRegion(c0: Constraint, i: number, s: Scenario, bound: number): ConstraintRegion {
  const tol = s.tolerance ?? DEFAULT_TOL;
  const pivot: Pair = [s.pivot.x, s.pivot.y];
  const name = c0.name || `R${i + 1}`;
  const c = withClearance(c0, s.clearance ?? 0, tol);
  if (!c) return { name, allowed: [] };
  if (isLine(c)) {
    const ring = allowedRegion(c, pivot, s.angles.start, s.angles.end, bound, tol);
    return { name, allowed: ring.length ? [[ring]] : [] };
  }
  return { name, ...shapeConstraintRegion(c, pivot, s.angles.start, s.angles.end, bound, tol) };
}

export function compute(s: Scenario): Result {
  const tol = s.tolerance ?? DEFAULT_TOL;
  const bound = sceneBound(s);
  const P: Pair = [s.pivot.x, s.pivot.y];
  const B = bound / 4; // working box when there is no outline
  const outline: Ring = s.outline ? shapeToRing(s.outline, tol, 'inner')
    : close([[P[0] - B, P[1] - B], [P[0] + B, P[1] - B], [P[0] + B, P[1] + B], [P[0] - B, P[1] + B]]);
  const regions = s.constraints.map((c, i) => constraintRegion(c, i, s, bound));
  let shape: MultiPolygon = [[outline]];
  for (const r of regions) {
    if (!shape.length) break;
    if (r.allowed) shape = r.allowed.length ? pc.intersection(shape, r.allowed) : [];
    if (r.forbidden?.length) shape = pc.difference(shape, r.forbidden);
  }
  // Rounded available area: the free space left by ALL the constraints together, with its convex corners
  // rounded (opening), swept as one container. Its corners involve several constraints, so this cannot be
  // done per constraint. The per-constraint result is kept and intersected (the rounded space is smaller).
  const fr = s.freeRadius ?? 0;
  const clr = s.clearance ?? 0;
  let freeCorners: MultiPolygon = [];
  let clearanceBand: MultiPolygon = [];
  let freeR: MultiPolygon | null = null;
  let freeAllowed: MultiPolygon | null = null;
  if (fr > 0 && s.constraints.length && shape.length) {
    const free = freeSpace(s, bound / 2, tol);
    const rounded = roundFree(free, fr, bound, tol);
    const Lb = bound / 2 * 0.999; // leave out the rounded corners of the working box
    // keep real fillets only: no pieces at the working box, no slivers from discretisation
    const thick = (poly: Polygon) => {
      const a = area([poly]); let per = 0; const o = poly[0];
      for (let i = 0; i + 1 < o.length; i++) per += Math.hypot(o[i + 1][0] - o[i][0], o[i + 1][1] - o[i][1]);
      return a > 1e-6 && per > 0 && (2 * a) / per > tol;
    };
    freeCorners = pc.difference(free, rounded).filter((poly) => thick(poly) && !poly[0].some(([x, y]) => Math.abs(x - P[0]) > Lb || Math.abs(y - P[1]) > Lb));
    freeR = rounded;
    const G = clr > 0 && rounded.length ? pc.offset(rounded, -(clr + tol), tol) : rounded;
    freeAllowed = containerSweep(G, P, s.angles.start, s.angles.end, tol);
    shape = freeAllowed.length ? pc.intersection(shape, freeAllowed) : [];
  }
  // Corner rounding: morphological opening (shrink by r, grow by r). It rounds every convex corner with
  // radius r and only removes material; concave corners stay sharp, since filling them would enter a
  // forbidden zone. The final intersection keeps the result inside the unrounded shape despite the
  // discretisation of the offsets.
  const rr = s.cornerRadius ?? 0;
  const sharp = shape;
  if (rr > 0 && shape.length) shape = pc.intersection(pc.offset(pc.offset(shape, -rr, tol), rr, tol), sharp);
  if (clr > 0 && s.constraints.length) {
    const F = freeR ?? freeSpace(s, bound / 2, tol);
    const Lc = bound / 2 - 2 * clr - 1; // drop the band along the working box
    const inner: Ring = close([[P[0] - Lc, P[1] - Lc], [P[0] + Lc, P[1] - Lc], [P[0] + Lc, P[1] + Lc], [P[0] - Lc, P[1] + Lc]]);
    clearanceBand = F.length ? pc.intersection(pc.difference(F, pc.offset(F, -clr, Math.max(tol, clr / 2000))), [[inner]]) : [];
  }
  const features: FeatureStatus[] = s.features.map((f, i) => {
    const ring = shapeToRing(f, tol, 'outer');
    const removedMP = shape.length ? pc.difference([ring], shape) : [[ring]];
    const removed = area(removedMP);
    const cut = isRealCut(removedMP, removed, tol);
    const cutBy: string[] = [];
    if (cut) {
      if (s.outline && isRealCut(pc.difference([ring], [outline]), undefined, tol)) cutBy.push('\u0000outline');
      for (const r of regions) {
        const parts: MultiPolygon = [];
        if (r.allowed) parts.push(...(r.allowed.length ? pc.difference([ring], r.allowed) : [[ring]]));
        if (r.forbidden?.length) parts.push(...pc.intersection([ring], r.forbidden));
        if (isRealCut(parts, undefined, tol)) cutBy.push(r.name);
      }
      if (freeAllowed && isRealCut(pc.difference([ring], freeAllowed), undefined, tol) && !cutBy.length) cutBy.push('\u0000freeRounding');
      if (shape !== sharp && isRealCut(pc.intersection([ring], pc.difference(sharp, shape)), undefined, tol)) cutBy.push('\u0000rounding');
    }
    return { name: f.name || `F${i + 1}`, ring, cut, removedArea: removed, cutBy };
  });
  const removed = !s.outline ? [] : shape.length ? pc.difference([outline], shape) : [[outline]];
  const unbounded = !s.outline && shape.some((poly) => poly[0].some(([x, y]) => Math.abs(x - P[0]) > B * 0.999 || Math.abs(y - P[1]) > B * 0.999));
  return {
    outline, noOutline: !s.outline, unbounded, regions, shape, removed, bound, features,
    originalArea: s.outline ? Math.abs(ringArea(outline)) : 0,
    shapeArea: area(shape), freeCorners, clearanceBand,
  };
}

/** Free space left by all the constraints (world frame), inside a square of half-size L around the pivot. */
export function freeSpace(s: Scenario, L: number, tol = DEFAULT_TOL): MultiPolygon {
  const [px, py] = [s.pivot.x, s.pivot.y];
  const box: Pair[] = [[px - L, py - L], [px + L, py - L], [px + L, py + L], [px - L, py + L]];
  let free: MultiPolygon = [[close(box.slice())]];
  for (const c of s.constraints) {
    if (!free.length) break;
    if (isLine(c)) {
      const { n, c: k } = constraintHalfPlane(c);
      const half = clipConvex(box, n[0], n[1], k);
      free = half.length >= 3 ? pc.intersection(free, [[close(half)]]) : [];
    } else if (c.forbid === 'inside') free = pc.difference(free, [[shapeToRing(c.shape, tol, 'outer')]]);
    else free = pc.intersection(free, [[shapeToRing(c.shape, tol, 'inner')]]);
  }
  return free;
}

/**
 * Free space with its corners rounded with radius r. Each boundary ring is opened on its own (an outer
 * ring as the region it encloses, a hole as the plane minus the obstacle) and the results are intersected.
 * A plain opening of the whole free space would also fill every gap narrower than 2r between two separate
 * boundaries (an inner pin near a wall gets a cusp under it and a bump on the wall), which is not a rounded
 * corner. Corners formed where two constraints meet are on one ring, so they are still rounded.
 */
export function roundFree(free: MultiPolygon, r: number, bound: number, tol = DEFAULT_TOL): MultiPolygon {
  if (!free.length) return [];
  const open = (g: MultiPolygon) => pc.offset(pc.offset(g, -r, tol), r, tol);
  let xs: number[] = [], ys: number[] = [];
  for (const poly of free) for (const [x, y] of poly[0]) { xs.push(x); ys.push(y); }
  const m = 2 * r + bound; // a box well beyond the free space, so its own corners stay far away
  const box: Ring = close([[Math.min(...xs) - m, Math.min(...ys) - m], [Math.max(...xs) + m, Math.min(...ys) - m],
    [Math.max(...xs) + m, Math.max(...ys) + m], [Math.min(...xs) - m, Math.max(...ys) + m]]);
  xs = ys = [];
  let fills: MultiPolygon = [];
  for (const poly of free) poly.forEach((ring, i) => {
    const region: MultiPolygon = i === 0 ? [[ring]] : [[box, ring]];
    const f = pc.difference(region, open(region));
    if (f.length) fills = fills.length ? pc.union([...fills, ...f]) : f;
  });
  return fills.length ? pc.difference(free, fills) : free;
}

/**
 * Points of the piece frame that stay inside region G (world frame, any number of rings and holes) for
 * every angle of the range: both end positions contain them and no boundary edge sweeps over them.
 */
export function containerSweep(G: MultiPolygon, P: Pair, startDeg: number, endDeg: number, tol = DEFAULT_TOL): MultiPolygon {
  if (!G.length) return [];
  const t0 = Math.min(startDeg, endDeg), t1 = Math.max(startDeg, endDeg);
  const phi = Math.min(TAU, (t1 - t0) * DEG);
  const rot = (g: MultiPolygon, a: number): MultiPolygon => g.map((poly) => poly.map((r) => rotatePts(r, P, a) as Ring));
  const G0 = rot(G, -t1);
  const both = phi > 0 ? pc.intersection(G0, rot(G, -t0)) : G0;
  if (!both.length || phi === 0) return both;
  const sw: Polygon[] = [];
  for (const poly of G0) for (const ring of poly) sw.push(...edgeSweeps(ring, P, phi, tol));
  return sw.length ? pc.difference(both, pc.union(sw)) : both;
}
