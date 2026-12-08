// Editor del caso en formularios/tablas.
import { isLine, type Scenario, type Shape, type Feature, type Constraint, type LineConstraint, type ShapeConstraint, type Pair } from './geometry';
import { T } from './i18n';
import { toU, fromU } from './units';

export type Selection = { kind: 'outline' } | { kind: 'feature'; i: number } | { kind: 'constraint'; i: number } | null;

export interface EditorHooks {
  /** Cambió un valor (sin cambiar la estructura): recalcular y redibujar. */
  changed(): void;
  /** Cambió la selección (resaltar en el dibujo). */
  select(sel: Selection): void;
}

export const typeLabel = (t: Shape['type']) => ({ circle: T().typeCircle, rect: T().typeRect, roundrect: T().typeRoundrect, polygon: T().typePolygon })[t];
const PARAMS = (): Record<Exclude<Shape['type'], 'polygon'>, [string, string][]> => {
  const t = T();
  return {
    circle: [['cx', t.cx], ['cy', t.cy], ['r', t.r]],
    rect: [['cx', t.cx], ['cy', t.cy], ['w', t.w], ['h', t.h], ['angle', t.rot]],
    roundrect: [['cx', t.cx], ['cy', t.cy], ['w', t.w], ['h', t.h], ['r', t.rr], ['angle', t.rot]],
  };
};

export function parseNum(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  return parseFloat(t);
}
const show = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 1e6) / 1e6));

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, String(v));
  }
  el.append(...kids);
  return el;
}

/** Campo numérico que escribe en obj[key]; acepta coma decimal. */
/** Numeric field. `len`: a length, shown and typed in the display unit but stored in mm. */
function numField(label: string, get: () => number | undefined, set: (v: number) => void, hooks: EditorHooks, opts: { min?: number; len?: boolean } = {}) {
  const g = get();
  const input = h('input', { type: 'text', inputmode: 'decimal', value: show(g === undefined ? g : opts.len ? toU(g) : g) }) as HTMLInputElement;
  input.addEventListener('input', () => {
    const v = parseNum(input.value);
    const ok = v !== null && (opts.min === undefined || v >= opts.min);
    input.classList.toggle('bad', !ok);
    if (ok) { set(opts.len ? fromU(v!) : v!); hooks.changed(); }
  });
  return h('label', { class: 'field' }, h('span', {}, label), input);
}

function shapeBBoxCenter(s: Shape): { cx: number; cy: number; w: number; h: number } {
  if (s.type === 'polygon') {
    const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }
  if (s.type === 'circle') return { cx: s.cx, cy: s.cy, w: 2 * s.r, h: 2 * s.r };
  return { cx: s.cx, cy: s.cy, w: s.w, h: s.h };
}

/** Convierte una figura a otro tipo conservando posición y tamaño aproximados. */
export function convertShape<T extends Shape>(s: T, type: Shape['type']): Shape {
  const b = shapeBBoxCenter(s);
  const extra: any = 'name' in s ? { name: (s as any).name } : {};
  const angle = 'angle' in s ? (s as any).angle ?? 0 : 0;
  switch (type) {
    case 'circle': return { ...extra, type, cx: b.cx, cy: b.cy, r: Math.max(b.w, b.h) / 2 || 1 };
    case 'rect': return { ...extra, type, cx: b.cx, cy: b.cy, w: b.w || 1, h: b.h || 1, angle };
    case 'roundrect': return { ...extra, type, cx: b.cx, cy: b.cy, w: b.w || 1, h: b.h || 1, r: Math.min(b.w, b.h) / 5 || 0.5, angle };
    case 'polygon': {
      const w = b.w / 2 || 1, hh = b.h / 2 || 1;
      const pts: Pair[] = s.type === 'polygon' ? s.points : [[b.cx - w, b.cy - hh], [b.cx + w, b.cy - hh], [b.cx + w, b.cy + hh], [b.cx - w, b.cy + hh]];
      return s.type === 'polygon' && s.bulges ? { ...extra, type, points: pts, bulges: s.bulges } : { ...extra, type, points: pts };
    }
  }
}

