// Polygon booleans on MultiPolygon ([[outer, ...holes], ...]) using Clipper2 (robust, integer-based).
import { booleanOpDWithPolyTree, inflatePathsD, JoinType, EndType, ClipType, FillRule, PolyTreeD, type PathsD, type PolyPathD } from 'clipper2-ts';
import type { Pair, Ring, MultiPolygon, Polygon } from 'polygon-clipping';

const PRECISION = 6; // 1e-6 mm

function signedArea(r: Pair[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
}

type Geom = MultiPolygon | Polygon[] | Polygon;
const norm = (g: Geom): MultiPolygon => (g.length && typeof (g as any)[0]?.[0]?.[0] === 'number' ? [g as Polygon] : (g as MultiPolygon));

function toPaths(g: Geom): PathsD {
  const out: PathsD = [];
  for (const poly of norm(g)) poly.forEach((ring, i) => {
    let pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring.slice();
    if (pts.length < 3) return;
    const ccw = signedArea(pts) > 0;
    if ((i === 0) !== ccw) pts = pts.reverse(); // outer CCW, holes CW
    out.push(pts.map(([x, y]) => ({ x, y })));
  });
  return out;
}

function fromTree(tree: PolyTreeD): MultiPolygon {
  const out: MultiPolygon = [];
  const ring = (p: PolyPathD): Ring => { const r = p.poly!.map((q) => [q.x, q.y] as Pair); r.push([r[0][0], r[0][1]]); return r; };
  const visitOuter = (node: PolyPathD) => {
    const poly: Polygon = [ring(node)];
    for (let i = 0; i < node.count; i++) {
      const hole = node.child(i);
      poly.push(ring(hole));
      for (let j = 0; j < hole.count; j++) visitOuter(hole.child(j));
    }
    out.push(poly);
  };
  for (let i = 0; i < tree.count; i++) visitOuter(tree.child(i));
  return out;
}

function op(type: ClipType, a: Geom, b: Geom | null): MultiPolygon {
  const tree = new PolyTreeD();
  booleanOpDWithPolyTree(type, toPaths(a), b ? toPaths(b) : null, tree, FillRule.NonZero, PRECISION);
  return fromTree(tree);
}

export const intersection = (a: Geom, b: Geom) => op(ClipType.Intersection, a, b);
export const difference = (a: Geom, b: Geom) => op(ClipType.Difference, a, b);
/** Union of any number of polygons (overlaps allowed). */
export function union(polys: Polygon[] | MultiPolygon): MultiPolygon {
  // divide and conquer: much faster than one big union of many overlapping polygons
  if (polys.length <= 8) return polys.length ? op(ClipType.Union, polys, null) : [];
  const mid = polys.length >> 1;
  return op(ClipType.Union, union(polys.slice(0, mid)), union(polys.slice(mid)));
}

/**
 * Offsets a region by delta (> 0 grows, < 0 shrinks) with round joins. Clipper puts the points of the
 * round joins ON the arcs (chords), so a grown region may fall short by up to arcTol and a shrunk one
 * may keep up to arcTol too much: callers add the tolerance on the safe side.
 */
export function offset(g: Geom, delta: number, arcTol: number): MultiPolygon {
  if (!norm(g).length) return [];
  const p = inflatePathsD(toPaths(g), delta, JoinType.Round, EndType.Polygon, 2, PRECISION, Math.max(arcTol, 1e-5));
  if (!p.length) return [];
  const tree = new PolyTreeD();
  booleanOpDWithPolyTree(ClipType.Union, p, null, tree, FillRule.NonZero, PRECISION);
  return fromTree(tree);
}
