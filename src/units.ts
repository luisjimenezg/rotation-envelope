// Display units. Geometry, JSON files and tolerances are always in mm; only what the user sees and types
// is converted. The choice is stored in localStorage.
export type Unit = 'mm' | 'in';
const KEY = 'rotation-envelope:units';
let unit: Unit = (() => { try { return localStorage.getItem(KEY) === 'in' ? 'in' : 'mm'; } catch { return 'mm'; } })();

export const getUnit = () => unit;
export function setUnit(u: Unit) { unit = u; try { localStorage.setItem(KEY, u); } catch { /* ignore */ } }
/** mm per display unit. */
export const unitFactor = () => (unit === 'in' ? 25.4 : 1);
export const UL = () => unit;
export const UL2 = () => `${unit}²`;
export const toU = (mm: number) => mm / unitFactor();
export const fromU = (v: number) => v * unitFactor();
const fmt = (v: number, d: number) => (Math.abs(v) < 1e-12 ? 0 : v).toFixed(d);
/** Length in display units; inches get one more decimal. */
export const fmtLen = (mm: number, d = 2) => fmt(toU(mm), unit === 'in' ? d + 1 : d);
export const fmtArea = (mm2: number, d = 2) => fmt(mm2 / unitFactor() ** 2, unit === 'in' ? d + 2 : d);