function pointsText(pts: Pair[], bulges?: number[]) {
  return pts.map((p, i) => `${show(toU(p[0]))}; ${show(toU(p[1]))}` + (bulges?.[i] ? `; ${show(bulges[i])}` : '')).join('\n');
}
function parsePoints(t: string): { pts: Pair[]; bulges: number[] } | null {
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  const pts: Pair[] = [], bulges: number[] = [];
  for (const l of lines) {
    const parts = l.split(/[;\s\t]+/).filter(Boolean);
    if (parts.length !== 2 && parts.length !== 3) return null;
    const v = parts.map(parseNum);
    if (v.some((x) => x === null)) return null;
    pts.push([fromU(v[0]!), fromU(v[1]!)]); bulges.push(v[2] ?? 0);
  }
  return pts.length >= 2 ? { pts, bulges } : null;
}

function shapeFields(s: Shape, hooks: EditorHooks): HTMLElement {
  const grid = h('div', { class: 'grid' });
  if (s.type === 'polygon') {
    const ta = h('textarea', { class: 'pts', rows: Math.min(8, s.points.length + 1), spellcheck: 'false' }) as HTMLTextAreaElement;
    ta.value = pointsText(s.points, s.bulges);
    ta.addEventListener('input', () => {
      const r = parsePoints(ta.value);
      const ok = !!r && (r.pts.length >= 3 || r.bulges.some((b) => b !== 0));
      ta.classList.toggle('bad', !ok);
      if (ok) {
        s.points = r!.pts;
        if (r!.bulges.some((b) => b !== 0)) s.bulges = r!.bulges; else delete s.bulges;
        hooks.changed();
      }
    });
    grid.append(h('label', { class: 'field wide' }, h('span', { title: T().verticesTitle }, T().vertices), ta));
    return grid;
  }
  for (const [key, label] of PARAMS()[s.type]) {
    const positive = ['r', 'w', 'h'].includes(key);
    grid.append(numField(label, () => (s as any)[key], (v) => ((s as any)[key] = v), hooks, { len: key !== 'angle', ...(positive ? { min: key === 'r' && s.type === 'roundrect' ? 0 : 1e-9 } : {}) }));
  }
  return grid;
}

function outlineSelect(current: Shape['type'] | 'none', onChange: (t: Shape['type'] | 'none') => void) {
  const sel = h('select', {}) as HTMLSelectElement;
  for (const t of ['circle', 'rect', 'roundrect', 'polygon'] as const) sel.append(h('option', { value: t }, typeLabel(t)));
  sel.append(h('option', { value: 'none' }, T().noOutline));
  sel.value = current;
  sel.addEventListener('change', () => onChange(sel.value as Shape['type'] | 'none'));
  return sel;
}

/** Reference box for default positions: the outline, or 100 mm around the pivot when there is none. */
export const refShape = (s: Scenario): Shape => s.outline ?? { type: 'circle', cx: s.pivot.x, cy: s.pivot.y, r: 50 };

function typeSelect(current: Shape['type'], onChange: (t: Shape['type']) => void) {
  const sel = h('select', {}) as HTMLSelectElement;
  for (const t of ['circle', 'rect', 'roundrect', 'polygon'] as const) sel.append(h('option', { value: t }, typeLabel(t)));
  sel.value = current;
  sel.addEventListener('change', () => onChange(sel.value as Shape['type']));
  return sel;
}

