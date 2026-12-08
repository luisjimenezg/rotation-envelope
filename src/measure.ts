// Mediciones: distancias mínimas entre contornos y holguras frente a restricciones durante el giro.
import { constraintHalfPlane, isLine, shapeToRing, rotatePts, type LineConstraint, type Pair, type Ring, type MultiPolygon, type Scenario, type Result } from './geometry';

const DEG = Math.PI / 180;

export interface Closest { d: number; a: Pair; b: Pair }

/** Punto más cercano a p sobre el segmento [a,b]. */
export function closestOnSeg(p: Pair, a: Pair, b: Pair): Pair {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}
const dist = (p: Pair, q: Pair) => Math.hypot(p[0] - q[0], p[1] - q[1]);

function segSeg(p1: Pair, p2: Pair, q1: Pair, q2: Pair): Closest {
  // Si se cruzan, distancia 0.
  const d1x = p2[0] - p1[0], d1y = p2[1] - p1[1], d2x = q2[0] - q1[0], d2y = q2[1] - q1[1];
  const den = d1x * d2y - d1y * d2x;
  if (den !== 0) {
    const t = ((q1[0] - p1[0]) * d2y - (q1[1] - p1[1]) * d2x) / den;
    const u = ((q1[0] - p1[0]) * d1y - (q1[1] - p1[1]) * d1x) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { const x: Pair = [p1[0] + t * d1x, p1[1] + t * d1y]; return { d: 0, a: x, b: x }; }
  }
  let best: Closest = { d: Infinity, a: p1, b: p1 };
  const tryPt = (a: Pair, b: Pair) => { const d = dist(a, b); if (d < best.d) best = { d, a, b }; };
  tryPt(p1, closestOnSeg(p1, q1, q2));
  tryPt(p2, closestOnSeg(p2, q1, q2));
  tryPt(closestOnSeg(q1, p1, p2), q1);
  tryPt(closestOnSeg(q2, p1, p2), q2);
  return best;
}

/** Distancia mínima entre dos polilíneas cerradas (anillos), con poda por cajas. */
export function ringDistance(r1: Ring, r2: Ring): Closest {
  let best: Closest = { d: Infinity, a: r1[0], b: r2[0] };
  // cajas de los segmentos de r2 agrupados en bloques para podar rápido
  const B = 16;
  const blocks: { x0: number; y0: number; x1: number; y1: number; i0: number; i1: number }[] = [];
  for (let i = 0; i < r2.length - 1; i += B) {
    const i1 = Math.min(r2.length - 1, i + B);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = i; j <= i1; j++) { x0 = Math.min(x0, r2[j][0]); y0 = Math.min(y0, r2[j][1]); x1 = Math.max(x1, r2[j][0]); y1 = Math.max(y1, r2[j][1]); }
    blocks.push({ x0, y0, x1, y1, i0: i, i1 });
  }
  for (let i = 0; i < r1.length - 1; i++) {
    const p1 = r1[i], p2 = r1[i + 1];
    const sx0 = Math.min(p1[0], p2[0]), sx1 = Math.max(p1[0], p2[0]), sy0 = Math.min(p1[1], p2[1]), sy1 = Math.max(p1[1], p2[1]);
    for (const bk of blocks) {
      const gx = Math.max(0, bk.x0 - sx1, sx0 - bk.x1), gy = Math.max(0, bk.y0 - sy1, sy0 - bk.y1);
      if (Math.hypot(gx, gy) >= best.d) continue;
      for (let j = bk.i0; j < bk.i1; j++) {
        const c = segSeg(p1, p2, r2[j], r2[j + 1]);
        if (c.d < best.d) best = c;
      }
    }
  }
  return best;
}

export function multiDistance(r: Ring, g: MultiPolygon): Closest {
  let best: Closest = { d: Infinity, a: r[0], b: r[0] };
  for (const poly of g) for (const ring of poly) { const c = ringDistance(r, ring); if (c.d < best.d) best = c; }
  return best;
}

export interface Clearance {
  /** Holgura mínima (mm) durante todo el giro; negativa si invade. */
  value: number;
  /** Ángulo de giro en el que se da. */
  theta: number;
  /** Punto de la figura (en la pieza a 0°) que más se acerca. */
  point: Pair;
  constraint: string;
}

