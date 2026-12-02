// Klemmbausteine im üblichen Noppenraster (8 mm, passt zu LEGO-Steinen; "LEGO" ist eine Marke, daher in der App
// "Klemmbausteine"). Der Aufbau eines Steins (Raster zum Antippen, Höhe, Form) und die Rechnung fürs Einrasten sind
// reine Logik; die Geometrie entsteht mit manifold (geschlossene Körper).
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { loadManifold, meshPart } from './csg';
import type { Part } from './model3d';

export const PITCH = 8; // Noppenabstand
export const PLAY = 0.1; // Spiel je Außenseite: ein 2 x 4 Stein ist 15,8 x 31,8 mm
export const STUD_D = 4.8;
export const STUD_H = 1.8;
export const WALL = 1.5;
export const CEIL = 1.0; // Deckel über dem Hohlraum
export const TUBE_OD = 6.5; // Rohre unter Steinen ab 2 x 2: klemmen die Noppen darunter
export const TUBE_ID = 4.8;
export const PIN_D = 3.0; // Zapfen unter einreihigen Steinen
export const HOLE_D = 4.9; // Loch quer durch den Stein
export const HOLE_Z = 5.8; // Mitte des Lochs über der Unterseite
const SLOPE_LIP = 2.0; // Höhe der vorderen Kante eines Dachsteins
export const MAX_CELLS = 8;
// Passwert: die Nummer des Probesteins, der am besten klemmt (die Lehrkraft nennt sie den Kindern).
// 1 = locker ... 3 = Grundmaß ... 5 = fest; jede Nummer ist 0,05 mm Passung (positiv = klemmt fester).
export const FIT_NUMBERS = [1, 2, 3, 4, 5];
export const FIT_DEFAULT = 3;
export const FIT_STEP = 0.05;

/** Passung in mm zur Nummer (fehlt sie oder ist sie ungültig: Grundmaß). */
export function fitOfNumber(n: number | undefined): number {
  const v = typeof n === 'number' && FIT_NUMBERS.includes(n) ? n : FIT_DEFAULT;
  return Math.round((v - FIT_DEFAULT) * FIT_STEP * 100) / 100;
}

export type BrickHeight = 'plate' | 'brick' | 'tall';
export type BrickForm = 'normal' | 'round' | 'slope';

export interface BrickSpec {
  /** Zeilen von hinten nach vorn: '.' leer, 'o' Stein mit Noppe, 'x' Stein ohne Noppe (glatt) */
  rows: string[];
  height: BrickHeight;
  form: BrickForm;
  hole: boolean;
}

export const BODY_HEIGHT: Record<BrickHeight, number> = { plate: 3.2, brick: 9.6, tall: 19.2 };
export const bodyHeight = (s: BrickSpec): number => BODY_HEIGHT[s.height];

export const DEFAULT_BRICK: BrickSpec = { rows: ['oooo', 'oooo'], height: 'brick', form: 'normal', hole: false };

/** Vorlagen für die Größe (Höhe und Form wählt man darunter). */
export const PRESETS: { label: string; rows: string[] }[] = [
  { label: '1 × 1', rows: ['o'] },
  { label: '1 × 2', rows: ['oo'] },
  { label: '1 × 4', rows: ['oooo'] },
  { label: '2 × 2', rows: ['oo', 'oo'] },
  { label: '2 × 4', rows: ['oooo', 'oooo'] },
  { label: '4 × 4', rows: ['oooo', 'oooo', 'oooo', 'oooo'] },
  { label: 'Ecke', rows: ['oo', 'o.'] },
  { label: 'Glatt', rows: ['xx', 'xx'] },
];

/**
 * Wählt das Kind eine Form oder das Loch, passt sich der Rest an, damit ein Stein entsteht: rund = volles Quadrat,
 * Dach = volles Rechteck mit mindestens 2 Reihen und kein Plattenmaß, Loch = eckiger Stein.
 */
