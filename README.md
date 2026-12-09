# Rotation envelope

Web app that works out the shape a 2D piece must have to rotate between two angles about a pivot without entering forbidden zones.

## Usage
Open **`envolvente.html`** by double-clicking it (nothing to install). It is the only file you need to use the app, and you can copy it anywhere.

`index.html` is **not** the app: it is the development entry point and does not work when opened directly.

The interface is in English by default; switch to Spanish with the EN/ES selector at the top of the panel (the choice is remembered).

## Development
Requires Node.js.
- `npm install`: install dependencies.
- `npm run dev`: local server with live reload.
- `npm test`: tests.
- `npm run build`: compile and update `envolvente.html`.

## Interface
- Blocks of the left panel can be hidden from their header (remembered).
- Display units mm / in (fields, results, grid, DXF export). JSON files are always in mm.
- Light and dark mode; language EN / ES. All remembered in the browser.
- "? Help" opens `help.html` (user guide, EN/ES), which must sit next to the app file.

## Base outline
The piece starts from a base outline (circle, rectangle, rounded rectangle or polygon) that gets trimmed. Choose **None (largest that fits)** to get instead the largest region that never enters a forbidden zone; the constraints must then enclose it on all sides over the rotation (the app warns when they don't).

## Constraints
Each constraint is either:
- **A line** (infinite), given by two points or by a point and an angle. The forbidden side is left or right, looking along the line.
- **A closed shape** (circle, rectangle, rounded rectangle, polygon with optional arcs, or imported from DXF), with the forbidden zone **inside** it (an obstacle) or **outside** it (a container, e.g. a housing bore).

A forbidden zone must be bounded by a closed curve or by an infinite line, so that "inside/outside" or "left/right" is well defined. Open profiles are not supported yet.

## Finishing: clearance and corner rounding
Both optional, in the "Finishing" section of the editor (JSON: `clearance`, `cornerRadius`, in mm; 0 or absent = off).
- **Clearance to constraints**: the piece keeps at least this gap to every constraint during the whole rotation. Internally each forbidden zone is grown by the clearance: lines move towards the allowed side, obstacles grow (a rectangle becomes a rounded rectangle), containers shrink. Polygons are offset numerically with round joins, slightly more than asked to stay on the safe side. A container that shrinks to nothing leaves no piece.
- **Rounding radius**: rounds every convex corner of the result with that radius (morphological opening: shrink by r, then grow by r). It only removes material, so the piece still respects all constraints. Concave corners stay sharp: rounding them would add material into a forbidden zone. Parts narrower than 2·r disappear. If a feature gets cut by the rounding, it is reported as cut by "corner rounding".

## Rounded available area
Below the constraints, "Available area corner radius" (JSON `freeRadius`, mm) rounds the corners of the free space that the constraints leave together, e.g. the inner corners of a housing or the corner where two walls meet. Each boundary ring of the free space is opened with that radius on its own (an outer ring as the region it encloses, a hole as the plane minus the obstacle) and the results are intersected. A notch narrower than 2·r within one ring is closed, but the gap between two separate rings (an inner pin near a wall) is not: a plain opening of the whole space would put a cusp under the pin and a bump on the wall, which are not rounded corners. The added material is drawn hatched and exported on the CONSTRAINTS layer. The rounded space is then swept as a single container. Clearance, if any, is applied on top.

## How it is computed
For each constraint (forbidden half-plane n·x > c), a point q of the piece is safe if n·(P + R(θ)(q − P)) ≤ c for every θ in the range.
That is equivalent to (R(−θ)n)·(q − P) ≤ d, with d = c − n·P: an intersection of half-planes whose normals sweep an arc.
- If d > 0: the region is bounded by the two end-position lines and an arc of radius d centred on the pivot.
- If d ≤ 0 (pivot inside the forbidden zone): the two end-position lines are enough if the rotation is < 180°; if it is ≥ 180° nothing is left.

The arc is discretised with inscribed chords (default tolerance 0.001 mm), so the result always errs on the safe side.
For closed shapes the environment rotates by −θ in the piece frame:
- **Obstacle (forbidden inside):** the forbidden region is everything the shape sweeps: its start and end positions plus the area swept by each edge. For an edge whose distance to the pivot grows monotonically, that area is bounded exactly by the edge at both ends and by the arcs traced by its two endpoints. Circles are handled analytically (annular sector plus the end discs).
- **Container (forbidden outside):** the allowed region is the shape at the start position ∩ at the end position, minus the area swept by its edges. Circles are handled analytically.

Booleans use Clipper2 (`clipper2-ts`). Arcs are discretised so that forbidden areas are over-approximated and allowed areas under-approximated (tolerance 0.001 mm by default).
The required shape is the base outline intersected with all the allowed regions and minus all the forbidden ones. An internal feature is flagged as cut if the part it loses is thicker than about 3× the tolerance; a feature that only touches the edge (tangent) is reported as OK with 0 mm to the edge.

## Measurements
- **To edge:** minimum distance from each feature to the edge of the required shape (green dimensions in the drawing).
- **Min. clearance:** minimum distance from each feature to any constraint over the whole rotation, computed analytically, with the angle where it happens. Clicking the row jumps the slider to that angle; the dashed purple dimensions show the clearance at the current angle.
- **Manual:** "Measure" button (M key). Snaps to centres, corners, edges and perpendiculars. Measurements stay attached to the piece.

## DXF import
"Import DXF…" button. Reads text (ASCII) DXF files with CIRCLE, LINE, ARC, LWPOLYLINE and 2D POLYLINE, and honours the `$INSUNITS` units (they can be corrected with "mm per unit").
- Loose lines and arcs that touch are joined into closed outlines.
- Circles, rectangles (also rotated) and rounded rectangles are recognised; anything else is imported as a polygon with exact arcs (bulges).
- In the dialog you choose which entity is the outline, which are features and which are constraints (forbidden inside or outside). Text, dimensions, blocks (INSERT), splines and ellipses are ignored, with a warning.
- `ejemplos/pieza.dxf` is a test file.

## DXF export
"Export DXF…" button saves `envelope.dxf` (AutoCAD R12 ASCII, units mm, piece at 0°), which any CAD program reads. Layers:
- `RESULT`: the required shape as closed polylines. The computed polygon is rebuilt into true arcs and straight segments (vertex bulges), so it is a few entities instead of thousands of tiny segments. The rebuilt contour stays within about 2 × the tolerance (0.002 mm by default) of the computed one.
- `FEATURES`, `OUTLINE`: the features and the original base outline, exact.
- `CONSTRAINTS`: lines (drawn as long segments) and constraint shapes, at their position for 0°.
- `PIVOT`: a point and a cross at the pivot.
If the result is not closed (no outline and constraints that do not enclose the piece) the export is refused with a message.

## Publishing (Cloudflare Pages)
The build is a static site: `dist/` holds `index.html` (the app), `help.html`, `help-screenshot.jpg`, `og-image.png`, `favicon.svg` and `LICENSE.txt`. Nothing runs on a server; all computing happens in the browser.

**Option A: from a Git repository (recommended, redeploys on every push)**
1. Push this folder to a GitHub repository.
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repository.
3. Build settings: framework preset *None*, build command `npm run build`, build output directory `dist`. The Node version comes from `.node-version` (22).
4. Project name `rotation-envelope` gives `https://rotation-envelope.pages.dev`. If that name is taken or you use your own domain, change the `og:image` and `og:url` addresses in `index.html` and `public/help.html`.

**Option B: direct upload, no Git**
Run `npm run build`, then in Cloudflare → Create → Pages → Upload assets, drag the `dist` folder (or run `npx wrangler pages deploy dist --project-name rotation-envelope`).

## Licence
MIT © 2026 Luis Jiménez. Free to use, modify and redistribute, also commercially, as long as the copyright and licence notice are kept. See `LICENSE`.