/**
 * Holgura mínima de un conjunto de puntos de la pieza frente a una restricción durante el giro.
 * Para un punto r (relativo al pivote) la distancia a la recta girando θ es d − (R(−θ)n)·r;
 * se minimiza analíticamente sobre θ en el rango.
 */
export function clearance(ring: Ring, con: LineConstraint, name: string, pivot: Pair, startDeg: number, endDeg: number): Clearance {
  const { n, c } = constraintHalfPlane(con);
  const d = c - (n[0] * pivot[0] + n[1] * pivot[1]);
  const alpha = Math.atan2(n[1], n[0]);
  const t0 = Math.min(startDeg, endDeg) * DEG, t1 = Math.max(startDeg, endDeg) * DEG;
  const bA = alpha - t1, S = t1 - t0;
  let best: Clearance = { value: Infinity, theta: startDeg, point: ring[0], constraint: name };
  for (const q of ring) {
    const rx = q[0] - pivot[0], ry = q[1] - pivot[1];
    const rho = Math.hypot(rx, ry), phi = Math.atan2(ry, rx);
    // β ∈ [bA, bA+S]; máximo de ρ cos(φ − β)
    let k = (phi - bA) % (2 * Math.PI); if (k < 0) k += 2 * Math.PI;
    let th: number, proj: number; // θ = α − β, con β = bA + k ⇒ θ = t1 − k
    if (k <= S) { th = t1 - k; proj = rho; }
    else {
      const pa = rho * Math.cos(phi - bA), pb = rho * Math.cos(phi - (bA + S));
      if (pa >= pb) { th = t1; proj = pa; } else { th = t0; proj = pb; }
    }
    const v = d - proj;
    if (v < best.value) {
      th /= DEG;
      best = { value: v, theta: th, point: q, constraint: name };
    }
  }
  return best;
}

export interface FeatureMeasure {
  name: string;
  /** Distancia mínima de la figura al borde de la forma necesaria. */
  toEdge: Closest | null;
  /** Holgura frente a cada restricción. */
  clearances: Clearance[];
  /** La menor de las holguras. */
  minClearance: Clearance | null;
}

/**
 * Clearance against a shape constraint: distance from the feature to the boundary of the swept forbidden
 * region (obstacle) or of the allowed region (container). The distance to a union is the minimum distance,
 * so this is the minimum over the rotation. The angle is found by sampling.
 */
function shapeClearance(ring: Ring, region: MultiPolygon, envRing: Ring, name: string, pivot: Pair, startDeg: number, endDeg: number, cut: boolean): Clearance {
  if (!region.length) return { value: 0, theta: startDeg, point: ring[0], constraint: name };
  const c = multiDistance(ring, region);
  const N = 720;
  let bestT = startDeg, bestD = Infinity;
  for (let i = 0; i <= N; i++) {
    const th = startDeg + ((endDeg - startDeg) * i) / N;
    const env = rotatePts(envRing, pivot, -th);
    let d = Infinity;
    for (let j = 0; j + 1 < env.length; j++) d = Math.min(d, Math.hypot(...sub(closestOnSeg(c.a, env[j], env[j + 1]), c.a)));
    if (d < bestD) { bestD = d; bestT = th; }
  }
  return { value: cut ? 0 : c.d, theta: bestT, point: c.a, constraint: name };
}
const sub = (p: Pair, q: Pair): [number, number] => [p[0] - q[0], p[1] - q[1]];

export function measureAll(s: Scenario, r: Result): FeatureMeasure[] {
  const pivot: Pair = [s.pivot.x, s.pivot.y];
  const envRings = s.constraints.map((c) => (isLine(c) ? null : shapeToRing(c.shape, 0.01)));
  return r.features.map((f) => {
    const toEdge = r.shape.length ? multiDistance(f.ring, r.shape) : null;
    if (toEdge && f.cut) toEdge.d = 0;
    const clearances = s.constraints.map((c, i) => {
      const reg = r.regions[i];
      const name = reg?.name ?? `R${i + 1}`;
      if (isLine(c)) return clearance(f.ring, c, name, pivot, s.angles.start, s.angles.end);
      const region = reg?.forbidden ?? reg?.allowed ?? [];
      return shapeClearance(f.ring, region, envRings[i]!, name, pivot, s.angles.start, s.angles.end, f.cutBy.includes(name));
    });
    const minClearance = clearances.reduce<Clearance | null>((m, c) => (!m || c.value < m.value ? c : m), null);
    return { name: f.name, toEdge, clearances, minClearance };
  });
}