export function adaptSpec(s: BrickSpec, changed: 'form' | 'hole' | 'height'): BrickSpec {
  const out: BrickSpec = { ...s, rows: trimRows(s.rows) };
  const { nx, ny } = gridSize(out);
  const full = (w: number, d: number): string[] => Array.from({ length: d }, () => 'o'.repeat(w));
  if (changed === 'form' && out.form !== 'normal') out.hole = false;
  if (changed === 'form' && out.form === 'round' && brickProblem(out)) {
    const n = Math.max(nx, ny) >= 3 ? 4 : Math.max(nx, ny) === 1 ? 1 : 2;
    out.rows = full(n, n);
  }
  if (changed === 'form' && out.form === 'slope') {
    if (out.height === 'plate') out.height = 'brick';
    if (brickProblem(out)) out.rows = full(Math.max(1, nx || 2), Math.max(2, Math.min(MAX_CELLS, ny)));
  }
  if (changed === 'hole' && out.hole) {
    out.form = 'normal';
    if (out.height === 'plate') out.height = 'brick';
  }
  if (changed === 'height' && out.height === 'plate') {
    out.hole = false;
    if (out.form === 'slope') out.form = 'normal';
  }
  return out;
}

/** Leere Zeilen und Spalten am Rand entfernen. */
export function trimRows(rows: string[]): string[] {
  const used = rows.map((r) => [...r].map((c) => c !== '.'));
  const rowHas = used.map((r) => r.some(Boolean));
  const first = rowHas.indexOf(true);
  if (first < 0) return [];
  const last = rowHas.lastIndexOf(true);
  const cols = used.flatMap((r) => r.map((v, i) => (v ? i : -1)).filter((i) => i >= 0));
  const lo = Math.min(...cols);
  const hi = Math.max(...cols);
  return rows.slice(first, last + 1).map((r) => r.padEnd(hi + 1, '.').slice(lo, hi + 1));
}

export function gridSize(s: BrickSpec): { nx: number; ny: number } {
  return { nx: s.rows[0]?.length ?? 0, ny: s.rows.length };
}

const filled = (s: BrickSpec, c: number, r: number): boolean => {
  const ch = s.rows[r]?.[c];
  return ch === 'o' || ch === 'x';
};

/** Belegte Felder (Spalte, Zeile) mit Mitte im Stein: x nach rechts, y nach hinten (Zeile 0 ist hinten). */
export function cells(s: BrickSpec): { c: number; r: number; x: number; y: number; stud: boolean }[] {
  const { nx, ny } = gridSize(s);
  const out: { c: number; r: number; x: number; y: number; stud: boolean }[] = [];
  for (let r = 0; r < ny; r++)
    for (let c = 0; c < nx; c++) {
      if (!filled(s, c, r)) continue;
      const x = (c - nx / 2 + 0.5) * PITCH;
      const y = (ny / 2 - r - 0.5) * PITCH;
      // Dachstein: Noppen nur in der hinteren Reihe, davor beginnt die Schräge
      let stud = s.rows[r][c] === 'o' && (s.form !== 'slope' || r === 0);
      if (stud && s.form === 'round') stud = Math.hypot(x, y) <= (nx * PITCH) / 2 - STUD_D / 4;
      out.push({ c, r, x, y, stud });
    }
  return out;
}

