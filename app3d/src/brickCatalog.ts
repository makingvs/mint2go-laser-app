// Auswahl im Stein-Fenster: zuerst die Art, dann nur Größen und Höhen, die es für diese Art gibt. Jede angebotene
// Kombination ergibt einen gültigen Stein, damit sich nie etwas von selbst ändert. Reine Logik (testbar).
import { trimRows, type BrickForm, type BrickHeight, type BrickSpec } from './bricks';

export type BrickKind = 'stein' | 'platte' | 'glatt' | 'dach' | 'rund' | 'loch' | 'eigen';

export interface BrickSize {
  label: string;
  rows: string[];
}

export interface KindInfo {
  kind: BrickKind;
  label: string;
  form: BrickForm;
  hole: boolean;
  /** leer = "Selbst bauen" (freies Raster) */
  sizes: BrickSize[];
  /** von flach nach hoch; die Auswahl erscheint nur bei mehr als einer Höhe */
  heights: BrickHeight[];
  /** Beispiel für das Bild der Art und Start, wenn noch nichts gewählt war */
  start: { size: string; height: BrickHeight };
}

export const HEIGHT_LABEL: Record<BrickHeight, string> = { plate: 'Flach', brick: 'Normal', tall: 'Doppelt' };
const ORDER: BrickHeight[] = ['plate', 'brick', 'tall'];

/** `deep` Reihen mit je `wide` Feldern; die Bezeichnung nennt wie bei Steinen die kleinere Zahl zuerst. */
const size = (deep: number, wide: number, ch = 'o'): BrickSize => ({
  label: `${Math.min(deep, wide)} × ${Math.max(deep, wide)}`,
  rows: Array.from({ length: deep }, () => ch.repeat(wide)),
});

const CORNER: BrickSize = { label: 'Ecke', rows: ['oo', 'o.'] };
const STANDARD: BrickSize[] = [size(1, 1), size(1, 2), size(1, 3), size(1, 4), size(2, 2), size(2, 3), size(2, 4), size(4, 4), CORNER];

export const KINDS: KindInfo[] = [
  { kind: 'stein', label: 'Stein', form: 'normal', hole: false, sizes: STANDARD, heights: ['brick', 'tall'], start: { size: '2 × 4', height: 'brick' } },
  { kind: 'platte', label: 'Platte', form: 'normal', hole: false, sizes: STANDARD, heights: ['plate'], start: { size: '2 × 4', height: 'plate' } },
  { kind: 'glatt', label: 'Glatt', form: 'normal', hole: false, sizes: [size(1, 1, 'x'), size(1, 2, 'x'), size(1, 4, 'x'), size(2, 2, 'x'), size(2, 4, 'x')], heights: ['plate'], start: { size: '2 × 4', height: 'plate' } },
  // Dachsteine sind immer 2 Reihen tief (hinten Noppen, davor die Schräge); die Größen unterscheiden sich in der Breite
  { kind: 'dach', label: 'Dach', form: 'slope', hole: false, sizes: [size(2, 1), size(2, 2), size(2, 4)], heights: ['brick', 'tall'], start: { size: '2 × 2', height: 'brick' } },
  { kind: 'rund', label: 'Rund', form: 'round', hole: false, sizes: [size(1, 1), size(2, 2), size(4, 4)], heights: ['plate', 'brick'], start: { size: '2 × 2', height: 'brick' } },
  { kind: 'loch', label: 'Mit Loch', form: 'normal', hole: true, sizes: [size(1, 2), size(1, 4), size(2, 2), size(2, 4)], heights: ['brick'], start: { size: '1 × 4', height: 'brick' } },
  { kind: 'eigen', label: 'Selbst bauen', form: 'normal', hole: false, sizes: [], heights: ['plate', 'brick', 'tall'], start: { size: '', height: 'brick' } },
];

export const kindInfo = (kind: BrickKind): KindInfo => KINDS.find((k) => k.kind === kind)!;

const same = (a: string[], b: string[]): boolean => a.join('/') === b.join('/');
const hasRows = (kind: BrickKind, rows: string[]): boolean => kindInfo(kind).sizes.some((s) => same(s.rows, rows));

/** Zu welcher Art gehört ein Stein (z. B. beim Ändern oder bei älteren Arbeiten)? */
export function kindOf(s: BrickSpec): BrickKind {
  if (s.form === 'slope') return 'dach';
  if (s.form === 'round') return 'rund';
  if (s.hole) return 'loch';
  const rows = trimRows(s.rows);
  if (s.height === 'plate') return hasRows('glatt', rows) ? 'glatt' : hasRows('platte', rows) ? 'platte' : 'eigen';
  return hasRows('stein', rows) ? 'stein' : 'eigen';
}

/** Größen zur Auswahl. Hat der Stein eine Größe, die es nicht in der Liste gibt (ältere Arbeit), bleibt sie wählbar. */
export function sizesFor(kind: BrickKind, current?: BrickSpec): BrickSize[] {
  const list = kindInfo(kind).sizes;
  if (kind === 'eigen' || !current || kindOf(current) !== kind || hasRows(kind, trimRows(current.rows))) return list;
  return [...list, { label: 'Wie jetzt', rows: trimRows(current.rows) }];
}

export function heightsFor(kind: BrickKind, current?: BrickSpec): BrickHeight[] {
  const list = kindInfo(kind).heights;
  if (!current || kindOf(current) !== kind || list.includes(current.height)) return list;
  return ORDER.filter((h) => h === current.height || list.includes(h));
}

/**
 * Der Stein, mit dem eine Art beginnt. `before` = was vorher gewählt war: dieselbe Art bleibt unverändert, bei einer
 * anderen Art bleiben Größe und Höhe erhalten, wenn es sie dort gibt. "Selbst bauen" übernimmt einen eckigen Grundriss.
 */
export function startSpec(kind: BrickKind, before?: BrickSpec): BrickSpec {
  if (before && kindOf(before) === kind) return { ...before, rows: trimRows(before.rows) };
  const info = kindInfo(kind);
  const height = before && info.heights.includes(before.height) ? before.height : info.start.height;
  const base = { height, form: info.form, hole: info.hole };
  if (kind === 'eigen') return { ...base, rows: before && before.form === 'normal' ? trimRows(before.rows) : [] };
  const wanted = before ? kindInfo(kindOf(before)).sizes.find((s) => same(s.rows, trimRows(before.rows)))?.label : undefined;
  const pick = info.sizes.find((s) => s.label === wanted) ?? info.sizes.find((s) => s.label === info.start.size)!;
  return { ...base, rows: pick.rows };
}

/** Überschrift im Fenster, z. B. "2 × 4 Dachstein" oder "Eckplatte". */
export function brickTitle(s: BrickSpec): string {
  const kind = kindOf(s);
  const rows = trimRows(s.rows);
  if (kind === 'eigen') return 'Eigener Stein';
  const flat = s.height === 'plate';
  if (same(rows, CORNER.rows) && (kind === 'stein' || kind === 'platte')) return flat ? 'Eckplatte' : 'Eckstein';
  const nx = rows[0]?.length ?? 0;
  const ny = rows.length;
  const name = {
    stein: s.height === 'tall' ? 'hoher Stein' : 'Stein',
    platte: 'Platte',
    glatt: 'glatte Platte',
    dach: s.height === 'tall' ? 'hoher Dachstein' : 'Dachstein',
    rund: flat ? 'runde Platte' : 'Rundstein',
    loch: 'Lochstein',
  }[kind];
  return `${Math.min(nx, ny)} × ${Math.max(nx, ny)} ${name}`;
}
