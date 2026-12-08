import {
  compute, clipConvex, constraintHalfPlane, rotatePts, isLine, shapeToRing,
  type Scenario, type Result, type Pair, type MultiPolygon, type Ring, type Shape,
} from './geometry';
import { exampleScenario } from './example';
import { fmtLen, fmtArea, UL, UL2, unitFactor, getUnit, setUnit, type Unit } from './units';
import { T, getLang, setLang, applyStatic, type Lang } from './i18n';
import { setGeometryMessages } from './geometry';
setGeometryMessages({ samePoints: (n) => T().samePoints(n) });
import { importDxf } from './importDialog';
import { exportDxf } from './dxfExport';
import { renderEditor, makeBlock, type Selection } from './editor';
import { measureAll, closestOnSeg, ringDistance, type FeatureMeasure } from './measure';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const jsonEl = $<HTMLTextAreaElement>('json');
const errEl = $<HTMLDivElement>('error');
const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const angleEl = $<HTMLInputElement>('angle');
const angleOut = $<HTMLOutputElement>('angleOut');
const viewEl = $<HTMLSelectElement>('view');
const statusEl = $<HTMLDivElement>('status');
const STORAGE = 'rotation-envelope:scenario';

let scen: Scenario = exampleScenario();
let res: Result = compute(scen);
let meas: FeatureMeasure[] = [];
/** Constraint shapes as rings (display tolerance), null for lines. */
let envRings: (Ring | null)[] = [];
let theta = 0;
// Vista: pantalla = (x·k + ox, −y·k + oy)
let k = 4, ox = 0, oy = 0;

