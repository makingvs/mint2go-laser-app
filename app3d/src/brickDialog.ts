// Fenster "Stein bauen" in zwei Schritten: 1. welche Art, 2. nur die Größen und Höhen, die es für diese Art gibt, mit
// Bild des fertigen Steins. "Selbst bauen": freies Raster mit Werkzeugen (Noppe, glatt, weg).
import { button, h, overlay } from '../../src/dom';
import { ICONS } from '../../src/icons';
import { HEIGHT_LABEL, KINDS, brickTitle, heightsFor, kindOf, sizesFor, startSpec, type BrickKind } from './brickCatalog';
import { brickPicture, frameFor } from './brickPreview';
import { FIT_NUMBERS, MAX_CELLS, brickProblem, trimRows, type BrickSpec } from './bricks';

type Cell = 'o' | 'x' | '.';
const TOOLS: [Cell, string][] = [['o', 'Noppe'], ['x', 'Glatt'], ['.', 'Weg']];
const CELL_LABEL: Record<string, string> = { '.': 'leer', o: 'Noppe', x: 'glatt' };
const cellClass = (c: string): string => (c === '.' ? 'empty' : c === 'o' ? 'stud' : 'smooth');
/** Beispiel für das Bild der Art "Selbst bauen" */
const OWN_EXAMPLE: BrickSpec = { rows: ['o..', 'o..', 'ooo'], height: 'brick', form: 'normal', hole: false };
const PREVIEW_FRAME = 13; // kleinste Bildhöhe der großen Vorschau (mm), damit ein 1 × 1 Stein nicht riesig wirkt

/** Angaben mittig in ein volles Raster legen (zum Antippen). */
function toGrid(rows: string[]): Cell[][] {
  const grid = Array.from({ length: MAX_CELLS }, () => Array<Cell>(MAX_CELLS).fill('.'));
  const t = trimRows(rows);
  const top = Math.floor((MAX_CELLS - t.length) / 2);
  const left = Math.floor((MAX_CELLS - (t[0]?.length ?? 0)) / 2);
  t.forEach((r, y) => [...r].forEach((c, x) => (grid[top + y][left + x] = c as Cell)));
  return grid;
}

/**
 * Passwert (Unterseite) und Noppenwert (oben) eingeben, je 1–5; die Zahlen nennt die Lehrperson. Nichts Neues ist
 * vorausgewählt, der Haken geht erst, wenn beide gewählt sind. null = abgebrochen.
 */
export function openFitNumbers(current: { fit?: number; studs?: number } = {}): Promise<{ fit: number; studs: number } | null> {
  return new Promise((resolve) => {
    const o = overlay('overlay-dim');
    const panel = h('div', 'panel fit-panel');
    const value = { ...current };
    const done = (v: { fit: number; studs: number } | null) => {
      o.close();
      resolve(v);
    };
    const ok = button('btn send', ICONS.check, () => value.fit && value.studs && done({ fit: value.fit, studs: value.studs }), 'Fertig');
    const head = h('div', 'panel-head');
    head.append(button('btn', ICONS.cross, () => done(null), 'Schließen'), h('div', 'brick-title', 'Deine zwei Zahlen'), h('div', 'spacer'), ok);
    panel.append(head, h('div', 'fit-note', 'Welche Zahlen hat dir deine Lehrperson genannt?'));
    const rows = ([['fit', 'Passwert'], ['studs', 'Noppenwert']] as const).map(([key, name]) => {
      const row = h('div', 'fit-row');
      const chips = FIT_NUMBERS.map((n) => {
        const b = button('fit-chip', String(n), () => {
          value[key] = n;
          refresh();
        }, `${name} ${n}`);
        row.append(b);
        return b;
      });
      panel.append(h('div', 'fit-caption', name), row);
      return { key, chips };
    });
    function refresh(): void {
      for (const { key, chips } of rows) chips.forEach((b, i) => select(b, FIT_NUMBERS[i] === value[key]));
      ok.disabled = !value.fit || !value.studs;
    }
    o.root.append(panel);
    refresh();
  });
}

