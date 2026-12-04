// Export einer Arbeit mit Klemmbausteinen: entweder "ein Stück" (alle Steine verschmolzen, ohne Spiel dazwischen)
// oder "einzeln" (jeder Stein mit seinen Aufsätzen flach nebeneinander auf dem Druckbett, zum Zusammenstecken).
// Beim Export bekommt jeder Stein die Passung zum Passwert der Arbeit. Dazu die Passprobe.
import type { Bed, Box3 } from './bed';
import { DEFAULT_BRICK, FIT_NUMBERS, PLAY, fitOfNumber, makeBrickPart, rebuildBrick, studOfNumber, type BrickSpec } from './bricks';
import { partBounds, type Part } from './model3d';
import { buildFinal, type FinalModel } from './printExport';

export type BrickLayout = 'single' | 'one';

export const hasBricks = (parts: Part[]): boolean => parts.some((p) => p.brick && !p.hole);

const TOUCH = 0.05;
const GAP = 4; // Abstand zwischen den Stücken auf dem Bett

/** Gemeinsamer Rauminhalt der Umgebungsquader (-1, wenn sie sich nicht berühren). */
function overlap(a: Box3, b: Box3): number {
  let v = 1;
  for (let k = 0; k < 3; k++) {
    const d = Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]);
    if (d < -TOUCH) return -1;
    v *= Math.max(d, TOUCH);
  }
  return v;
}

/**
 * Welche Körper gehören beim Drucken zusammen? Jeder Stein ist ein Stück; alles andere (Aufsätze, Löcher) hängt an dem
 * Stein, den es am meisten berührt; was keinen Stein berührt, bildet mit Berührendem eigene Stücke.
 */
export function brickGroups(parts: Part[]): Part[][] {
  const bricks = parts.filter((p) => p.brick && !p.hole);
  const groups: Part[][] = bricks.map((b) => [b]);
  const box = new Map(parts.map((p) => [p.id, partBounds(p)]));
  let rest = parts.filter((p) => !bricks.includes(p));
  const attach = (): void => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const p of rest) {
        let best: { g: Part[]; v: number } | null = null;
        for (const g of groups) {
          const v = Math.max(...g.map((q) => overlap(box.get(p.id)!, box.get(q.id)!)));
          if (v >= 0 && (!best || v > best.v)) best = { g, v };
        }
        if (best) {
          best.g.push(p);
          rest = rest.filter((q) => q !== p);
          changed = true;
        }
      }
    }
  };
  attach();
  while (rest.length) {
    groups.push([rest[0]]);
    rest = rest.slice(1);
    attach();
  }
  return groups.filter((g) => g.some((p) => !p.hole));
}

/** Stücke nebeneinander auf das Bett legen (Reihen, jedes auf z = 0) und zu einem Netz zusammenfassen. */
export function arrange(models: FinalModel[], bed: Bed): FinalModel {
  const bounds = models.map((m) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.pos.length; i++) {
      const k = i % 3;
      min[k] = Math.min(min[k], m.pos[i]);
      max[k] = Math.max(max[k], m.pos[i]);
    }
    return { min, max };
  });
  const place: [number, number][] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  let width = 0;
  for (const b of bounds) {
    const w = b.max[0] - b.min[0];
    const d = b.max[1] - b.min[1];
    if (x > 0 && x + w > bed.width - 2 * GAP) {
      x = 0;
      y += row + GAP;
      row = 0;
    }
    place.push([x, y]);
    width = Math.max(width, x + w);
    x += w + GAP;
    row = Math.max(row, d);
  }
  const depth = y + row;
  const pos: number[] = [];
  const idx: number[] = [];
  const components: Box3[] = [];
  models.forEach((m, n) => {
    const b = bounds[n];
    const shift = [place[n][0] - width / 2 - b.min[0], depth / 2 - place[n][1] - b.max[1], -b.min[2]];
    const base = pos.length / 3;
    for (let i = 0; i < m.pos.length; i++) pos.push(m.pos[i] + shift[i % 3]);
    for (const j of m.idx) idx.push(j + base);
    for (const c of m.components) components.push({ min: [c.min[0] + shift[0], c.min[1] + shift[1], c.min[2] + shift[2]], max: [c.max[0] + shift[0], c.max[1] + shift[1], c.max[2] + shift[2]] });
  });
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx), components };
}

/**
 * Jeden Stein neu erzeugen: mit der Passung, und bei "ein Stück" ohne Spiel an den Seiten; dort werden gestapelte Steine
 * (nicht auf dem Bett) massiv, denn ihr Hohlraum wäre vom Stein darunter verschlossen.
 */
export async function fittedParts(parts: Part[], fit: number, layout: BrickLayout = 'single', studD = studOfNumber(undefined)): Promise<Part[]> {
  const one = layout === 'one';
  return Promise.all(parts.map((p) => (p.brick ? rebuildBrick(p, fit, one ? 0 : PLAY, one && p.z > TOUCH, studD) : Promise.resolve(p))));
}

/** Das endgültige Netz einer Arbeit mit Steinen und die Körper, mit denen es gebaut wurde (für die Druckprüfung). */
export async function buildBrickModel(parts: Part[], bed: Bed, layout: BrickLayout, fit: number, studD = studOfNumber(undefined)): Promise<{ parts: Part[]; model: FinalModel | null | 'error' }> {
  if (layout === 'one') {
    const used = await fittedParts(parts, fit, 'one', studD);
    return { parts: used, model: await buildFinal(used) };
  }
  const used = await fittedParts(parts, fit, 'single', studD);
  const models: FinalModel[] = [];
  for (const group of brickGroups(used)) {
    const m = await buildFinal(group);
    if (m === 'error') return { parts: used, model: 'error' };
    if (m) models.push(m);
  }
  return { parts: used, model: models.length ? arrange(models, bed) : null };
}

/** Passprobe (Unterseite): fünf 2 x 2 Steine nebeneinander, von links (locker, Nummer 1) nach rechts (fest, Nummer 5); die Nummer sind die Mulden vorn. */
export async function fitTest(bed: Bed): Promise<FinalModel | null | 'error'> {
  const spec: BrickSpec = { ...DEFAULT_BRICK, rows: ['oo', 'oo'] };
  return testRow(bed, (n) => makeBrickPart(spec, fitOfNumber(n), PLAY, n));
}

/** Noppen-Passprobe: fünf flache 2 x 2 Platten, von links (dünne Noppen, Nummer 1) nach rechts (dicke, Nummer 5). */
export async function studTest(bed: Bed): Promise<FinalModel | null | 'error'> {
  const spec: BrickSpec = { ...DEFAULT_BRICK, rows: ['oo', 'oo'], height: 'plate' };
  return testRow(bed, (n) => makeBrickPart(spec, 0, PLAY, n, false, studOfNumber(n)));
}

async function testRow(bed: Bed, make: (n: number) => Promise<Part>): Promise<FinalModel | null | 'error'> {
  const models: FinalModel[] = [];
  for (const n of FIT_NUMBERS) {
    const m = await buildFinal([await make(n)]);
    if (!m || m === 'error') return 'error';
    models.push(m);
  }
  return arrange(models, bed);
}