// ---------- Theme ----------
const PALETTES = {
  light: { ink: '#1d2330', inkSoft: '#3a4150', outline: '#6b7280', shape: '#2457c5', shapeFill: 'rgba(36,87,197,0.16)', red: '#c62828',
    pivot: '#111', legendBg: 'rgba(255,255,255,0.92)', legendText: '#333', cut: '#c02020', dimEdge: '#0f7b6c', dimClear: '#7a3fc0',
    measure: '#d0450b', grid: '#eceef2', axis: '#c5cad4', gridText: '#9aa0ad' },
  dark: { ink: '#d9dee8', inkSoft: '#aeb6c6', outline: '#8a93a5', shape: '#6d9bff', shapeFill: 'rgba(109,155,255,0.18)', red: '#ff6b6b',
    pivot: '#eef1f7', legendBg: 'rgba(22,26,34,0.92)', legendText: '#d9dee8', cut: '#ff5a5a', dimEdge: '#3fd0b4', dimClear: '#b993ff',
    measure: '#ff8a4c', grid: '#222a36', axis: '#38445a', gridText: '#6f7a8e' },
};
type Theme = keyof typeof PALETTES;
const THEME_KEY = 'rotation-envelope:theme';
let theme: Theme = (() => {
  try { const v = localStorage.getItem(THEME_KEY); if (v === 'dark' || v === 'light') return v; } catch { /* ignore */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
})();
let pal = PALETTES[theme];
function applyTheme(t: Theme) {
  theme = t; pal = PALETTES[t];
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
}
applyTheme(theme);

const fmt = (v: number, d = 2) => (Math.abs(v) < 1e-9 ? 0 : v).toFixed(d);

// ---------- Carga del caso ----------

function validate(s: any): Scenario {
  const num = (v: any, what: string) => { if (typeof v !== 'number' || !isFinite(v)) throw new Error(T().mustBeNumber(what)); };
  if (!s || typeof s !== 'object') throw new Error(T().jsonObject);
  if (!s.pivot) throw new Error(T().missing('pivot')); num(s.pivot.x, 'pivot.x'); num(s.pivot.y, 'pivot.y');
  if (!s.angles) throw new Error(T().missing('angles')); num(s.angles.start, 'angles.start'); num(s.angles.end, 'angles.end');
  if (s.outline === undefined) throw new Error(T().missing('outline'));
  s.features ??= []; s.constraints ??= [];
  const shape = (f: any, where: string) => {
    switch (f?.type) {
      case 'circle': num(f.cx, `${where}.cx`); num(f.cy, `${where}.cy`); num(f.r, `${where}.r`); if (f.r <= 0) throw new Error(T().mustBePositive(`${where}.r`)); break;
      case 'rect': case 'roundrect':
        num(f.cx, `${where}.cx`); num(f.cy, `${where}.cy`); num(f.w, `${where}.w`); num(f.h, `${where}.h`);
        if (f.type === 'roundrect') num(f.r, `${where}.r`);
        break;
      case 'polygon':
        if (!Array.isArray(f.points) || f.points.length < 2 || (f.points.length < 3 && !f.bulges)) throw new Error(T().needPoints(where));
        if (f.bulges !== undefined && (!Array.isArray(f.bulges) || f.bulges.length !== f.points.length)) throw new Error(T().bulgeCount(where));
        f.bulges?.forEach((b: any, i: number) => num(b, `${where}.bulges[${i}]`));
        f.points.forEach((p: any, i: number) => { num(p?.[0], `${where}.points[${i}][0]`); num(p?.[1], `${where}.points[${i}][1]`); });
        break;
      default: throw new Error(T().badType(where));
    }
  };
  if (s.outline !== null) shape(s.outline, 'outline');
  s.features.forEach((f: any, i: number) => shape(f, `features[${i}]`));
  s.constraints.forEach((c: any, i: number) => {
    const w = `constraints[${i}]`;
    if (c?.kind === 'shape') {
      shape(c.shape, `${w}.shape`);
      if (c.forbid !== 'inside' && c.forbid !== 'outside') throw new Error(T().badForbid(w));
      return;
    }
    num(c?.p1?.[0], `${w}.p1[0]`); num(c?.p1?.[1], `${w}.p1[1]`); num(c?.p2?.[0], `${w}.p2[0]`); num(c?.p2?.[1], `${w}.p2[1]`);
    if (c.side !== 'left' && c.side !== 'right') throw new Error(T().badSide(w));
  });
  for (const k of ['clearance', 'cornerRadius', 'freeRadius', 'tolerance']) if (s[k] !== undefined) { num(s[k], k); if (s[k] < 0) throw new Error(T().mustBePositive(k)); }
  return s as Scenario;
}

let selection: Selection = null;
let recalcTimer = 0;

function recalc(fit = false) {
  try {
    const r = compute(scen);
    res = r;
    meas = measureAll(scen, r);
    envRings = scen.constraints.map((c) => (isLine(c) ? null : shapeToRing(c.shape, 0.01)));
    errEl.hidden = true;
  } catch (e: any) {
    errEl.textContent = e?.message ?? String(e);
    errEl.hidden = false;
  }
  localStorage.setItem(STORAGE, JSON.stringify(scen));
  const a0 = Math.min(scen.angles.start, scen.angles.end), a1 = Math.max(scen.angles.start, scen.angles.end);
  angleEl.min = String(a0); angleEl.max = String(a1);
  theta = Math.min(a1, Math.max(a0, isFinite(theta) ? theta : a0));
  angleEl.value = String(theta); angleOut.textContent = `${fmt(theta, 1)}°`;
  if ($<HTMLDetailsElement>('jsonBox').open && document.activeElement !== jsonEl) jsonEl.value = toJson(scen);
  renderPanel();
  if (fit) fitView();
  draw();
}

function setScenario(s: Scenario) {
  scen = s; selection = null; theta = -Infinity; manual.length = 0; pending = null;
  renderEd();
  recalc(true);
  renderManual();
}

function renderEd() {
  renderEditor($('editor'), scen, {
    changed: () => { clearTimeout(recalcTimer); recalcTimer = window.setTimeout(() => recalc(), 60); },
    select: (sel) => { selection = sel; renderPanel(); draw(); },
  }, selection);
}

function toJson(s: Scenario) {
  return JSON.stringify(s, null, 2).replace(/\[\s+(-?[\d.e+-]+),\s+(-?[\d.e+-]+)\s+\]/g, '[$1, $2]');
}

function applyJson() {
  try { setScenario(validate(JSON.parse(jsonEl.value))); }
  catch (e: any) { errEl.textContent = 'JSON: ' + (e?.message ?? String(e)); errEl.hidden = false; }
}

// ---------- Panel de resultados ----------

function renderPanel() {
  const removed = res.originalArea - res.shapeArea;
  const cutCount = res.features.filter((f) => f.cut).length;
  $('summary').innerHTML = `
    ${res.noOutline ? '' : `<div><span>${T().areaOriginal}</span><b>${fmtArea(res.originalArea)} ${UL2()}</b></div>`}
    ${res.unbounded ? '' : `<div><span>${T().areaShape}</span><b>${fmtArea(res.shapeArea)} ${UL2()}</b></div>`}
    ${res.noOutline ? '' : `<div><span>${T().areaRemoved}</span><b>${fmtArea(removed)} ${UL2()} (${fmt((100 * removed) / (res.originalArea || 1), 1)} %)</b></div>`}
    <div><span>${T().range}</span><b>${fmt(scen.angles.start, 1)}° → ${fmt(scen.angles.end, 1)}°</b></div>
    ${scen.clearance || scen.cornerRadius ? `<div><span>${T().finishing}</span><b>${T().finishingSummary(fmtLen(scen.clearance ?? 0, 2), fmtLen(scen.cornerRadius ?? 0, 2))}</b></div>` : ''}
    ${res.shape.length === 0 ? `<div class="warn">${T().noPiece}</div>` : ''}
    ${res.unbounded ? `<div class="warn">${T().unbounded}</div>` : ''}
    ${cutCount ? `<div class="warn">${T().cutWarn(cutCount)}</div>` : ''}`;
  const rows = res.features.map((f, i) => {
    const m = meas[i];
    const sel = selection?.kind === 'feature' && selection.i === i ? ' class="selrow"' : '';
    const edge = !res.shape.length ? '—' : f.cut ? `<span class="neg">${T().cutZero}</span>` : m?.toEdge ? fmtLen(m.toEdge.d, 3) : '—';
    const mc = m?.minClearance;
    const clr = mc ? `<span class="${mc.value < 0 ? 'neg' : ''}">${fmtLen(mc.value, 3)}</span><div class="sub">${esc(T().atAngle(mc.constraint, fmt(mc.theta, 1)))}</div>` : '—';
    const state = f.cut ? `<td class="cut" title="${esc(T().loses(fmtArea(f.removedArea), cutByNames(f.cutBy)))}">${T().cut}<div class="sub">${esc(T().cutBy(cutByNames(f.cutBy)))}</div></td>` : `<td class="ok">${T().ok}</td>`;
    return `<tr data-i="${i}"${sel}><td>${esc(f.name)}</td>${state}<td class="num">${edge}</td><td class="num">${clr}</td></tr>`;
  });
  const tbl = $('features');
  tbl.innerHTML = res.features.length ? `<tr><th>${T().thFeature}</th><th>${T().thState}</th><th class="num" title="${T().thEdgeTitle}">${T().thEdge}</th><th class="num" title="${T().thClearTitle}">${T().thClear}</th></tr>${rows.join('')}` : '';
  tbl.querySelectorAll<HTMLTableRowElement>('tr[data-i]').forEach((tr) => tr.addEventListener('click', () => {
    const i = Number(tr.dataset.i);
    selection = { kind: 'feature', i };
    renderEd(); renderPanel();
    const mc = meas[i]?.minClearance;
    if (mc) setTheta(mc.theta); else draw();
  }));
}
/** 'contorno' (internal marker) is shown in the current language. */
const cutByNames = (l: string[]) => l.map((n) => (n === '\u0000outline' ? T().outlineWord : n === '\u0000rounding' ? T().roundingWord : n === '\u0000freeRounding' ? T().freeRoundingWord : n)).join(', ');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ---------- Dibujo ----------

const pivot = (): Pair => [scen.pivot.x, scen.pivot.y];
const toScreen = ([x, y]: Pair): Pair => [x * k + ox, -y * k + oy];
const toWorld = (sx: number, sy: number): Pair => [(sx - ox) / k, -(sy - oy) / k];

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function fitView() {
  // the piece (outline, or the computed shape when there is no outline) over the whole rotation
  let base: Pair[] = res.outline;
  if (res.noOutline) {
    base = res.unbounded || !res.shape.length ? [] : mpRings(res.shape).flat();
    if (!base.length) {
      res.features.forEach((f) => base.push(...f.ring));
      scen.constraints.forEach((c, i) => { if (isLine(c)) base.push(c.p1, c.p2); else if (envRings[i]) base.push(...envRings[i]!); });
    }
  }
  const pts: Pair[] = [...base, pivot()];
  for (let i = 0; i <= 8; i++) pts.push(...rotatePts(base, pivot(), scen.angles.start + ((scen.angles.end - scen.angles.start) * i) / 8));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const r = canvas.getBoundingClientRect();
  k = Math.min(r.width / ((x1 - x0) * 1.25 || 1), r.height / ((y1 - y0) * 1.25 || 1));
  ox = r.width / 2 - ((x0 + x1) / 2) * k;
  oy = r.height / 2 + ((y0 + y1) / 2) * k;
}

function path(rings: Pair[][], xf: (p: Pair[]) => Pair[]) {
  ctx.beginPath();
  for (const ring of rings) {
    xf(ring).forEach((p, i) => { const [x, y] = toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
  }
}
const mpRings = (m: MultiPolygon) => m.flat();

let hatch: CanvasPattern | null = null;
function hatchPattern() {
  if (hatch) return hatch;
  const c = document.createElement('canvas'); c.width = c.height = 10;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(200,40,40,0.35)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(0, 10); g.lineTo(10, 0); g.moveTo(-5, 5); g.lineTo(5, -5); g.moveTo(5, 15); g.lineTo(15, 5); g.stroke();
  return (hatch = ctx.createPattern(c, 'repeat'));
}

let dots: CanvasPattern | null = null;
function dotPattern() {
  if (dots) return dots;
  const c = document.createElement('canvas'); c.width = c.height = 6;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(200,40,40,0.32)';
  g.beginPath(); g.arc(1.5, 1.5, 0.9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(4.5, 4.5, 0.9, 0, Math.PI * 2); g.fill();
  return (dots = ctx.createPattern(c, 'repeat'));
}

function drawGrid(w: number, h: number) {
  // nice steps in the display unit
  const F = unitFactor();
  const target = 60 / k / F; // ~60 px
  const p = Math.pow(10, Math.floor(Math.log10(target)));
  const stepU = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= target)!;
  const step = stepU * F;
  const dec = Math.max(0, -Math.floor(Math.log10(stepU) + 1e-9));
  const [wx0, wy1] = toWorld(0, 0), [wx1, wy0] = toWorld(w, h);
  ctx.lineWidth = 1; ctx.font = '10px system-ui'; ctx.fillStyle = pal.gridText;
  for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) {
    const [sx] = toScreen([x, 0]);
    ctx.strokeStyle = Math.abs(x) < step / 2 ? pal.axis : pal.grid;
    ctx.beginPath(); ctx.moveTo(sx + 0.5, 0); ctx.lineTo(sx + 0.5, h); ctx.stroke();
    ctx.fillText(fmt(x / F, dec), sx + 3, h - 4);
  }
  for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) {
    const [, sy] = toScreen([0, y]);
    ctx.strokeStyle = Math.abs(y) < step / 2 ? pal.axis : pal.grid;
    ctx.beginPath(); ctx.moveTo(0, sy + 0.5); ctx.lineTo(w, sy + 0.5); ctx.stroke();
    ctx.fillText(fmt(y / F, dec), 3, sy - 3);
  }
}

function draw() {
  const r = canvas.getBoundingClientRect();
  const w = r.width, h = r.height;
  ctx.clearRect(0, 0, w, h);
  drawGrid(w, h);
  const world = viewEl.value === 'world';
  const P = pivot();
  // Transformaciones: en vista mundo gira la pieza; en vista pieza gira el entorno al revés.
  const xPiece = (pts: Pair[]) => (world ? rotatePts(pts, P, theta) : pts);
  const xEnv = (pts: Pair[]) => (world ? pts : rotatePts(pts, P, -theta));
  const id = (pts: Pair[]) => pts;

  // Zonas prohibidas
  const [wx0, wy1] = toWorld(0, 0), [wx1, wy0] = toWorld(w, h);
  const span = Math.max(wx1 - wx0, wy1 - wy0) * 2;
  const cx = (wx0 + wx1) / 2, cy = (wy0 + wy1) / 2;
  const view: Pair[] = [[cx - span, cy - span], [cx + span, cy - span], [cx + span, cy + span], [cx - span, cy + span]];
  scen.constraints.forEach((c, i) => {
    if (!isLine(c)) {
      const ring = envRings[i];
      if (!ring) return;
      const r = xEnv(ring);
      ctx.beginPath();
      if (c.forbid === 'outside') view.forEach((q, j) => { const [x, y] = toScreen(q); j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
      r.forEach((q, j) => { const [x, y] = toScreen(q); j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = hatchPattern() ?? 'rgba(220,60,60,0.15)'; ctx.fill('evenodd');
      ctx.fillStyle = 'rgba(220,60,60,0.06)'; ctx.fill('evenodd');
      path([r], id); ctx.strokeStyle = pal.red; ctx.lineWidth = 1.5; ctx.stroke();
      const top = r.reduce((m, q) => (q[1] > m[1] ? q : m), r[0]);
      const lp = toScreen(top);
      ctx.fillStyle = pal.red; ctx.font = '600 12px system-ui';
      ctx.fillText(res.regions[i]?.name ?? '', lp[0] + 4, lp[1] - 6);
      return;
    }
    const [p1, p2] = xEnv([c.p1, c.p2]);
    const hp = constraintHalfPlane({ ...c, p1, p2 });
    const zone = clipConvex(view, -hp.n[0], -hp.n[1], -hp.c);
    if (zone.length >= 3) {
      path([zone], id); ctx.fillStyle = hatchPattern() ?? "rgba(220,60,60,0.15)"; ctx.fill();
      ctx.fillStyle = 'rgba(220,60,60,0.06)'; ctx.fill();
    }
    // recta
    const d: Pair = [p2[0] - p1[0], p2[1] - p1[1]]; const L = Math.hypot(...d);
    const a: Pair = [p1[0] - (d[0] / L) * span * 2, p1[1] - (d[1] / L) * span * 2];
    const b: Pair = [p1[0] + (d[0] / L) * span * 2, p1[1] + (d[1] / L) * span * 2];
    ctx.strokeStyle = pal.red; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(...toScreen(a)); ctx.lineTo(...toScreen(b)); ctx.stroke();
    // etiqueta en el punto de la recta más cercano al centro de la vista
    const t = ((cx - p1[0]) * d[0] + (cy - p1[1]) * d[1]) / (L * L);
    const lp = toScreen([p1[0] + t * d[0] + hp.n[0] * 8 / k, p1[1] + t * d[1] + hp.n[1] * 8 / k]);
    ctx.fillStyle = pal.red; ctx.font = '600 12px system-ui';
    ctx.fillText(res.regions[i]?.name ?? '', lp[0] + 4, lp[1]);
  });

  // Clearance band: softer dotted pattern, under the constraints
  if (res.clearanceBand.length) {
    path(mpRings(res.clearanceBand), xEnv);
    ctx.fillStyle = dotPattern() ?? 'rgba(220,60,60,0.08)'; ctx.fill('evenodd');
    ctx.fillStyle = 'rgba(220,60,60,0.035)'; ctx.fill('evenodd');
    ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(198,40,40,0.45)'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  }

  // Rounded corners of the available area (material added to the environment)
  if (res.freeCorners.length) {
    path(mpRings(res.freeCorners), xEnv);
    ctx.fillStyle = hatchPattern() ?? 'rgba(220,60,60,0.15)'; ctx.fill('evenodd');
    ctx.fillStyle = 'rgba(220,60,60,0.10)'; ctx.fill('evenodd');
    ctx.strokeStyle = pal.red; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // Barrido: la forma necesaria en varios ángulos del recorrido
  if ((document.getElementById('showSweep') as HTMLInputElement).checked && res.shape.length) {
    const n = 12;
    ctx.strokeStyle = 'rgba(36,87,197,0.25)'; ctx.lineWidth = 1;
    if (world) {
      for (let i = 0; i <= n; i++) {
        const a = scen.angles.start + ((scen.angles.end - scen.angles.start) * i) / n;
        path(mpRings(res.shape), (pts) => rotatePts(pts, P, a));
        ctx.stroke();
      }
    }
    if (!world) {
      // en vista pieza, dibuja las rectas en todo el recorrido
      ctx.strokeStyle = 'rgba(198,40,40,0.18)';
      scen.constraints.forEach((c, ci) => {
        for (let i = 0; i <= n; i++) {
          const a = scen.angles.start + ((scen.angles.end - scen.angles.start) * i) / n;
          if (!isLine(c)) { const r = envRings[ci]; if (r) { path([rotatePts(r, P, -a)], id); ctx.stroke(); } continue; }
          const [p1, p2] = rotatePts([c.p1, c.p2], P, -a);
          const d: Pair = [p2[0] - p1[0], p2[1] - p1[1]]; const L = Math.hypot(...d);
          ctx.beginPath();
          ctx.moveTo(...toScreen([p1[0] - (d[0] / L) * span * 2, p1[1] - (d[1] / L) * span * 2]));
          ctx.lineTo(...toScreen([p1[0] + (d[0] / L) * span * 2, p1[1] + (d[1] / L) * span * 2]));
          ctx.stroke();
        }
      });
    }
  }

  // Zona eliminada
  if ((document.getElementById('showRemoved') as HTMLInputElement).checked && res.removed.length) {
    path(mpRings(res.removed), xPiece);
    ctx.fillStyle = 'rgba(230,120,30,0.28)'; ctx.fill('evenodd');
  }
  // Forma necesaria
  if (res.shape.length) {
    path(mpRings(res.shape), xPiece);
    ctx.fillStyle = pal.shapeFill; ctx.fill('evenodd');
    ctx.strokeStyle = pal.shape; ctx.lineWidth = 2; ctx.stroke();
  }
  // Contorno original
  if ((document.getElementById('showOriginal') as HTMLInputElement).checked) {
    if (!res.noOutline) path([res.outline], xPiece); else ctx.beginPath();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = pal.outline; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  }
  // Figuras interiores
  ctx.font = '11px system-ui';
  for (const f of res.features) {
    path([f.ring], xPiece);
    if (f.cut) { ctx.fillStyle = 'rgba(220,40,40,0.25)'; ctx.fill(); }
    ctx.strokeStyle = f.cut ? pal.cut : pal.ink; ctx.lineWidth = f.cut ? 2 : 1.3; ctx.stroke();
    const c = xPiece([centroid(f.ring)])[0];
    let [sx, sy] = toScreen(c);
    const [pvx, pvy] = toScreen(P);
    if (Math.hypot(sx - pvx, sy - pvy) < 14) sy += 20; // keep the name clear of the pivot marker
    ctx.fillStyle = f.cut ? pal.cut : pal.inkSoft;
    ctx.textAlign = 'center'; ctx.fillText(f.name, sx, sy + 4); ctx.textAlign = 'start';
  }
  // Cotas automáticas: distancia de cada figura al borde de la forma necesaria
  if (($('showDims') as HTMLInputElement).checked) {
    meas.forEach((m, i) => {
      if (!m.toEdge || res.features[i].cut || m.toEdge.d === 0) return;
      const [a, b] = xPiece([m.toEdge.a, m.toEdge.b]);
      dim(a, b, fmtLen(m.toEdge.d, 2), pal.dimEdge);
    });
  }
  // Figura seleccionada: holgura actual frente a cada restricción en el ángulo del deslizador
  if (selection?.kind === 'feature' && res.features[selection.i]) {
    const wr = rotatePts(res.features[selection.i].ring, P, theta);
    const tr = world ? (pts: Pair[]) => pts : (pts: Pair[]) => rotatePts(pts, P, -theta);
    scen.constraints.forEach((c, ci) => {
      if (!isLine(c)) {
        const r = envRings[ci]; if (!r) return;
        const env = rotatePts(r, P, 0) as Ring; // world position of the environment
        const cd = ringDistance(wr as Ring, env);
        const [a, b] = tr([cd.a, cd.b]);
        dim(a, b, T().atAngle(fmtLen(cd.d, 2), fmt(theta, 1)), pal.dimClear, true);
        return;
      }
      const hp = constraintHalfPlane(c);
      let best = Infinity, bp: Pair = wr[0];
      for (const q of wr) { const v = hp.c - (hp.n[0] * q[0] + hp.n[1] * q[1]); if (v < best) { best = v; bp = q; } }
      const [a, b] = tr([bp, [bp[0] + hp.n[0] * best, bp[1] + hp.n[1] * best]]);
      dim(a, b, T().atAngle(fmtLen(best, 2), fmt(theta, 1)), pal.dimClear, true);
    });
  }
  // Medidas manuales
  manual.forEach((m, i) => { const [a, b] = xPiece([m.a, m.b]); dim(a, b, `M${i + 1}: ${fmtLen(dist(m.a, m.b), 3)}`, pal.measure); });
  if (pending && snap) { const [a, b] = xPiece([pending, snap.p]); dim(a, b, fmtLen(dist(pending, snap.p), 3), pal.measure, true); }
  if (measuring && snap) {
    const [sx, sy] = toScreen(xPiece([snap.p])[0]);
    ctx.save(); ctx.strokeStyle = pal.measure; ctx.lineWidth = 1.5;
    if (snap.kind === 'key') ctx.strokeRect(sx - 5, sy - 5, 10, 10);
    else if (snap.kind === 'perp') { ctx.beginPath(); ctx.moveTo(sx - 6, sy + 5); ctx.lineTo(sx + 6, sy + 5); ctx.moveTo(sx, sy + 5); ctx.lineTo(sx, sy - 7); ctx.stroke(); }
    else if (snap.kind === 'edge') { ctx.beginPath(); ctx.moveTo(sx, sy - 6); ctx.lineTo(sx + 6, sy); ctx.lineTo(sx, sy + 6); ctx.lineTo(sx - 6, sy); ctx.closePath(); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(sx - 6, sy - 6); ctx.lineTo(sx + 6, sy + 6); ctx.moveTo(sx + 6, sy - 6); ctx.lineTo(sx - 6, sy + 6); ctx.stroke(); }
    ctx.restore();
  }
  // Selección
  if (selection) {
    ctx.save();
    ctx.strokeStyle = 'rgba(240,165,0,0.85)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    if (selection.kind === 'outline') { path([res.outline], xPiece); ctx.stroke(); }
    else if (selection.kind === 'feature' && res.features[selection.i]) { path([res.features[selection.i].ring], xPiece); ctx.stroke(); }
    else if (selection.kind === 'constraint' && scen.constraints[selection.i]) {
      const c = scen.constraints[selection.i];
      if (!isLine(c)) { const r = envRings[selection.i]; if (r) { path([xEnv(r)], id); ctx.stroke(); } }
      else {
      const [p1, p2] = xEnv([c.p1, c.p2]);
      const d: Pair = [p2[0] - p1[0], p2[1] - p1[1]]; const L = Math.hypot(...d) || 1;
      ctx.beginPath();
      ctx.moveTo(...toScreen([p1[0] - (d[0] / L) * span * 2, p1[1] - (d[1] / L) * span * 2]));
      ctx.lineTo(...toScreen([p1[0] + (d[0] / L) * span * 2, p1[1] + (d[1] / L) * span * 2]));
      ctx.stroke();
      ctx.fillStyle = '#b07800';
      for (const [q, t] of [[p1, 'P1'], [p2, 'P2']] as [Pair, string][]) {
        const [sx, sy] = toScreen(q); ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2); ctx.fill(); ctx.fillText(t, sx + 6, sy - 6);
      }
      }
    }
    ctx.restore();
  }
  // Pivote
  const [px, py] = toScreen(P);
  ctx.strokeStyle = pal.pivot; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.moveTo(px - 10, py); ctx.lineTo(px + 10, py); ctx.moveTo(px, py - 10); ctx.lineTo(px, py + 10); ctx.stroke();
  ctx.fillStyle = pal.pivot; ctx.font = '11px system-ui'; ctx.fillText(T().pivot, px + 9, py - 8);

  // Leyenda
  const items: [string, string][] = [[pal.shape, T().legendShape], ['rgba(230,120,30,0.6)', T().legendRemoved], [pal.red, T().legendConstraint], [pal.cut, T().legendCut]];
  if (res.clearanceBand.length) items.splice(3, 0, ['rgba(198,40,40,0.4)', T().legendClearance]);
  ctx.font = '12px system-ui';
  ctx.fillStyle = pal.legendBg; ctx.fillRect(w - 240, 6, 234, items.length * 18 + 10);
  items.forEach(([col, txt], i) => {
    ctx.fillStyle = col; ctx.fillRect(w - 230, 12 + i * 18, 12, 12);
    ctx.fillStyle = pal.legendText; ctx.fillText(txt, w - 212, 22 + i * 18);
  });
}

function dim(a: Pair, b: Pair, label: string, col: string, dashed = false) {
  const [ax, ay] = toScreen(a), [bx, by] = toScreen(b);
  ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.4;
  if (dashed) ctx.setLineDash([5, 3]);
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
  for (const [x, y] of [[ax, ay], [bx, by]]) { ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  ctx.font = '600 11px system-ui'; const tw = ctx.measureText(label).width;
  ctx.fillStyle = pal.legendBg; ctx.fillRect(mx + 4, my - 14, tw + 6, 15);
  ctx.fillStyle = col; ctx.fillText(label, mx + 7, my - 3);
  ctx.restore();
}
const dist = (p: Pair, q: Pair) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// ---------- Medición manual ----------

interface ManualM { a: Pair; b: Pair }
const manual: ManualM[] = [];
let measuring = false;
let pending: Pair | null = null;
let snap: { p: Pair; kind: 'key' | 'perp' | 'edge' | 'free'; what?: string } | null = null;

const viewToPiece = (p: Pair): Pair => (viewEl.value === 'world' ? rotatePts([p], pivot(), -theta)[0] : p);

function keyPoints(): [Pair, string][] {
  const pts: [Pair, string][] = [[pivot(), T().pivot]];
  const add = (sh: Shape, name: string, ring: Pair[]) => {
    if (sh.type === 'polygon') sh.points.forEach((q) => pts.push([q, T().vertexOf(name)]));
    else pts.push([[sh.cx, sh.cy], T().centerOf(name)]);
    if (sh.type === 'rect') ring.slice(0, 4).forEach((q) => pts.push([q, T().cornerOf(name)]));
  };
  if (scen.outline) add(scen.outline, T().outlineWord, res.outline);
  scen.constraints.forEach((c, i) => {
    if (isLine(c)) return;
    const nm = res.regions[i]?.name ?? '';
    const pts0: Pair[] = c.shape.type === 'polygon' ? c.shape.points : [[c.shape.cx, c.shape.cy]];
    rotatePts(pts0, pivot(), -theta).forEach((q) => pts.push([q, c.shape.type === 'polygon' ? T().vertexOf(nm) : T().centerOf(nm)]));
  });
  scen.features.forEach((f, i) => add(f, res.features[i]?.name ?? '', res.features[i]?.ring ?? []));
  // esquinas de la forma necesaria (cambios de dirección > 10°)
  for (const ring of mpRings(res.shape)) {
    const n = ring.length - 1;
    for (let i = 0; i < n; i++) {
      const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
      const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
      let da = Math.abs(a2 - a1); if (da > Math.PI) da = 2 * Math.PI - da;
      if (da > 10 * Math.PI / 180) pts.push([b, T().shapeCorner]);
    }
  }
  return pts;
}

function edgeRings(): [Pair[], string][] {
  const rings: [Pair[], string][] = res.noOutline ? [] : [[res.outline, T().originalOutline]];
  mpRings(res.shape).forEach((r) => rings.push([r, T().shapeEdge]));
  res.features.forEach((f) => rings.push([f.ring, f.name]));
  // rectas de las restricciones en el ángulo actual, vistas desde la pieza
  const big = res.bound;
  scen.constraints.forEach((c, i) => {
    if (!isLine(c)) { const r = envRings[i]; if (r) rings.push([rotatePts(r, pivot(), -theta), res.regions[i]?.name ?? '']); return; }
    const [p1, p2] = rotatePts([c.p1, c.p2], pivot(), -theta);
    const d: Pair = [p2[0] - p1[0], p2[1] - p1[1]]; const L = Math.hypot(...d) || 1;
    rings.push([[[p1[0] - (d[0] / L) * big, p1[1] - (d[1] / L) * big], [p1[0] + (d[0] / L) * big, p1[1] + (d[1] / L) * big]], res.regions[i]?.name ?? '']);
  });
  return rings;
}

function snapAt(sx: number, sy: number) {
  const cur = viewToPiece(toWorld(sx, sy));
  const tolKey = 10 / k, tolEdge = 8 / k;
  let best: typeof snap = null, bd = tolKey;
  for (const [q, what] of keyPoints()) { const d = dist(q, cur); if (d < bd) { bd = d; best = { p: q, kind: 'key', what }; } }
  if (best) return best;
  const rings = edgeRings();
  if (pending) {
    bd = tolKey;
    for (const [r, what] of rings) for (let i = 0; i < r.length - 1; i++) {
      const f = closestOnSeg(pending, r[i], r[i + 1]);
      const inside = dist(f, r[i]) > 1e-9 && dist(f, r[i + 1]) > 1e-9;
      const d = dist(f, cur);
      if (inside && d < bd) { bd = d; best = { p: f, kind: 'perp', what: T().perpTo(what) }; }
    }
    if (best) return best;
  }
  bd = tolEdge;
  for (const [r, what] of rings) for (let i = 0; i < r.length - 1; i++) {
    const f = closestOnSeg(cur, r[i], r[i + 1]); const d = dist(f, cur);
    if (d < bd) { bd = d; best = { p: f, kind: 'edge', what }; }
  }
  return best ?? { p: cur, kind: 'free' as const };
}

function setMeasuring(on: boolean) {
  measuring = on; pending = null; snap = null;
  $('measure').classList.toggle('on', on);
  canvas.style.cursor = on ? 'none' : '';
  draw();
}

function renderManual() {
  const el = $('manual');
  if (!manual.length) { el.innerHTML = `<div class="hint">${T().manualHint}</div>`; return; }
  el.innerHTML = `<table>${manual.map((m, i) => `<tr><td>M${i + 1}</td><td class="num"><b>${fmtLen(dist(m.a, m.b), 3)}</b> ${UL()}</td><td class="num sub">Δx ${fmtLen(m.b[0] - m.a[0], 3)} · Δy ${fmtLen(m.b[1] - m.a[1], 3)}</td><td><button class="icon" data-del="${i}">✕</button></td></tr>`).join('')}</table>
    <div class="row wrap"><button id="clearManual">${T().clearAll}</button></div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => b.addEventListener('click', () => { manual.splice(Number(b.dataset.del), 1); renderManual(); draw(); }));
  $('clearManual').addEventListener('click', () => { manual.length = 0; renderManual(); draw(); });
}

function centroid(r: Pair[]): Pair {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const c = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    a += c; x += (r[i][0] + r[i + 1][0]) * c; y += (r[i][1] + r[i + 1][1]) * c;
  }
  return a ? [x / (3 * a), y / (3 * a)] : r[0];
}

// ---------- Interacción ----------

let drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
canvas.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy, moved: false }; if (!measuring) canvas.style.cursor = 'grabbing'; });
window.addEventListener('mouseup', (e) => {
  const wasClick = drag && !drag.moved && e.target === canvas;
  drag = null; canvas.style.cursor = measuring ? 'none' : '';
  if (wasClick && measuring && snap) {
    if (!pending) pending = snap.p;
    else { manual.push({ a: pending, b: snap.p }); pending = null; renderManual(); }
    draw();
  }
});
window.addEventListener('mousemove', (e) => {
  if (drag) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved) { ox = drag.ox + e.clientX - drag.x; oy = drag.oy + e.clientY - drag.y; draw(); }
  }
  const r = canvas.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const p = toWorld(sx, sy);
  const world = viewEl.value === 'world';
  const q = viewToPiece(p);
  let txt = world
    ? T().statusWorld(fmtLen(p[0], 3), fmtLen(p[1], 3), fmtLen(q[0], 3), fmtLen(q[1], 3))
    : T().statusPiece(fmtLen(p[0], 3), fmtLen(p[1], 3));
  if (measuring) {
    snap = snapAt(sx, sy);
    if (snap.what) txt += `   ·   ${T().snapTo}: ${snap.what}`;
    if (pending) txt += `   ·   ${T().distance} ${fmtLen(dist(pending, snap.p), 3)} ${UL()}`;
    if (!drag?.moved) draw();
  }
  statusEl.textContent = txt;
});
$('measure').addEventListener('click', () => setMeasuring(!measuring));
window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
  if (e.key === 'm' || e.key === 'M') setMeasuring(!measuring);
  if (e.key === 'Escape') { if (pending) { pending = null; draw(); } else if (measuring) setMeasuring(false); }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const [wx, wy] = toWorld(sx, sy);
  k *= Math.exp(-e.deltaY * 0.0015);
  ox = sx - wx * k; oy = sy + wy * k;
  draw();
}, { passive: false });
canvas.addEventListener('dblclick', () => { fitView(); draw(); });
$('fit').addEventListener('click', () => { fitView(); draw(); });

function setTheta(v: number) { theta = v; angleEl.value = String(v); angleOut.textContent = `${fmt(v, 1)}°`; draw(); }
angleEl.addEventListener('input', () => setTheta(parseFloat(angleEl.value)));
['view', 'showOriginal', 'showRemoved', 'showSweep', 'showDims'].forEach((id) => $(id).addEventListener('change', draw));

let playing = false, dir = 1, last = 0;
$('play').addEventListener('click', () => {
  playing = !playing; $('play').textContent = playing ? '❚❚' : '▶';
  last = performance.now(); if (playing) requestAnimationFrame(tick);
});
function tick(now: number) {
  if (!playing) return;
  const a0 = Math.min(scen.angles.start, scen.angles.end), a1 = Math.max(scen.angles.start, scen.angles.end);
  const speed = Math.max(10, (a1 - a0) / 3); // recorre el rango en ~3 s
  let v = theta + dir * speed * ((now - last) / 1000); last = now;
  if (v >= a1) { v = a1; dir = -1; } if (v <= a0) { v = a0; dir = 1; }
  setTheta(v);
  requestAnimationFrame(tick);
}

$('apply').addEventListener('click', applyJson);
$('jsonBox').addEventListener('toggle', () => { jsonEl.value = toJson(scen); });
jsonEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); applyJson(); } });
$('example').addEventListener('click', () => setScenario(exampleScenario()));
$('new').addEventListener('click', () => setScenario({
  units: 'mm', pivot: { x: 0, y: 0 }, angles: { start: 0, end: 90 },
  outline: { type: 'circle', cx: 0, cy: 0, r: 50 }, features: [], constraints: [],
}));
$('save').addEventListener('click', () => {
  const blob = new Blob([toJson(scen)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'caso-envolvente.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('dxfOut').addEventListener('click', () => {
  if (res.unbounded || !res.shape.length) { errEl.textContent = T().exportDxfEmpty; errEl.hidden = false; return; }
  const blob = new Blob([exportDxf(scen, res, { unit: getUnit() })], { type: 'application/dxf' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'envelope.dxf'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
const dxfEl = $<HTMLInputElement>('dxfFile');
$('dxf').addEventListener('click', () => dxfEl.click());
dxfEl.addEventListener('change', () => {
  const f = dxfEl.files?.[0]; if (!f) return;
  dxfEl.value = '';
  importDxf(f, scen, (s) => setScenario(s), (msg) => { errEl.textContent = msg; errEl.hidden = false; });
});
const fileEl = $<HTMLInputElement>('file');
$('open').addEventListener('click', () => fileEl.click());
fileEl.addEventListener('change', async () => {
  const f = fileEl.files?.[0]; if (!f) return;
  const text = await f.text(); fileEl.value = '';
  try { setScenario(validate(JSON.parse(text))); }
  catch (e: any) { errEl.textContent = T().cannotOpen(f.name, e?.message ?? String(e)); errEl.hidden = false; }
});
new ResizeObserver(() => { resize(); draw(); }).observe($('stage'));

// ---------- Inicio ----------
resize();
applyStatic();
const langEl = $<HTMLSelectElement>('lang');
langEl.value = getLang();
langEl.addEventListener('change', () => {
  setLang(langEl.value as Lang);
  applyStatic(); renderEd(); recalc(); renderManual(); updateThemeBtn(); updateHelpLink();
});
const unitsEl = $<HTMLSelectElement>('units');
unitsEl.value = getUnit();
unitsEl.addEventListener('change', () => { setUnit(unitsEl.value as Unit); renderEd(); recalc(); renderManual(); });
const themeBtn = $<HTMLButtonElement>('theme');
const SUN = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="8" r="3.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3 3l1.3 1.3M11.7 11.7L13 13M3 13l1.3-1.3M11.7 4.3L13 3"/></g></svg>';
const MOON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z" fill="currentColor"/></svg>';
function updateThemeBtn() { themeBtn.innerHTML = theme === 'dark' ? SUN : MOON; themeBtn.title = theme === 'dark' ? T().themeLight : T().themeDark; }
themeBtn.addEventListener('click', () => { applyTheme(theme === 'dark' ? 'light' : 'dark'); hatch = null; dots = null; updateThemeBtn(); draw(); });
updateThemeBtn();
function updateHelpLink() { ($('helpLink') as HTMLAnchorElement).href = `help.html#${getLang()}`; }
updateHelpLink();
for (const [id, key] of [['resultBlk', 'result'], ['manualBlk', 'manual']] as const) {
  const sec = $(id); makeBlock(sec, sec.querySelector('h2')!, sec.querySelector('.blk-body')!, key);
}
let initial: Scenario = exampleScenario();
try { const saved = localStorage.getItem(STORAGE); if (saved) initial = validate(JSON.parse(saved)); } catch { /* usa el ejemplo */ }
setScenario(initial);