export function renderEditor(root: HTMLElement, s: Scenario, hooks: EditorHooks, selected: Selection) {
  const rerender = () => renderEditor(root, s, hooks, selected);
  const structural = () => { rerender(); hooks.changed(); };
  const isSel = (sel: Selection) => JSON.stringify(sel) === JSON.stringify(selected);
  const card = (sel: Selection, ...kids: (Node | string)[]) => {
    const c = h('div', { class: 'card' + (isSel(sel) ? ' sel' : '') }, ...kids);
    c.addEventListener('focusin', () => { if (!isSel(sel)) { selected = sel; hooks.select(sel); root.querySelectorAll('.card.sel').forEach((e) => e.classList.remove('sel')); c.classList.add('sel'); } });
    return c;
  };
  root.innerHTML = '';

  // General
  root.append(
    h('h2', {}, T().rotation),
    h('div', { class: 'grid' },
      numField(T().pivotX, () => s.pivot.x, (v) => (s.pivot.x = v), hooks, { len: true }),
      numField(T().pivotY, () => s.pivot.y, (v) => (s.pivot.y = v), hooks, { len: true }),
      numField(T().startAngle, () => s.angles.start, (v) => (s.angles.start = v), hooks),
      numField(T().endAngle, () => s.angles.end, (v) => (s.angles.end = v), hooks),
    ),
  );

  // Contorno
  root.append(
    h('h2', {}, T().baseOutline),
    card({ kind: 'outline' },
      h('div', { class: 'row' }, outlineSelect(s.outline?.type ?? 'none', (t) => {
        if (t === 'none') s.outline = null;
        else s.outline = convertShape(s.outline ?? { type: 'circle', cx: s.pivot.x, cy: s.pivot.y, r: 50 }, t);
        structural();
      })),
      s.outline ? shapeFields(s.outline, hooks) : h('div', { class: 'hint' }, T().noOutlineHint),
    ),
  );

  // Figuras
  const addType = typeSelect('circle', () => {});
  root.append(h('h2', {}, T().features(s.features.length)));
  s.features.forEach((f, i) => {
    const name = h('input', { type: 'text', class: 'name', value: f.name ?? '' }) as HTMLInputElement;
    name.addEventListener('input', () => { f.name = name.value; hooks.changed(); });
    root.append(card({ kind: 'feature', i },
      h('div', { class: 'row' },
        name,
        typeSelect(f.type, (t) => { s.features[i] = convertShape(f, t) as Feature; structural(); }),
        h('button', { class: 'icon', title: T().duplicate, onclick: () => { const c = structuredClone(f); c.name = (f.name || `F${i + 1}`) + T().copySuffix; s.features.splice(i + 1, 0, c); selected = { kind: 'feature', i: i + 1 }; hooks.select(selected); structural(); } }, '⧉'),
        h('button', { class: 'icon', title: T().delete, onclick: () => { s.features.splice(i, 1); selected = null; hooks.select(null); structural(); } }, '✕'),
      ),
      shapeFields(f, hooks),
    ));
  });
  root.append(h('div', { class: 'row add' }, addType, h('button', {
    onclick: () => {
      const b = shapeBBoxCenter(refShape(s));
      const size = Math.max(1, Math.min(b.w, b.h) / 8);
      const base: Shape = { type: 'circle', cx: b.cx, cy: b.cy, r: size };
      const f = convertShape(base, addType.value as Shape['type']) as Feature;
      f.name = `F${s.features.length + 1}`;
      s.features.push(f);
      selected = { kind: 'feature', i: s.features.length - 1 }; hooks.select(selected);
      structural();
    },
  }, T().addFeature)));

  // Constraints
  root.append(h('h2', {}, T().constraints(s.constraints.length)));
  s.constraints.forEach((c, i) => {
    const name = h('input', { type: 'text', class: 'name', value: c.name ?? '' }) as HTMLInputElement;
    name.addEventListener('input', () => { c.name = name.value; hooks.changed(); });
    const kind = constraintKindSelect(kindOf(c), (k) => { s.constraints[i] = convertConstraint(c, k, refShape(s)); structural(); });
    let fields: HTMLElement, sideSel: HTMLSelectElement;
    if (isLine(c)) {
      sideSel = h('select', { title: T().sideTitle },
        h('option', { value: 'left' }, T().forbiddenLeft), h('option', { value: 'right' }, T().forbiddenRight)) as HTMLSelectElement;
      sideSel.value = c.side;
      sideSel.addEventListener('change', () => { c.side = sideSel.value as LineConstraint['side']; hooks.changed(); });
      if (c.angleMode) {
        const len = () => Math.hypot(c.p2[0] - c.p1[0], c.p2[1] - c.p1[1]) || 100;
        const ang = () => Math.atan2(c.p2[1] - c.p1[1], c.p2[0] - c.p1[0]) * 180 / Math.PI;
        const setP = (k: 0 | 1, v: number) => { const d = v - c.p1[k]; c.p1[k] = v; c.p2[k] += d; };
        fields = h('div', { class: 'grid' },
          numField(T().px, () => c.p1[0], (v) => setP(0, v), hooks, { len: true }),
          numField(T().py, () => c.p1[1], (v) => setP(1, v), hooks, { len: true }),
          numField(T().lineAngle, () => Math.round(ang() * 1e6) / 1e6, (v) => { const L = len(), a = v * Math.PI / 180; c.p2 = [c.p1[0] + L * Math.cos(a), c.p1[1] + L * Math.sin(a)]; }, hooks),
        );
      } else {
        fields = h('div', { class: 'grid g4' },
          numField('P1 X', () => c.p1[0], (v) => (c.p1[0] = v), hooks, { len: true }),
          numField('P1 Y', () => c.p1[1], (v) => (c.p1[1] = v), hooks, { len: true }),
          numField('P2 X', () => c.p2[0], (v) => (c.p2[0] = v), hooks, { len: true }),
          numField('P2 Y', () => c.p2[1], (v) => (c.p2[1] = v), hooks, { len: true }),
        );
      }
    } else {
      sideSel = h('select', {},
        h('option', { value: 'inside' }, T().forbidInside), h('option', { value: 'outside' }, T().forbidOutside)) as HTMLSelectElement;
      sideSel.value = c.forbid;
      sideSel.addEventListener('change', () => { c.forbid = sideSel.value as ShapeConstraint['forbid']; hooks.changed(); });
      fields = shapeFields(c.shape, hooks);
    }
    const flip = () => { if (isLine(c)) c.side = c.side === 'left' ? 'right' : 'left'; else c.forbid = c.forbid === 'inside' ? 'outside' : 'inside'; structural(); };
    root.append(card({ kind: 'constraint', i },
      h('div', { class: 'row' },
        name,
        kind,
        h('button', { class: 'icon', title: T().flipSide, onclick: flip }, '⇄'),
        h('button', { class: 'icon', title: T().duplicate, onclick: () => { const d = structuredClone(c); d.name = (c.name || `R${i + 1}`) + T().copySuffix; s.constraints.splice(i + 1, 0, d); structural(); } }, '⧉'),
        h('button', { class: 'icon', title: T().delete, onclick: () => { s.constraints.splice(i, 1); selected = null; hooks.select(null); structural(); } }, '✕'),
      ),
      fields,
      h('div', { class: 'row' }, sideSel),
    ));
  });
  const addKind = constraintKindSelect('line2p', () => {});
  root.append(h('div', { class: 'row add' }, addKind, h('button', {
    onclick: () => {
      const c = convertConstraint(null, addKind.value as ConstraintKind, refShape(s));
      c.name = `R${s.constraints.length + 1}`;
      s.constraints.push(c);
      selected = { kind: 'constraint', i: s.constraints.length - 1 }; hooks.select(selected);
      structural();
    },
  }, T().addConstraint)));
  if (s.constraints.length) root.append(
    h('div', { class: 'grid' },
      numField(T().freeRadius, () => s.freeRadius ?? 0, (v) => { if (v > 0) s.freeRadius = v; else delete s.freeRadius; }, hooks, { min: 0, len: true }),
    ),
    h('div', { class: 'hint' }, T().freeRadiusHint),
  );

  // Finishing: clearance to the constraints and corner rounding (0 = off)
  root.append(
    h('h2', {}, T().finishing),
    h('div', { class: 'grid' },
      numField(T().clearance, () => s.clearance ?? 0, (v) => { if (v > 0) s.clearance = v; else delete s.clearance; }, hooks, { min: 0, len: true }),
      numField(T().cornerRadius, () => s.cornerRadius ?? 0, (v) => { if (v > 0) s.cornerRadius = v; else delete s.cornerRadius; }, hooks, { min: 0, len: true }),
    ),
    h('div', { class: 'hint' }, T().finishingHint),
  );
  groupSections(root, ['rotation', 'outline', 'features', 'constraints', 'finishing']);
}

