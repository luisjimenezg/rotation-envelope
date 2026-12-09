# CLAUDE.md

Guidance for working on this repository with Claude Code.

## What it is
A 2D web app that computes the shape a piece must have to rotate between two angles about a pivot without entering forbidden zones (half-planes bounded by lines, or closed shapes with the forbidden zone inside or outside). It flags internal features that get cut and lets the user measure distances. The UI is bilingual (English by default, Spanish available); the user (Luis) prefers English.

## Commands
- `npm install`: install dependencies.
- `npm run dev`: Vite dev server using `index.html`.
- `npm test`: tests (vitest, `tests/`).
- `npm run build`: `tsc` + Vite with `vite-plugin-singlefile` → `dist/index.html` (a single self-contained file), then copies it to `envolvente.html` in the root.
- `envolvente.html` is the file the user opens by double-clicking: rebuild after every change. The root `index.html` is only the dev entry point and does not work when opened directly.

## Layout
- `src/geometry.ts`: types (`Scenario`, `Shape`, `LineConstraint`/`ShapeConstraint`), shape discretisation with `inner`/`outer` modes (circle, rect, rounded rect, polygon with DXF bulges), allowed region for lines (`allowedRegion`), swept regions for shape constraints (`shapeConstraintRegion`) and full computation (`compute`).
- `src/bool.ts`: polygon booleans on `MultiPolygon` via Clipper2 (`clipper2-ts`, precision 1e-6 mm). Do not go back to `polygon-clipping` for computations: it threw on near-degenerate sweep polygons.
- `src/measure.ts`: feature ↔ required-shape edge distance and analytic minimum clearance against each constraint over the rotation (with the critical angle).
- `src/dxf.ts`: ASCII DXF reader (CIRCLE, LINE, ARC, LWPOLYLINE, 2D POLYLINE, `$INSUNITS`), chaining of loose segments, recognition of circle/rect/rounded rect.
- `src/importDialog.ts`: DXF import dialog.
- `src/dxfExport.ts`: DXF writer (R12, POLYLINE with bulges, layers RESULT/FEATURES/OUTLINE/CONSTRAINTS/PIVOT). `fitRing` rebuilds arcs/lines from the result polygon (greedy runs, circle through first/middle/last vertex, eps 2 × tol, max 20° per edge so real polygon corners are kept). Tested in `tests/dxfExport.test.ts` (accuracy + round trip through `parseDxf`).
- `src/editor.ts`: card-based editing panel (no framework; hand-written DOM).
- `src/main.ts`: state, canvas drawing, world/piece views, animation, dimensions and manual measuring with snapping.
- `src/i18n.ts`: all user-facing strings (`en` and `es` dictionaries), `T()` accessor and `applyStatic()` for `data-i18n*` attributes in `index.html`.
- `src/units.ts`: display units (mm/in). Geometry, JSON and tolerances stay in mm; editor `numField(..., { len: true })` converts lengths; i18n strings with units are getters using `UL()`/`UL2()`.
- Theme: CSS variables in style.css (`:root[data-theme=dark]`), canvas colours from `PALETTES` in main.ts (`pal`).
- Collapsible blocks: `makeBlock`/`groupSections` in editor.ts (state in localStorage `rotation-envelope:collapsed`).
- `public/help.html` + `public/help-screenshot.jpg`: user guide (EN/ES, same theme/lang keys). Vite copies them to dist; `npm run build` also copies them next to envolvente.html. Keep the guide in sync when adding features.
- `src/example.ts`: sample case (names follow the current language): latch lever in a housing that uses every input type and finishing option; one feature is cut on purpose. `tests/geometry.test.ts` strips its shape constraints and finishing options for the line brute-force test. `ejemplos/pieza.dxf`: test DXF.

## Conventions
- Never hard-code user-facing text: add a key to **both** dictionaries in `src/i18n.ts` (the `es` dictionary is type-checked against `en`). Static HTML uses `data-i18n`, `data-i18n-html` or `data-i18n-title`. Changing language re-renders the editor, panel and drawing.
- `outline` may be `null` (no base outline): `compute` then uses a large box around the pivot and sets `noOutline`/`unbounded` in the result.
- Clearance: `withClearance` in geometry.ts offsets each constraint before its region is computed (analytic for lines/circle/rect/roundrect, `bool.offset` for polygons with d + tol). Corner rounding: in `compute`, opening via `bool.offset` (−r, +r) intersected with the sharp shape; cut marker '\u0000rounding'. Tests: tests/finishing.test.ts and the clearance-3 brute-force cases in tests/shapes.test.ts.
- Rounded available area (`freeRadius`): `freeSpace` builds the free space of all constraints in a box of half-size bound/2, `roundFree` opens each of its boundary rings separately (so gaps between separate obstacles/walls are not filled), eroded by the clearance and swept with `containerSweep` (generic container sweep for any MultiPolygon with holes). Result field `freeCorners` (added material, box corners filtered out). Cut marker '\u0000freeRounding'.
- Cut detection (`isRealCut`) ignores slivers thinner than ~3·tol so tangent features are not flagged; keep that in mind when changing tolerances.
- Units in mm; angles in degrees, positive counter-clockwise; Y axis up.
- Geometry is entered with the piece at 0°. A point q at angle θ is at `P + R(θ)(q − P)`.
- Constraints: line `p1 → p2` with `side` (`left`/`right`, looking from p1 to p2; `angleMode` is only how the editor shows it), or `{kind: 'shape', shape, forbid: 'inside'|'outside'}`. Forbidden zones must be closed or infinite.
- Every computation must err **on the safe side**: allowed regions (outline, container shapes) use `inner` discretisation, forbidden ones (obstacles, features checked for cuts, swept areas) use `outer` (default tolerance 0.001 mm). Do not introduce approximations that could leave material that enters a forbidden zone.
- For straight-line constraints the trimming is analytic (two end-position lines + an arc of radius d centred on the pivot; if d ≤ 0, only the end lines, and empty if the rotation is ≥ 180°). See `README.md`.
- The editor accepts decimal commas (`parseNum`).
- The case is saved in `localStorage` (`rotation-envelope:scenario`, language in `rotation-envelope:lang`) and can be opened/saved as JSON.
- Some code comments are still in Spanish; write new comments in English.

## Tests
- `tests/shapes.test.ts` checks shape constraints against exact signed distance functions.
- There are brute-force tests (points rotated through many angles) that check the result is safe and not overly conservative. Any change to `geometry.ts` or `measure.ts` must keep them green; add new cases rather than loosening tolerances.
- To check the UI, Playwright with Chrome can drive `dist/index.html`.

## Publishing
- Target: Cloudflare Pages, build `npm run build`, output `dist`. Social preview: `public/og-image.png` (1200×630) and the og/twitter meta tags in `index.html` and `public/help.html`, which point to https://rotation-envelope.pages.dev (update if the domain changes).
- Licence MIT, author Luis Jiménez (`LICENSE`, copied as `public/LICENSE.txt`; footer credit in the app and in the help page).
