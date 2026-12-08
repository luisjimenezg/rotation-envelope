// Ventana de importación DXF: elegir qué entidades son contorno y figuras.
import { parseDxf, scaleShape, type DxfResult } from './dxf';
import type { Scenario, Shape, Feature } from './geometry';
import { T } from './i18n';
import { typeLabel } from './editor';


function describe(s: Shape): string {
  const f = (v: number) => (Math.round(v * 1000) / 1000).toString();
  switch (s.type) {
    case 'circle': return `Ø${f(2 * s.r)} ${T().at} (${f(s.cx)}, ${f(s.cy)})`;
    case 'rect': return `${f(s.w)}×${f(s.h)} ${T().at} (${f(s.cx)}, ${f(s.cy)})${s.angle ? `, ${f(s.angle)}°` : ''}`;
    case 'roundrect': return `${f(s.w)}×${f(s.h)} R${f(s.r)} ${T().at} (${f(s.cx)}, ${f(s.cy)})${s.angle ? `, ${f(s.angle)}°` : ''}`;
    case 'polygon': return T().vertices_n(s.points.length, !!s.bulges);
  }
}

async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf = new TextDecoder('utf-8').decode(buf);
  return utf.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf;
}

export async function importDxf(file: File, current: Scenario, done: (s: Scenario) => void, fail: (msg: string) => void) {
  let res: DxfResult;
  try { res = parseDxf(await readText(file)); }
  catch (e: any) { fail(T().dxfCannotRead(file.name, e?.message ?? String(e))); return; }
  if (!res.shapes.length) { fail(`${T().dxfNoLoops(file.name)} ${res.warnings.join(' ')}`); return; }

  const t = T();
  const dlg = document.createElement('dialog');
  dlg.className = 'import';
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  dlg.innerHTML = `
    <h2>${esc(t.dxfImport(file.name))}</h2>
    <div class="row wrap">
      <label>${t.dxfUnits} <b>${esc(res.unitName)}</b></label>
      <label>${t.dxfScale} <input type="text" id="dxScale" value="${res.unitScale}" size="6" /></label>
    </div>
    ${res.warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
    <div class="tablewrap"><table>
      <tr><th></th><th>${t.dxfUse}</th><th>${t.dxfName}</th><th>${t.dxfType}</th><th>${t.dxfSize}</th><th>${t.dxfLayer}</th></tr>
      ${res.shapes.map((s, i) => `<tr>
        <td><input type="checkbox" data-inc="${i}" checked /></td>
        <td><select data-role="${i}"><option value="outline"${i === 0 ? ' selected' : ''}>${t.dxfOutline}</option><option value="feature"${i ? ' selected' : ''}>${t.dxfFeature}</option><option value="cin">${t.dxfConstraintIn}</option><option value="cout">${t.dxfConstraintOut}</option></select></td>
        <td><input type="text" data-name="${i}" value="${esc(i === 0 ? t.dxfOutline : `${s.layer && s.layer !== '0' ? s.layer : typeLabel(s.shape.type)} ${i}`)}" /></td>
        <td>${typeLabel(s.shape.type)}</td><td data-desc="${i}">${esc(describe(s.shape))}</td><td>${esc(s.layer)}</td></tr>`).join('')}
    </table></div>
    <div class="row wrap">
      <label><input type="radio" name="dxMode" value="replace" checked /> ${t.dxfReplace}</label>
      <label><input type="radio" name="dxMode" value="add" /> ${t.dxfAdd}</label>
    </div>
    <div class="row wrap"><label><input type="checkbox" id="dxPivot" /> ${t.dxfPivot}</label></div>
    <p class="hint">${t.dxfKeep}</p>
    <div class="row wrap end"><button id="dxCancel">${t.cancel}</button><button id="dxOk" class="primary">${t.import}</button></div>`;
  document.body.append(dlg);
  dlg.showModal();
  const q = <T extends Element>(sel: string) => dlg.querySelector(sel) as T;

  const scaled = (i: number): Shape => {
    const k = parseFloat((q<HTMLInputElement>('#dxScale').value || '1').replace(',', '.'));
    return scaleShape(res.shapes[i].shape, (isFinite(k) && k > 0 ? k : 1) / res.unitScale);
  };
  q<HTMLInputElement>('#dxScale').addEventListener('input', () => res.shapes.forEach((_, i) => (q(`[data-desc="${i}"]`).textContent = describe(scaled(i)))));
  // un único contorno
  dlg.querySelectorAll<HTMLSelectElement>('[data-role]').forEach((sel) => sel.addEventListener('change', () => {
    if (sel.value !== 'outline') return;
    dlg.querySelectorAll<HTMLSelectElement>('[data-role]').forEach((o) => { if (o !== sel && o.value === 'outline') o.value = 'feature'; });
  }));
  const close = () => { dlg.close(); dlg.remove(); };
  q('#dxCancel').addEventListener('click', close);
  dlg.addEventListener('cancel', close);
  q('#dxOk').addEventListener('click', () => {
    const mode = q<HTMLInputElement>('input[name="dxMode"]:checked').value;
    const s: Scenario = structuredClone(current);
    if (mode === 'replace') s.features = [];
    let outline: Shape | null = null;
    res.shapes.forEach((_, i) => {
      if (!q<HTMLInputElement>(`[data-inc="${i}"]`).checked) return;
      const sh = scaled(i);
      const name = q<HTMLInputElement>(`[data-name="${i}"]`).value;
      const role = q<HTMLSelectElement>(`[data-role="${i}"]`).value;
      if (role === 'outline') outline = sh;
      else if (role === 'cin' || role === 'cout') s.constraints.push({ kind: 'shape', name, shape: sh, forbid: role === 'cin' ? 'inside' : 'outside' });
      else s.features.push({ ...sh, name } as Feature);
    });
    if (outline) s.outline = outline;
    if (q<HTMLInputElement>('#dxPivot').checked && s.outline) {
      const o = s.outline as Shape;
      if (o.type === 'polygon') {
        const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]);
        s.pivot = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      } else s.pivot = { x: o.cx, y: o.cy };
    }
    close();
    done(s);
  });
}