/** Kann aus diesen Angaben ein Stein werden? Sonst ein Satz für das Kind, was fehlt. */
export function brickProblem(s: BrickSpec): string | null {
  const list = cells(s);
  if (!list.length) return 'Tippe Felder an: Dort kommt der Stein hin.';
  const { nx, ny } = gridSize(s);
  if (nx > MAX_CELLS || ny > MAX_CELLS) return `Ein Stein kann höchstens ${MAX_CELLS} × ${MAX_CELLS} Felder groß sein.`;
  // alle Felder hängen zusammen (über Kanten)
  const seen = new Set<string>([`${list[0].c},${list[0].r}`]);
  const queue = [list[0]];
  while (queue.length) {
    const a = queue.pop()!;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${a.c + dc},${a.r + dr}`;
      const b = list.find((q) => q.c === a.c + dc && q.r === a.r + dr);
      if (b && !seen.has(key)) {
        seen.add(key);
        queue.push(b);
      }
    }
  }
  if (seen.size < list.length) return 'Die Felder hängen nicht zusammen. Verbinde sie mit einer Seite.';
  const full = list.length === nx * ny;
  if (s.form === 'round' && !(full && nx === ny && [1, 2, 4].includes(nx))) return 'Runde Steine gibt es in 1 × 1, 2 × 2 und 4 × 4. Fülle ein solches Quadrat.';
  if (s.form === 'slope' && !(full && ny >= 2)) return 'Ein Dachstein braucht ein volles Rechteck, mindestens 2 Reihen tief.';
  if (s.form === 'slope' && s.height === 'plate') return 'Ein Dachstein braucht einen Stein, keine Platte.';
  if (s.hole && s.form !== 'normal') return 'Ein Loch gibt es nur bei eckigen Steinen.';
  if (s.hole && s.height === 'plate') return 'Ein Loch braucht einen Stein, keine Platte.';
  return null;
}

/** Kurze Bezeichnung, z. B. "2 × 4 Stein". */
export function describeBrick(s: BrickSpec): string {
  const { nx, ny } = gridSize(s);
  if (!nx) return '';
  const a = Math.min(nx, ny);
  const b = Math.max(nx, ny);
  const name = s.form === 'round' ? 'Rundstein' : s.form === 'slope' ? 'Dachstein' : s.height === 'plate' ? 'Platte' : s.height === 'tall' ? 'hoher Stein' : 'Stein';
  return `${a} × ${b} ${name}`;
}

// ---------- Geometrie ----------
/**
 * Baut den Körper. `fit` = Passung in mm (positiv = klemmt fester: dickere Noppen und Rohre, dickere Wand),
 * `play` = Spiel an den Außenseiten (0, wenn mehrere Steine zu einem Stück verschmelzen sollen),
 * `marks` = so viele kleine Mulden an der Vorderseite (um die Steine der Passprobe auseinanderzuhalten),
 * `massive` = ohne Hohlraum unten (gestapelte Steine in "ein Stück": sonst entstünden eingeschlossene Hohlräume).
 */
function build(m: ManifoldToplevel, s: BrickSpec, fit: number, play: number, marks: number, massive: boolean): Manifold {
  const owned: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  try {
    const { nx, ny } = gridSize(s);
    const H = bodyHeight(s);
    const T = WALL + fit / 2;
    // Hohlraum unten: bis unter den Deckel; bei einem Stein mit Loch nur flach, darüber ist er massiv (sonst entstünden eingeschlossene Hohlräume)
    const roof = s.hole ? HOLE_Z - HOLE_D / 2 - 0.6 : H - CEIL;
    const list = cells(s);
    const cylinder = (h: number, d: number, x: number, y: number, z: number, seg = 40): Manifold => keep(keep(m.Manifold.cylinder(h, d / 2, d / 2, seg)).translate(x, y, z));
    const union = (items: Manifold[]): Manifold => (items.length === 1 ? items[0] : keep(m.Manifold.union(items)));

    let outer: Manifold;
    let cavity: Manifold;
    if (s.form === 'round') {
      const R = (nx * PITCH) / 2 - play;
      outer = keep(m.Manifold.cylinder(H, R, R, 64));
      const round = keep(keep(m.Manifold.cylinder(H - CEIL + 0.01, R - T, R - T, 64)).translate(0, 0, -0.01));
      // dazu Platz für die Noppen des Steins darunter, auch wenn sie in die Wand reichen
      cavity = union([round, ...list.filter((c) => c.stud).map((c) => cylinder(H - CEIL + 0.01, STUD_D, c.x, c.y, -0.01))]);
    } else if (s.form === 'slope') {
      const w = (nx * PITCH) / 2 - play;
      const y0 = -(ny * PITCH) / 2 + play; // vorn
      const y1 = (ny * PITCH) / 2 - play; // hinten
      const ys = (ny * PITCH) / 2 - PITCH; // hier beginnt die Schräge
      const surface = (y: number): number => SLOPE_LIP + ((H - SLOPE_LIP) * (y - y0)) / (ys - y0);
      const prism = (half: number, profile: [number, number][]): Manifold => keep(m.Manifold.hull(profile.flatMap(([y, z]) => [[-half, y, z], [half, y, z]] as [number, number, number][])));
      outer = prism(w, [[y0, 0], [y1, 0], [y1, H], [ys, H], [y0, SLOPE_LIP]]);
      const yf = y0 + T;
      const z = (v: number): number => Math.max(0.2, v);
      cavity = prism(w - T, [[yf, -0.01], [y1 - T, -0.01], [y1 - T, H - CEIL], [ys, H - CEIL - 0.2], [yf, z(surface(yf) - CEIL - 0.2)]]);
    } else {
      const squares: CrossSection[] = list.map((c) => keep(keep(m.CrossSection.square([PITCH, PITCH], true)).translate(c.x, c.y)));
      let footprint = keep(m.CrossSection.union(squares));
      if (play > 0) footprint = keep(footprint.offset(-play, 'Miter'));
      outer = keep(footprint.extrude(H));
      const inner = keep(footprint.offset(-T, 'Miter'));
      cavity = keep(keep(inner.extrude(roof + 0.01)).translate(0, 0, -0.01));
    }
    const body = massive ? outer : keep(outer.subtract(cavity));

    // Rohre an Ecken, um die vier Felder liegen; Zapfen zwischen zwei Feldern einer einzelnen Reihe
    const ribs: Manifold[] = [];
    const tubeAt = (i: number, j: number): boolean => i > 0 && j > 0 && i < nx && j < ny && filled(s, i - 1, j - 1) && filled(s, i, j - 1) && filled(s, i - 1, j) && filled(s, i, j);
    const vx = (i: number): number => (i - nx / 2) * PITCH;
    const vy = (j: number): number => (ny / 2 - j) * PITCH;
    for (let i = 1; i < nx; i++)
      for (let j = 1; j < ny; j++)
        if (tubeAt(i, j)) ribs.push(keep(cylinder(roof + 0.01, TUBE_OD + fit, vx(i), vy(j), 0).subtract(cylinder(H, TUBE_ID, vx(i), vy(j), -0.5))));
    for (const c of list) {
      if (filled(s, c.c + 1, c.r) && !tubeAt(c.c + 1, c.r) && !tubeAt(c.c + 1, c.r + 1)) ribs.push(cylinder(roof + 0.01, PIN_D + fit, vx(c.c + 1), c.y, 0));
      if (filled(s, c.c, c.r + 1) && !tubeAt(c.c, c.r + 1) && !tubeAt(c.c + 1, c.r + 1)) ribs.push(cylinder(roof + 0.01, PIN_D + fit, c.x, vy(c.r + 1), 0));
    }

    const holes: Manifold[] = [];
    if (s.hole) {
      const xs = nx === 1 ? [0] : Array.from({ length: nx - 1 }, (_, i) => vx(i + 1));
      const zs = s.height === 'tall' ? [HOLE_Z, HOLE_Z + BODY_HEIGHT.brick] : [HOLE_Z];
      const along = (len: number, d: number, x: number, z: number): Manifold => keep(keep(keep(m.Manifold.cylinder(len, d / 2, d / 2, 32, true)).rotate(90, 0, 0)).translate(x, 0, z));
      for (const x of xs)
        for (const z of zs) holes.push(along(ny * PITCH + 4, HOLE_D, x, z));
    }

    const solid: Manifold[] = [body];
    if (ribs.length) solid.push(keep(union(ribs).intersect(outer))); // nichts ragt aus dem Stein heraus
    const studs = list.filter((c) => c.stud).map((c) => cylinder(STUD_H + 0.01, STUD_D + fit, c.x, c.y, H - 0.01));
    if (studs.length) solid.push(union(studs));
    let result = union(solid);
    for (let i = 0; i < marks; i++) {
      const x = (i - (marks - 1) / 2) * 2.4;
      const front = -(ny * PITCH) / 2 + play;
      holes.push(keep(keep(keep(m.Manifold.cylinder(1, 0.7, 0.7, 24, true)).rotate(90, 0, 0)).translate(x, front, H / 2)));
    }
    if (holes.length) result = keep(result.subtract(union(holes)));
    owned.splice(owned.indexOf(result), 1); // das Ergebnis behält der Aufrufer
    return result;
  } finally {
    owned.forEach((x) => x.delete());
  }
}

/** Neuen Stein als Körper (Netz) erzeugen, Mitte im Ursprung, auf dem Bett. */
export async function makeBrickPart(spec: BrickSpec, fit = 0, play = PLAY, marks = 0, massive = false): Promise<Part> {
  const m = await loadManifold();
  const s: BrickSpec = { ...spec, rows: trimRows(spec.rows) };
  const man = build(m, s, fit, play, marks, massive);
  try {
    const p = meshPart(man);
    return { ...p, x: 0, y: 0, z: 0, brick: s, tag: 'brick' };
  } finally {
    man.delete();
  }
}

/** Denselben Stein (Platz und Drehung wie `p`) neu erzeugen, z. B. mit der Passung beim Export. */
export async function rebuildBrick(p: Part, fit: number, play = PLAY, massive = false): Promise<Part> {
  const fresh = await makeBrickPart(p.brick!, fit, play, 0, massive);
  return { ...fresh, id: p.id, x: p.x, y: p.y, z: p.z, rot: p.rot };
}

// ---------- Einrasten und Stapeln ----------
const quarter = (rot: number): number => ((Math.round(rot / 90) * 90) % 360 + 360) % 360;

/** Steine drehen sich in Vierteldrehungen und rasten mit den Noppen auf dem 8-mm-Raster ein. */
export function snapBrick<P extends Part>(p: P): P {
  if (!p.brick) return p;
  const rot = quarter(p.rot);
  const { nx, ny } = gridSize(p.brick);
  const turned = rot % 180 === 90;
  const fw = (turned ? ny : nx) * PITCH;
  const fd = (turned ? nx : ny) * PITCH;
  const snap1 = (v: number, size: number): number => Math.round((v - size / 2) / PITCH) * PITCH + size / 2;
  return { ...p, rot, x: snap1(p.x, fw), y: snap1(p.y, fd) };
}

/** Mitten der belegten Felder eines Steins im Raum (bei Dachsteinen nur die hintere Reihe: dort kann etwas aufliegen). */
export function deckCells(p: Part): [number, number][] {
  if (!p.brick) return [];
  const a = (p.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return cells(p.brick)
    .filter((q) => p.brick!.form !== 'slope' || q.r === 0)
    .map((q) => [p.x + q.x * c - q.y * s, p.y + q.x * s + q.y * c]);
}

/** Liegt der Punkt (x, y) über einem Feld des Steins? */
export function coversPoint(p: Part, x: number, y: number): boolean {
  return deckCells(p).some(([cx, cy]) => Math.abs(x - cx) <= PITCH / 2 + 1e-6 && Math.abs(y - cy) <= PITCH / 2 + 1e-6);
}

/** Oberseite des Steins ohne die Noppen: darauf sitzt ein Stein oder Aufsatz. */
export const deckZ = (p: Part): number => p.z + (p.brick ? bodyHeight(p.brick) : p.h);

/** Teilen sich zwei Steine mindestens ein Feld (in der Draufsicht)? */
export function sharesCell(a: Part, b: Part): boolean {
  const bs = deckCells(b);
  return deckCells(a).some(([x, y]) => bs.some(([u, v]) => Math.abs(x - u) < PITCH / 2 && Math.abs(y - v) < PITCH / 2));
}