/** Bild eines Steins; `show` tauscht es später aus (ein älteres, langsameres Bild überschreibt kein neueres). */
function picture(): { img: HTMLImageElement; show: (spec: BrickSpec | null, frame?: number) => void } {
  const img = h('img', 'brick-pic none');
  img.alt = '';
  img.draggable = false;
  let wanted = 0;
  const show = (spec: BrickSpec | null, frame?: number): void => {
    const mine = ++wanted;
    if (!spec) return void img.classList.add('none');
    void brickPicture(spec, frame).then((url) => {
      if (mine !== wanted) return;
      img.classList.toggle('none', !url);
      if (url) img.src = url;
    });
  };
  return { img, show };
}

/** Taste mit Bild und Beschriftung. */
function tile(label: string, onTap: () => void): { el: HTMLButtonElement; show: (spec: BrickSpec, frame?: number) => void } {
  const el = button('brick-tile', '', onTap, label);
  const p = picture();
  el.append(p.img, h('span', 'brick-tile-label', label));
  return { el, show: p.show };
}

const select = (el: HTMLElement, on: boolean): void => {
  el.classList.toggle('active', on);
  el.setAttribute('aria-pressed', String(on));
};

/** Gleicher Maßstab für eine Reihe von Bildern, ohne dass die kleinsten Steine winzig werden. */
const scale = (spec: BrickSpec, all: BrickSpec[]): number => Math.max(frameFor(spec), 0.6 * Math.max(...all.map(frameFor)));

/**
 * Liefert die Angaben des Steins oder null (abgebrochen). Mit `edit` öffnet sich gleich Schritt 2 für diesen Stein;
 * ohne beginnt es mit der Wahl der Art, `last` merkt Größe und Höhe vom letzten Stein derselben Art.
 */