// ---------- Collapsible blocks ----------

const COLL_KEY = 'rotation-envelope:collapsed';
const collapsed = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(COLL_KEY) ?? '[]'); } catch { return []; } })());
const CHEVRON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Turns a section (an h2 followed by a body element) into a block that can be hidden from its header. */
export function makeBlock(section: HTMLElement, h2: HTMLElement, body: HTMLElement, key: string) {
  section.classList.add('blk');
  const btn = h('button', { class: 'collapse', type: 'button' });
  btn.innerHTML = CHEVRON;
  const head = h('div', { class: 'blk-head' });
  h2.replaceWith(head);
  head.append(h2, btn);
  const apply = () => {
    const c = collapsed.has(key);
    body.hidden = c;
    section.classList.toggle('collapsed', c);
    btn.setAttribute('aria-expanded', String(!c));
    btn.title = c ? T().expand : T().collapse;
  };
  head.addEventListener('click', () => {
    if (collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
    try { localStorage.setItem(COLL_KEY, JSON.stringify([...collapsed])); } catch { /* ignore */ }
    apply();
  });
  apply();
}

/** Groups the editor's children into blocks, one per h2. */
function groupSections(root: HTMLElement, keys: string[]) {
  const kids = [...root.children] as HTMLElement[];
  root.innerHTML = '';
  let body: HTMLElement | null = null, n = 0;
  for (const el of kids) {
    if (el.tagName === 'H2') {
      const sec = h('section', {});
      body = h('div', { class: 'blk-body' });
      sec.append(el, body);
      root.append(sec);
      makeBlock(sec, el, body, keys[n] ?? `block${n}`);
      n++;
    } else (body ?? root).append(el);
  }
}

export type ConstraintKind = 'line2p' | 'lineAngle' | Shape['type'];
const kindOf = (c: Constraint): ConstraintKind => (isLine(c) ? (c.angleMode ? 'lineAngle' : 'line2p') : c.shape.type);

function constraintKindSelect(current: ConstraintKind, onChange: (k: ConstraintKind) => void) {
  const sel = h('select', {}) as HTMLSelectElement;
  sel.append(h('option', { value: 'line2p' }, T().kindLine2p), h('option', { value: 'lineAngle' }, T().kindLineAngle));
  for (const t of ['circle', 'rect', 'roundrect', 'polygon'] as const) sel.append(h('option', { value: t }, typeLabel(t)));
  sel.value = current;
  sel.addEventListener('change', () => onChange(sel.value as ConstraintKind));
  return sel;
}

/** Builds a constraint of the requested kind, reusing what it can from the previous one. */
export function convertConstraint(prev: Constraint | null, k: ConstraintKind, outline: Shape): Constraint {
  const name = prev?.name;
  const ob = shapeBBoxCenter(outline);
  if (k === 'line2p' || k === 'lineAngle') {
    if (prev && isLine(prev)) return { ...prev, angleMode: k === 'lineAngle' };
    const b = prev && !isLine(prev) ? shapeBBoxCenter(prev.shape) : ob;
    const y = b.cy + b.h / 2;
    return { name, p1: [b.cx - b.w, y], p2: [b.cx + b.w, y], side: 'left', angleMode: k === 'lineAngle' };
  }
  if (prev && !isLine(prev)) return { ...prev, shape: convertShape(prev.shape, k) };
  const r = Math.max(1, Math.max(ob.w, ob.h) / 6);
  const base: Shape = { type: 'circle', cx: ob.cx + ob.w / 2 + r, cy: ob.cy + ob.h / 2 + r, r };
  return { kind: 'shape', name, shape: convertShape(base, k), forbid: 'inside' };
}
