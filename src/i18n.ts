import { UL, UL2 } from './units';
// Interface translations. English is the default; the choice is stored in localStorage.
export type Lang = 'en' | 'es';
const KEY = 'rotation-envelope:lang';

const en = {
  appTitle: 'Rotation envelope', tagline: 'Shape a part so it can turn without hitting anything',
  collapse: 'Hide', expand: 'Show', units: 'Units', themeDark: 'Dark mode', themeLight: 'Light mode', helpLink: 'Help', licence: 'MIT licence (open source)', helpTitle: 'How to use the app (opens in a new tab)',
  new: 'New', example: 'Example', open: 'Open…', save: 'Save…', importDxf: 'Import DXF…', importDxfTitle: 'Import outline and features from a DXF',
  exportDxf: 'Export DXF…', exportDxfTitle: 'Save the resulting shape as a DXF (layers: RESULT, FEATURES, OUTLINE, CONSTRAINTS, PIVOT)',
  exportDxfEmpty: 'There is no closed result to export: the constraints do not enclose the piece, or nothing fits.',
  result: 'Result', manualMeasures: 'Manual measurements',
  jsonAdvanced: 'JSON (advanced)', applyJson: 'Apply JSON',
  help: `<p>Units in mm, angles in degrees (positive = counter-clockwise). Geometry is given with the piece at 0°.</p>
<ul><li><b>pivot</b>: <code>{"x":0,"y":0}</code> rotation point.</li>
<li><b>angles</b>: <code>{"start":0,"end":90}</code> rotation range.</li>
<li><b>outline</b>: base outline (any shape).</li>
<li><b>features</b>: list of internal features, with optional <code>name</code>.</li>
<li><b>constraints</b>: lines <code>{"name","p1":[x,y],"p2":[x,y],"side":"left|right"}</code>. <code>side</code> is the forbidden side looking from p1 to p2. Or closed shapes <code>{"kind":"shape","shape":{…},"forbid":"inside|outside"}</code>.</li>
<li><b>tolerance</b> (optional): max error when discretising arcs, 0.001 mm by default.</li></ul>
<p>Shapes:</p>
<ul><li><code>{"type":"circle","cx","cy","r"}</code></li><li><code>{"type":"rect","cx","cy","w","h","angle"}</code></li>
<li><code>{"type":"roundrect","cx","cy","w","h","r","angle"}</code></li><li><code>{"type":"polygon","points":[[x,y],…],"bulges":[…]}</code> (bulges optional, DXF style)</li></ul>`,
  play: 'Animate the rotation', angle: 'Angle', view: 'View',
  viewTitle: 'World: the piece rotates and constraints stay fixed. Piece: the piece stays fixed and the constraints rotate.',
  viewWorld: 'World (piece rotates)', viewPiece: 'Piece (surroundings rotate)',
  showOriginal: 'Original outline', showRemoved: 'Removed area', showSweep: 'Sweep', showDims: 'Dimensions',
  showDimsTitle: 'Distance from each feature to the edge of the required shape',
  measure: '📏 Measure', measureTitle: 'Measure distances (M key)', fit: 'Fit', fitTitle: 'Fit to view (double-click on the drawing)',
  language: 'Language',
  // summary
  areaOriginal: 'Original area', areaShape: 'Required shape area', areaRemoved: 'Removed area', range: 'Rotation range',
  noPiece: 'Nothing is left: the whole outline enters a forbidden zone at some point of the rotation.',
  cutWarn: (n: number) => `⚠ ${n} feature${n > 1 ? 's are' : ' is'} cut by the trimming.`,
  thFeature: 'Feature', thState: 'Status', get thEdge() { return `To edge (${UL()})`; }, thEdgeTitle: 'Minimum distance from the feature to the edge of the required shape',
  get thClear() { return `Min. clearance (${UL()})`; }, thClearTitle: 'Minimum distance to any constraint over the whole rotation, and the angle where it happens',
  ok: 'OK', cut: 'Cut', cutBy: (w: string) => `by ${w}`, cutZero: '0 (cut)', loses: (a: string, w: string) => `Loses ${a} ${UL2()} · by ${w}`,
  atAngle: (c: string, a: string) => `${c} at ${a}°`, outlineWord: 'outline', roundingWord: 'corner rounding', freeRoundingWord: 'available-area rounding',
  get freeRadius() { return `Available area corner radius (${UL()})`; }, freeRadiusHint: 'Rounds the corners of the free space that the constraints leave (e.g. the inner corners of a housing, or where two walls meet). 0 = sharp.',
  finishing: 'Finishing', get clearance() { return `Clearance to constraints (${UL()})`; }, get cornerRadius() { return `Rounding radius (${UL()})`; },
  finishingHint: 'Clearance: minimum gap the piece keeps to every constraint during the whole rotation. Rounding radius: rounds the convex corners of the result (it only removes material); concave corners stay sharp because rounding them would enter a forbidden zone. 0 = off.',
  finishingSummary: (c: string, r: string) => `Clearance ${c} ${UL()} · rounding radius ${r} ${UL()}`,
  // drawing
  legendShape: 'Required shape', legendRemoved: 'Removed area', legendConstraint: 'Constraint (hatched = forbidden)', legendCut: 'Cut feature', legendClearance: 'Clearance (dotted)',
  pivot: 'pivot', centerOf: (n: string) => `centre of ${n}`, vertexOf: (n: string) => `vertex of ${n}`, cornerOf: (n: string) => `corner of ${n}`,
  shapeCorner: 'corner of the shape', originalOutline: 'original outline', shapeEdge: 'edge of the shape', perpTo: (w: string) => `perpendicular to ${w}`,
  statusWorld: (x: string, y: string, px: string, py: string) => `World x=${x} y=${y} ${UL()}   ·   Piece (at 0°) x=${px} y=${py} ${UL()}`,
  statusPiece: (x: string, y: string) => `Piece (at 0°) x=${x} y=${y} ${UL()}`, snapTo: 'Snap', distance: 'Distance',
  manualHint: 'Press “Measure” (or the M key) and click two points on the drawing. It snaps to centres, corners, edges and perpendiculars. Esc cancels.',
  clearAll: 'Clear all', delete: 'Delete', duplicate: 'Duplicate', copySuffix: ' (copy)',
  // editor
  rotation: 'Rotation', pivotX: 'Pivot X', pivotY: 'Pivot Y', startAngle: 'Start angle °', endAngle: 'End angle °',
  baseOutline: 'Base outline', noOutline: 'None (largest that fits)', noOutlineHint: 'The piece will be the largest region that never enters a forbidden zone. The constraints must enclose it on all sides.',
  unbounded: 'With no base outline the piece is not enclosed on all sides: add constraints that close it (or an outline). The drawing is clipped to a working box.', features: (n: number) => `Internal features (${n})`, addFeature: '+ Add feature',
  constraints: (n: number) => `Constraints (${n})`, addConstraint: '+ Add constraint', kindLine2p: 'Line (two points)', kindLineAngle: 'Line (point + angle)',
  px: 'Point X', py: 'Point Y', lineAngle: 'Angle °', forbidInside: 'Forbidden inside', forbidOutside: 'Forbidden outside',
  dxfConstraintIn: 'Constraint (forbidden inside)', dxfConstraintOut: 'Constraint (forbidden outside)',
  sideTitle: 'Forbidden side, looking from point 1 to point 2', forbiddenLeft: 'Forbidden on the left', forbiddenRight: 'Forbidden on the right', flipSide: 'Flip forbidden side (left/right or inside/outside)',
  typeCircle: 'Circle', typeRect: 'Rectangle', typeRoundrect: 'Rounded rect.', typePolygon: 'Polygon',
  cx: 'Centre X', cy: 'Centre Y', r: 'Radius', w: 'Width', h: 'Height', rr: 'Corner radius', rot: 'Rotation °',
  vertices: 'Vertices (x; y; optional bulge), one per line',
  verticesTitle: 'The optional third value is the bulge of the segment to the next vertex: tan(arc angle / 4), positive = counter-clockwise (as in DXF).',
  // errors
  mustBeNumber: (w: string) => `${w} must be a number`, mustBePositive: (w: string) => `${w} must be > 0`, jsonObject: 'The JSON must be an object',
  missing: (w: string) => `Missing "${w}"`, needPoints: (w: string) => `${w}.points needs at least 3 points`, bulgeCount: (w: string) => `${w}.bulges needs one value per vertex`,
  badType: (w: string) => `${w}.type must be circle, rect, roundrect or polygon`, badSide: (w: string) => `${w}.side must be "left" or "right"`, badForbid: (w: string) => `${w}.forbid must be "inside" or "outside"`,
  samePoints: (n: string) => `Constraint "${n}" has both points equal`, cannotOpen: (f: string, e: string) => `Could not open ${f}: ${e}`,
  // dxf
  dxfImport: (f: string) => `Import ${f}`, dxfUnits: 'File units:', dxfScale: 'mm per unit', dxfUse: 'Use', dxfName: 'Name', dxfType: 'Type', dxfSize: 'Size (mm)', dxfLayer: 'Layer',
  dxfOutline: 'Outline', dxfFeature: 'Feature', dxfReplace: 'Replace the features', dxfAdd: 'Add to current features',
  dxfPivot: 'Put the pivot at the centre of the outline', dxfKeep: 'Existing constraints and the rotation range are kept; imported constraints are added. Geometry is taken as drawn, with the piece at 0°. Without an outline row, the current outline is kept.',
  cancel: 'Cancel', import: 'Import', dxfChooseOutline: 'Choose which entity is the outline, or use “Add to current features”.',
  dxfNoLoops: (f: string) => `${f} has no closed outlines that can be imported.`, dxfCannotRead: (f: string, e: string) => `Could not read ${f}: ${e}`,
  vertices_n: (n: number, arcs: boolean) => `${n} vertices${arcs ? ' with arcs' : ''}`, at: 'at',
  unitsNone: 'unitless (mm assumed)', unitsIn: 'inches', unitsFt: 'feet', unitsMm: 'mm', unitsCm: 'cm', unitsM: 'm', unitsDm: 'dm',
  dxfBadUnits: (u: number) => `Units $INSUNITS=${u} not recognised; mm assumed.`, dxfBinary: (l: number) => `Invalid DXF near line ${l} (is it a binary DXF?)`,
  dxfNoEntities: 'The DXF has no ENTITIES section', dxfOpen: (n: number) => `${n} open path${n > 1 ? 's do' : ' does'} not form a closed outline and ${n > 1 ? 'are' : 'is'} ignored.`,
  dxfIgnored: (l: string) => `Unsupported entities ignored: ${l}.`,
  // example
  exBore: 'Bore', exWindow: 'Window', exSlot: 'Slot', exMagnet: 'Sensor magnet', exCable: 'Cable passage', exHousing: 'Housing', exLid: 'Lid', exPin: 'Stop pin', exRib: 'Rib',
};