export function openBrickDesigner({ edit, last }: { edit?: BrickSpec; last?: BrickSpec } = {}): Promise<BrickSpec | null> {
  return new Promise((resolve) => {
    const o = overlay('overlay-dim');
    const panel = h('div', 'panel brick-panel');
    o.root.append(panel);
    let current: BrickSpec | undefined = edit && { ...edit, rows: trimRows(edit.rows) };
    let own: BrickSpec | undefined = current && kindOf(current) === 'eigen' ? current : undefined; // Selbstgebautes merken
    const done = (v: BrickSpec | null): void => {
      o.close();
      resolve(v);
    };

    const header = (title: string, back: boolean, ok?: HTMLButtonElement): { row: HTMLElement; title: HTMLElement } => {
      const row = h('div', 'panel-head');
      row.append(button('btn', ICONS.cross, () => done(null), 'Schließen'));
      if (back) row.append(button('brick-back', `${ICONS.back}<span>Art</span>`, showKinds, 'Andere Art wählen'));
      const t = h('div', 'brick-title', title);
      row.append(t, h('div', 'spacer'));
      if (ok) row.append(ok);
      return { row, title: t };
    };

    // ---------- Schritt 1: welche Art? ----------
    function showKinds(): void {
      const grid = h('div', 'brick-kinds');
      const examples = KINDS.map((k) => (k.kind === 'eigen' ? OWN_EXAMPLE : startSpec(k.kind)));
      KINDS.forEach((k, i) => {
        const t = tile(k.label, () => choose(k.kind));
        select(t.el, !!current && kindOf(current) === k.kind);
        t.show(examples[i], scale(examples[i], examples));
        grid.append(t.el);
      });
      panel.replaceChildren(header('Welcher Stein?', false).row, grid);
    }

    function choose(kind: BrickKind): void {
      const before = current ?? (last && kindOf(last) === kind ? last : undefined);
      if (kind === 'eigen') {
        current = own ?? startSpec(kind, before);
        showOwn();
      } else {
        current = startSpec(kind, before);
        showSizes(kind);
      }
    }

    // ---------- Schritt 2: wie groß, wie hoch? ----------
    function showSizes(kind: BrickKind): void {
      const ok = button('btn send', ICONS.check, () => done(current!), 'Fertig');
      const head = header('', true, ok);
      const big = picture();
      const choices = h('div', 'brick-choices');

      const sizes = sizesFor(kind, edit);
      const sizeRow = h('div', 'brick-tiles');
      const sizeTiles = sizes.map((z) => {
        const t = tile(z.label, () => {
          current = { ...current!, rows: z.rows };
          refresh();
        });
        sizeRow.append(t.el);
        return t;
      });
      choices.append(h('div', 'brick-caption', 'Wie groß?'), sizeRow);

      const heights = heightsFor(kind, edit);
      const heightRow = h('div', 'brick-tiles');
      const heightTiles = heights.map((v) => {
        const t = tile(HEIGHT_LABEL[v], () => {
          current = { ...current!, height: v };
          refresh();
        });
        heightRow.append(t.el);
        return t;
      });
      if (heights.length > 1) choices.append(h('div', 'brick-caption', 'Wie hoch?'), heightRow);

      const stage = h('div', 'brick-stage');
      stage.append(big.img);
      const body = h('div', 'brick-body');
      body.append(choices, stage);
      panel.replaceChildren(head.row, body);

      function refresh(): void {
        const s = current!;
        const sized = sizes.map((z) => ({ ...s, rows: z.rows }));
        sizeTiles.forEach((t, i) => {
          select(t.el, sizes[i].rows.join() === s.rows.join());
          t.show(sized[i], scale(sized[i], sized));
        });
        const high = heights.map((v) => ({ ...s, height: v }));
        heightTiles.forEach((t, i) => {
          select(t.el, heights[i] === s.height);
          if (heights.length > 1) t.show(high[i], scale(high[i], high));
        });
        head.title.textContent = brickTitle(s);
        big.show(s, Math.max(frameFor(s), PREVIEW_FRAME));
      }
      refresh();
    }

    // ---------- Schritt 2: selbst bauen ----------
    function showOwn(): void {
      const grid = toGrid(current!.rows);
      let height = current!.height;
      let tool: Cell = 'o';
      const spec = (): BrickSpec => ({ rows: trimRows(grid.map((r) => r.join(''))), height, form: 'normal', hole: false });
      const note = h('div', 'brick-note');
      const ok = button('btn send', ICONS.check, () => {
        const s = spec();
        if (!brickProblem(s)) return done(s);
        note.classList.remove('shake');
        void note.offsetWidth;
        note.classList.add('shake');
      }, 'Fertig');
      const head = header('Selbst bauen', true, ok);

      const board = h('div', 'brick-board');
      const cellButtons = grid.map((row, y) =>
        row.map((_, x) => {
          const b = button('brick-cell', '', () => {
            grid[y][x] = tool;
            refresh();
          });
          board.append(b);
          return b;
        }),
      );

      const toolRow = h('div', 'brick-row');
      const toolButtons = TOOLS.map(([v, label]) => {
        const b = button('brick-tool', `<span class="brick-cell ${cellClass(v)}"></span><span>${label}</span>`, () => {
          tool = v;
          refresh();
        }, label);
        toolRow.append(b);
        return b;
      });
      const heights = heightsFor('eigen');
      const heightRow = h('div', 'brick-row');
      const heightChips = heights.map((v) => {
        const b = button('brick-chip', HEIGHT_LABEL[v], () => {
          height = v;
          refresh();
        }, HEIGHT_LABEL[v]);
        heightRow.append(b);
        return b;
      });
      const big = picture();
      const stage = h('div', 'brick-stage');
      stage.append(big.img);
      const clear = button('brick-chip', 'Alles weg', () => {
        grid.forEach((r) => r.fill('.'));
        tool = 'o';
        refresh();
      }, 'Alles weg');
      const side = h('div', 'brick-side');
      side.append(h('div', 'brick-caption', 'Was setzt du?'), toolRow, h('div', 'brick-caption', 'Wie hoch?'), heightRow, stage, clear);

      const body = h('div', 'brick-body own');
      body.append(board, side);
      panel.replaceChildren(head.row, body, note);

      function refresh(): void {
        grid.forEach((row, y) =>
          row.forEach((c, x) => {
            const b = cellButtons[y][x];
            b.className = `brick-cell ${cellClass(c)}`;
            b.setAttribute('aria-label', `Feld ${x + 1}, ${y + 1}: ${CELL_LABEL[c]}`);
          }),
        );
        toolButtons.forEach((b, i) => select(b, TOOLS[i][0] === tool));
        heightChips.forEach((b, i) => select(b, heights[i] === height));
        const s = spec();
        current = own = s;
        const problem = brickProblem(s);
        note.textContent = problem ?? 'Wähle ein Werkzeug und tippe Felder an. Oben im Raster ist hinten.';
        note.classList.toggle('bad', !!problem);
        ok.classList.toggle('soft', !!problem);
        big.show(problem ? null : s, Math.max(frameFor(s), PREVIEW_FRAME));
      }
      refresh();
    }

    if (!current) showKinds();
    else if (kindOf(current) === 'eigen') showOwn();
    else showSizes(kindOf(current));
  });
}
