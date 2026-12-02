// Fenster "Stein bauen": im Raster antippen, wo der Stein ist (Noppe, glatt, leer), dazu Höhe, Form und Loch.
import { button, h, overlay } from '../../src/dom';
import { ICONS } from '../../src/icons';
import { DEFAULT_BRICK, FIT_NUMBERS, MAX_CELLS, PRESETS, adaptSpec, brickProblem, describeBrick, trimRows, type BrickForm, type BrickHeight, type BrickSpec } from './bricks';

const HEIGHTS: [BrickHeight, string][] = [['plate', 'Platte'], ['brick', 'Stein'], ['tall', 'Doppelt']];
const FORMS: [BrickForm, string][] = [['normal', 'Eckig'], ['round', 'Rund'], ['slope', 'Dach']];
const NEXT: Record<string, string> = { '.': 'o', o: 'x', x: '.' };
const CELL_LABEL: Record<string, string> = { '.': 'leer', o: 'Noppe', x: 'glatt' };

/** Angaben mittig in ein volles Raster legen (zum Antippen). */
function toGrid(rows: string[]): string[][] {
  const grid = Array.from({ length: MAX_CELLS }, () => Array<string>(MAX_CELLS).fill('.'));
  const t = trimRows(rows);
  const top = Math.floor((MAX_CELLS - t.length) / 2);
  const left = Math.floor((MAX_CELLS - (t[0]?.length ?? 0)) / 2);
  t.forEach((r, y) => [...r].forEach((c, x) => (grid[top + y][left + x] = c)));
  return grid;
}

/**
 * Passwert eingeben (1–5), die Zahl nennt die Lehrperson. Nichts ist vorausgewählt, der Haken geht erst nach dem
 * Antippen einer Zahl. null = abgebrochen.
 */
export function openFitNumber(current?: number): Promise<number | null> {
  return new Promise((resolve) => {
    const o = overlay('overlay-dim');
    const panel = h('div', 'panel fit-panel');
    let value = current;
    const done = (v: number | null) => {
      o.close();
      resolve(v);
    };
    const ok = button('btn send', ICONS.check, () => value !== undefined && done(value), 'Fertig');
    const head = h('div', 'panel-head');
    head.append(button('btn', ICONS.cross, () => done(null), 'Schließen'), h('div', 'brick-title', 'Passwert'), h('div', 'spacer'), ok);
    const row = h('div', 'fit-row');
    const chips = FIT_NUMBERS.map((n) => {
      const b = button('fit-chip', String(n), () => {
        value = n;
        refresh();
      }, `Passwert ${n}`);
      row.append(b);
      return b;
    });
    const refresh = (): void => {
      chips.forEach((b, i) => b.classList.toggle('active', FIT_NUMBERS[i] === value));
      ok.disabled = value === undefined;
    };
    panel.append(head, h('div', 'fit-note', 'Welche Zahl hat dir deine Lehrperson genannt?'), row);
    o.root.append(panel);
    refresh();
  });
}

/** Liefert die Angaben des Steins oder null (abgebrochen). */
export function openBrickDesigner(initial: BrickSpec = DEFAULT_BRICK): Promise<BrickSpec | null> {
  return new Promise((resolve) => {
    const o = overlay('overlay-dim');
    const panel = h('div', 'panel brick-panel');
    let grid = toGrid(initial.rows);
    let height = initial.height;
    let form = initial.form;
    let hole = initial.hole;
    const spec = (): BrickSpec => ({ rows: trimRows(grid.map((r) => r.join(''))), height, form, hole });
    const done = (v: BrickSpec | null) => {
      o.close();
      resolve(v);
    };

    const title = h('div', 'brick-title');
    const note = h('div', 'brick-note');
    const ok = button('btn send', ICONS.check, () => {
      const s = spec();
      if (!brickProblem(s)) return done(s);
      note.classList.remove('shake');
      void note.offsetWidth;
      note.classList.add('shake');
    }, 'Fertig');
    const head = h('div', 'panel-head');
    head.append(button('btn', ICONS.cross, () => done(null), 'Schließen'), title, h('div', 'spacer'), ok);

    const board = h('div', 'brick-board');
    const cellButtons: HTMLButtonElement[][] = grid.map((row, y) =>
      row.map((_, x) => {
        const b = button('brick-cell', '', () => {
          grid[y][x] = NEXT[grid[y][x]];
          refresh();
        });
        board.append(b);
        return b;
      }),
    );

    const options = h('div', 'brick-options');
    const group = (cls: string, caption = ''): HTMLElement => {
      if (caption) options.append(h('div', 'brick-caption', caption));
      const g = h('div', `brick-group ${cls}`);
      options.append(g);
      return g;
    };
    // Form, Höhe oder Loch ändern: der Rest passt sich an (z. B. Rund -> volles Quadrat)
    const change = (what: 'form' | 'hole' | 'height'): void => {
      const s = adaptSpec(spec(), what);
      if (s.rows.join() !== spec().rows.join()) grid = toGrid(s.rows);
      ({ height, form, hole } = s);
      refresh();
    };
    const chip = (parent: HTMLElement, label: string, onTap: () => void): HTMLButtonElement => {
      const b = button('brick-chip', label, onTap, label);
      parent.append(b);
      return b;
    };
    const presets = group('presets', 'Größe');
    for (const p of PRESETS)
      chip(presets, p.label, () => {
        grid = toGrid(p.rows);
        change('form');
      });
    const heightRow = group('', 'Höhe');
    const heightChips = HEIGHTS.map(([v, label]) =>
      chip(heightRow, label, () => {
        height = v;
        change('height');
      }),
    );
    const formRow = group('', 'Form');
    const formChips = FORMS.map(([v, label]) =>
      chip(formRow, label, () => {
        form = v;
        change('form');
      }),
    );
    const extraRow = group('', 'Extra');
    const holeChip = chip(extraRow, 'Loch', () => {
      hole = !hole;
      change('hole');
    });
    chip(extraRow, 'Leeren', () => {
      grid = toGrid([]);
      refresh();
    });

    const body = h('div', 'brick-body');
    body.append(board, options);
    panel.append(head, body, note);
    o.root.append(panel);

    function refresh(): void {
      grid.forEach((row, y) =>
        row.forEach((c, x) => {
          const b = cellButtons[y][x];
          b.className = `brick-cell ${c === '.' ? 'empty' : c === 'o' ? 'stud' : 'smooth'}`;
          b.setAttribute('aria-label', `Feld ${x + 1}, ${y + 1}: ${CELL_LABEL[c]}`);
        }),
      );
      heightChips.forEach((b, i) => b.classList.toggle('active', HEIGHTS[i][0] === height));
      formChips.forEach((b, i) => b.classList.toggle('active', FORMS[i][0] === form));
      holeChip.classList.toggle('active', hole);
      const s = spec();
      const problem = brickProblem(s);
      title.textContent = describeBrick(s) || 'Neuer Stein';
      note.textContent = problem ?? 'Feld antippen: Noppe, glatt, leer. Oben im Raster ist hinten.';
      note.classList.toggle('bad', !!problem);
      ok.classList.toggle('soft', !!problem);
    }
    refresh();
  });
}