type Dict = typeof en;

const es: Dict = {
  appTitle: 'Envolvente de rotación', tagline: 'Da forma a una pieza para que pueda girar sin chocar',
  collapse: 'Ocultar', expand: 'Mostrar', units: 'Unidades', themeDark: 'Modo oscuro', themeLight: 'Modo claro', helpLink: 'Ayuda', licence: 'Licencia MIT (código abierto)', helpTitle: 'Cómo usar la app (se abre en otra pestaña)',
  new: 'Nuevo', example: 'Ejemplo', open: 'Abrir…', save: 'Guardar…', importDxf: 'Importar DXF…', importDxfTitle: 'Importar contorno y figuras desde un DXF',
  exportDxf: 'Exportar DXF…', exportDxfTitle: 'Guardar la forma resultante como DXF (capas: RESULT, FEATURES, OUTLINE, CONSTRAINTS, PIVOT)',
  exportDxfEmpty: 'No hay un resultado cerrado que exportar: las restricciones no encierran la pieza o no cabe nada.',
  result: 'Resultado', manualMeasures: 'Medidas manuales',
  jsonAdvanced: 'JSON (avanzado)', applyJson: 'Aplicar JSON',
  help: `<p>Unidades en mm, ángulos en grados (positivo = antihorario). La geometría se describe con la pieza a 0°.</p>
<ul><li><b>pivot</b>: <code>{"x":0,"y":0}</code> punto de giro.</li>
<li><b>angles</b>: <code>{"start":0,"end":90}</code> rango de giro.</li>
<li><b>outline</b>: contorno base (cualquier figura).</li>
<li><b>features</b>: lista de figuras interiores, con <code>name</code> opcional.</li>
<li><b>constraints</b>: rectas <code>{"name","p1":[x,y],"p2":[x,y],"side":"left|right"}</code>. <code>side</code> es el lado prohibido mirando de p1 a p2. O formas cerradas <code>{"kind":"shape","shape":{…},"forbid":"inside|outside"}</code>.</li>
<li><b>tolerance</b> (opcional): error máximo al discretizar arcos, por defecto 0.001 mm.</li></ul>
<p>Figuras:</p>
<ul><li><code>{"type":"circle","cx","cy","r"}</code></li><li><code>{"type":"rect","cx","cy","w","h","angle"}</code></li>
<li><code>{"type":"roundrect","cx","cy","w","h","r","angle"}</code></li><li><code>{"type":"polygon","points":[[x,y],…],"bulges":[…]}</code> (bulges opcionales, como en DXF)</li></ul>`,
  play: 'Animar el giro', angle: 'Ángulo', view: 'Vista',
  viewTitle: 'Mundo: gira la pieza y las restricciones quedan fijas. Pieza: la pieza queda fija y giran las restricciones.',
  viewWorld: 'Mundo (gira la pieza)', viewPiece: 'Pieza (gira el entorno)',
  showOriginal: 'Contorno original', showRemoved: 'Zona eliminada', showSweep: 'Barrido', showDims: 'Cotas',
  showDimsTitle: 'Distancia de cada figura al borde de la forma necesaria',
  measure: '📏 Medir', measureTitle: 'Medir distancias (tecla M)', fit: 'Encuadrar', fitTitle: 'Encuadrar (doble clic en el dibujo)',
  language: 'Idioma',
  areaOriginal: 'Área original', areaShape: 'Área de la forma necesaria', areaRemoved: 'Área eliminada', range: 'Rango de giro',
  noPiece: 'No queda pieza: todo el contorno invade alguna zona prohibida durante el giro.',
  cutWarn: (n: number) => `⚠ ${n} figura${n > 1 ? 's quedan cortadas' : ' queda cortada'} por el recorte.`,
  thFeature: 'Figura', thState: 'Estado', get thEdge() { return `Al borde (${UL()})`; }, thEdgeTitle: 'Distancia mínima de la figura al borde de la forma necesaria',
  get thClear() { return `Holgura mín. (${UL()})`; }, thClearTitle: 'Distancia mínima a cualquier restricción durante todo el giro, y el ángulo en que ocurre',
  ok: 'OK', cut: 'Cortada', cutBy: (w: string) => `por ${w}`, cutZero: '0 (cortada)', loses: (a: string, w: string) => `Pierde ${a} ${UL2()} · por ${w}`,
  atAngle: (c: string, a: string) => `${c} a ${a}°`, outlineWord: 'contorno', roundingWord: 'redondeo de vértices', freeRoundingWord: 'redondeo del área disponible',
  get freeRadius() { return `Radio del área disponible (${UL()})`; }, freeRadiusHint: 'Redondea las esquinas del hueco que dejan libre las restricciones (por ejemplo, las esquinas interiores de un alojamiento o donde se juntan dos paredes). 0 = esquinas vivas.',
  finishing: 'Acabado', get clearance() { return `Holgura a las restricciones (${UL()})`; }, get cornerRadius() { return `Radio de redondeo (${UL()})`; },
  finishingHint: 'Holgura: separación mínima que la pieza mantiene con todas las restricciones durante todo el giro. Radio de redondeo: redondea los vértices convexos del resultado (solo quita material); los cóncavos quedan vivos porque redondearlos invadiría una zona prohibida. 0 = desactivado.',
  finishingSummary: (c: string, r: string) => `Holgura ${c} ${UL()} · radio de redondeo ${r} ${UL()}`,
  legendShape: 'Forma necesaria', legendRemoved: 'Zona eliminada', legendConstraint: 'Restricción (zona prohibida rayada)', legendCut: 'Figura cortada', legendClearance: 'Holgura (punteado)',
  pivot: 'pivote', centerOf: (n: string) => `centro de ${n}`, vertexOf: (n: string) => `vértice de ${n}`, cornerOf: (n: string) => `esquina de ${n}`,
  shapeCorner: 'esquina de la forma', originalOutline: 'contorno original', shapeEdge: 'borde de la forma', perpTo: (w: string) => `perpendicular a ${w}`,
  statusWorld: (x: string, y: string, px: string, py: string) => `Mundo x=${x} y=${y} ${UL()}   ·   Pieza (a 0°) x=${px} y=${py} ${UL()}`,
  statusPiece: (x: string, y: string) => `Pieza (a 0°) x=${x} y=${y} ${UL()}`, snapTo: 'Ajuste', distance: 'Distancia',
  manualHint: 'Pulsa «Medir» (o la tecla M) y haz clic en dos puntos del dibujo. Se ajusta a centros, esquinas, bordes y perpendiculares. Esc cancela.',
  clearAll: 'Borrar todas', delete: 'Borrar', duplicate: 'Duplicar', copySuffix: ' (copia)',
  rotation: 'Giro', pivotX: 'Pivote X', pivotY: 'Pivote Y', startAngle: 'Ángulo inicial °', endAngle: 'Ángulo final °',
  baseOutline: 'Contorno base', noOutline: 'Ninguno (lo más grande que quepa)', noOutlineHint: 'La pieza será la región más grande que nunca entre en una zona prohibida. Las restricciones deben encerrarla por todos lados.',
  unbounded: 'Sin contorno base la pieza no queda encerrada por todos lados: añade restricciones que la cierren (o un contorno). El dibujo se recorta a una caja de trabajo.', features: (n: number) => `Figuras interiores (${n})`, addFeature: '+ Añadir figura',
  constraints: (n: number) => `Restricciones (${n})`, addConstraint: '+ Añadir restricción', kindLine2p: 'Recta (dos puntos)', kindLineAngle: 'Recta (punto + ángulo)',
  px: 'Punto X', py: 'Punto Y', lineAngle: 'Ángulo °', forbidInside: 'Prohibido dentro', forbidOutside: 'Prohibido fuera',
  dxfConstraintIn: 'Restricción (prohibido dentro)', dxfConstraintOut: 'Restricción (prohibido fuera)',
  sideTitle: 'Lado prohibido, mirando del punto 1 al punto 2', forbiddenLeft: 'Prohibido a la izquierda', forbiddenRight: 'Prohibido a la derecha', flipSide: 'Invertir lado prohibido (izquierda/derecha o dentro/fuera)',
  typeCircle: 'Círculo', typeRect: 'Rectángulo', typeRoundrect: 'Rect. redondeado', typePolygon: 'Polígono',
  cx: 'Centro X', cy: 'Centro Y', r: 'Radio', w: 'Ancho', h: 'Alto', rr: 'Radio esq.', rot: 'Giro °',
  vertices: 'Vértices (x; y; bulge opcional), uno por línea',
  verticesTitle: 'El tercer valor opcional es el bulge del tramo hacia el siguiente vértice: tan(ángulo del arco / 4), positivo = antihorario (como en DXF).',
  mustBeNumber: (w: string) => `${w} debe ser un número`, mustBePositive: (w: string) => `${w} debe ser > 0`, jsonObject: 'El JSON debe ser un objeto',
  missing: (w: string) => `Falta "${w}"`, needPoints: (w: string) => `${w}.points necesita al menos 3 puntos`, bulgeCount: (w: string) => `${w}.bulges debe tener un valor por vértice`,
  badType: (w: string) => `${w}.type debe ser circle, rect, roundrect o polygon`, badSide: (w: string) => `${w}.side debe ser "left" o "right"`, badForbid: (w: string) => `${w}.forbid debe ser "inside" o "outside"`,
  samePoints: (n: string) => `La restricción "${n}" tiene los dos puntos iguales`, cannotOpen: (f: string, e: string) => `No se pudo abrir ${f}: ${e}`,
  dxfImport: (f: string) => `Importar ${f}`, dxfUnits: 'Unidades del archivo:', dxfScale: 'mm por unidad', dxfUse: 'Uso', dxfName: 'Nombre', dxfType: 'Tipo', dxfSize: 'Medidas (mm)', dxfLayer: 'Capa',
  dxfOutline: 'Contorno', dxfFeature: 'Figura', dxfReplace: 'Reemplazar las figuras', dxfAdd: 'Añadir a las figuras actuales',
  dxfPivot: 'Poner el pivote en el centro del contorno', dxfKeep: 'Se mantienen las restricciones existentes y el rango de giro; las restricciones importadas se añaden. La geometría se toma tal como está dibujada, con la pieza a 0°. Si ninguna fila es el contorno, se conserva el actual.',
  cancel: 'Cancelar', import: 'Importar', dxfChooseOutline: 'Elige qué entidad es el contorno, o usa «Añadir a las figuras actuales».',
  dxfNoLoops: (f: string) => `${f} no contiene contornos cerrados que se puedan importar.`, dxfCannotRead: (f: string, e: string) => `No se pudo leer ${f}: ${e}`,
  vertices_n: (n: number, arcs: boolean) => `${n} vértices${arcs ? ' con arcos' : ''}`, at: 'en',
  unitsNone: 'sin unidades (se asume mm)', unitsIn: 'pulgadas', unitsFt: 'pies', unitsMm: 'mm', unitsCm: 'cm', unitsM: 'm', unitsDm: 'dm',
  dxfBadUnits: (u: number) => `Unidades $INSUNITS=${u} no reconocidas; se asume mm.`, dxfBinary: (l: number) => `DXF no válido cerca de la línea ${l} (¿es un DXF binario?)`,
  dxfNoEntities: 'El DXF no tiene sección ENTITIES', dxfOpen: (n: number) => `${n} trazo${n > 1 ? 's' : ''} abierto${n > 1 ? 's' : ''} no forma${n > 1 ? 'n' : ''} un contorno cerrado y se ignora${n > 1 ? 'n' : ''}.`,
  dxfIgnored: (l: string) => `Entidades no soportadas, ignoradas: ${l}.`,
  exBore: 'Taladro', exWindow: 'Ventana', exSlot: 'Colisa', exMagnet: 'Imán del sensor', exCable: 'Paso de cable', exHousing: 'Carcasa', exLid: 'Tapa', exPin: 'Pasador de tope', exRib: 'Nervio',
};

const dicts: Record<Lang, Dict> = { en, es };
let lang: Lang = (() => {
  try { const v = localStorage.getItem(KEY); return v === 'es' || v === 'en' ? v : 'en'; } catch { return 'en'; }
})();

/** Current dictionary. Use as `T().key` or `T().fn(args)`. */
export const T = (): Dict => dicts[lang];
export const getLang = () => lang;
export function setLang(l: Lang) { lang = l; try { localStorage.setItem(KEY, l); } catch { /* ignore */ } }

/** Fills static text: data-i18n (textContent), data-i18n-html (innerHTML), data-i18n-title (title). */
export function applyStatic(root: ParentNode = document) {
  const d = T() as any;
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = d[el.dataset.i18n!]));
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => (el.innerHTML = d[el.dataset.i18nHtml!]));
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => (el.title = d[el.dataset.i18nTitle!]));
  document.documentElement.lang = lang;
  document.title = d.appTitle;
}
