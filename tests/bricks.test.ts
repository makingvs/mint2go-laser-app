import { describe, expect, it } from 'vitest';
import {
  BODY_HEIGHT,
  DEFAULT_BRICK,
  FIT_NUMBERS,
  fitOfNumber,
  STUD_H,
  brickProblem,
  cells,
  coversPoint,
  deckZ,
  makeBrickPart,
  rebuildBrick,
  sharesCell,
  snapBrick,
  studOfNumber,
  trimRows,
  type BrickSpec,
} from '../app3d/src/bricks';
import { loadManifold, toManifold } from '../app3d/src/csg';
import { brickGroups, buildBrickModel, fitTest } from '../app3d/src/brickExport';
import { buildZip3d, createBrickDesign, packDesign, unpackDesign } from '../app3d/src/designIO';
import { createPart, partBounds, type Part } from '../app3d/src/model3d';
import { supportHeight } from '../app3d/src/support';
import { buildFinal, printCheck, type FinalModel } from '../app3d/src/printExport';

const spec = (rows: string[], extra: Partial<BrickSpec> = {}): BrickSpec => ({ rows, height: 'brick', form: 'normal', hole: false, ...extra });
const bed = { width: 220, depth: 220, height: 250 };

function volume(m: Pick<FinalModel, 'pos' | 'idx'>): number {
  let v = 0;
  const p = m.pos;
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = m.idx[t] * 3;
    const b = m.idx[t + 1] * 3;
    const c = m.idx[t + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return v;
}

const solid = async (p: Part): Promise<FinalModel> => (await buildFinal([p])) as FinalModel;

describe('Stein: Maße im Noppenraster', () => {
  it('2 × 4: 31,8 x 15,8 mm, 9,6 mm hoch plus Noppen', async () => {
    const p = await makeBrickPart(DEFAULT_BRICK);
    expect([p.w, p.d]).toEqual([31.8, 15.8]);
    expect(p.h).toBeCloseTo(BODY_HEIGHT.brick + STUD_H, 2);
    expect([p.x, p.y, p.z]).toEqual([0, 0, 0]);
    expect(p.brick).toEqual(DEFAULT_BRICK);
  });

  it('Platte 3,2 mm, doppelt hoher Stein 19,2 mm, Fliese ohne Noppen', async () => {
    expect((await makeBrickPart(spec(['oo', 'oo'], { height: 'plate' }))).h).toBeCloseTo(3.2 + STUD_H, 2);
    expect((await makeBrickPart(spec(['oo'], { height: 'tall' }))).h).toBeCloseTo(19.2 + STUD_H, 2);
    expect((await makeBrickPart(spec(['xx', 'xx'], { height: 'plate' }))).h).toBeCloseTo(3.2, 2);
  });

  it('alle Vorlagen ergeben einen zusammenhängenden, hohlen Körper, der auf dem Bett liegt', async () => {
    const variants: [string, BrickSpec][] = [
      ...[['o'], ['oo'], ['oooo'], ['oo', 'oo'], ['oooo', 'oooo'], ['oo', 'o.'], ['xx', 'xx']].map((rows): [string, BrickSpec] => [rows.join('/'), spec(rows)]),
      ['Platte', spec(['oooo', 'oooo'], { height: 'plate' })],
      ['Rund', spec(['oo', 'oo'], { form: 'round' })],
      ['Rund 1', spec(['o'], { form: 'round' })],
      ['Rund 4', spec(['oooo', 'oooo', 'oooo', 'oooo'], { form: 'round' })],
      ['Dach', spec(['oooo', 'oooo'], { form: 'slope' })],
      ['Dach hoch', spec(['oo', 'oo', 'oo'], { form: 'slope', height: 'tall' })],
    ];
    for (const [label, s] of variants) {
      expect(brickProblem(s), label).toBeNull();
      const p = await makeBrickPart(s);
      const f = await solid(p);
      expect(f.components, label).toHaveLength(1);
      expect(f.components[0].min[2], label).toBeCloseTo(0, 3);
      const box = partBounds(p);
      const full = (box.max[0] - box.min[0]) * (box.max[1] - box.min[1]) * BODY_HEIGHT[s.height];
      expect(volume(f), label).toBeGreaterThan(0);
      expect(volume(f), label).toBeLessThan(full * 0.8); // innen hohl
      expect(printCheck([p], f, bed, 0.4), label).toMatchObject({ outside: false, floating: false, thin: false });
    }
  });

  it('Loch quer durch den Stein, auch im hohen und im einreihigen Stein', async () => {
    for (const s of [spec(['oooo', 'oooo'], { hole: true }), spec(['oooo'], { hole: true }), spec(['o'], { hole: true, height: 'tall' })]) {
      expect(brickProblem(s)).toBeNull();
      expect((await solid(await makeBrickPart(s))).components).toHaveLength(1);
    }
  });

  it('selbst gezeichnete Grundrisse: L, T und Rahmen', async () => {
    for (const rows of [['o..', 'o..', 'ooo'], ['ooo', '.o.'], ['ooo', 'o.o', 'ooo'], ['o.', 'xo'].map((r) => r)]) {
      const s = spec(rows);
      if (brickProblem(s)) continue; // das letzte hängt nur über eine Ecke zusammen? dann nur Meldung
      expect((await solid(await makeBrickPart(s))).components).toHaveLength(1);
    }
  });

  it('Passung: festerer Stein hat mehr Material, ohne Spiel ist er genau 8-mm-Raster', async () => {
    const loose = await solid(await makeBrickPart(DEFAULT_BRICK, -0.2));
    const tight = await solid(await makeBrickPart(DEFAULT_BRICK, 0.2));
    expect(volume(tight)).toBeGreaterThan(volume(loose));
    expect((await makeBrickPart(DEFAULT_BRICK, 0, 0)).w).toBeCloseTo(32, 3);
  });
});

describe('Stege am Boden (Haftung beim Drucken)', () => {
  /** Schnitt durch den Stein in der Höhe z über der Unterseite: Zahl der Stücke und Fläche in Kreisen um die Punkte. */
  async function layer(sp: BrickSpec, z: number, circles: [number, number][] = [], r = 0): Promise<{ pieces: number; inside: number }> {
    const m = await loadManifold();
    const man = toManifold(m, await makeBrickPart(sp))!;
    const cut = man.slice(man.boundingBox().min[2] + z);
    const parts = cut.decompose();
    let inside = 0;
    for (const [x, y] of circles) inside += m.CrossSection.circle(r, 48).translate(x, y).intersect(cut).area();
    return { pieces: parts.length, inside };
  }
  const centres = (sp: BrickSpec): [number, number][] => cells(sp).map((c) => [c.x, c.y]);

  it('die erste Schicht ist ein einziges Stück (Rohre und Zapfen hängen am Rand)', async () => {
    const variants = [['oo', 'oo'], ['oooo', 'oooo'], ['oooo'], ['oo'], ['o..', 'o..', 'ooo'], ['oooo', 'oooo', 'oooo', 'oooo']].map((rows) => spec(rows));
    variants.push(spec(['oo', 'oo'], { form: 'round' }), spec(['oooo', 'oooo'], { form: 'slope' }), spec(['oooo'], { hole: true }));
    for (const sp of variants) expect((await layer(sp, 0.1)).pieces, `${sp.form} ${sp.rows.join('/')}`).toBe(1);
  });

  it('darüber stehen die Rohre wieder frei: die Stege sind nur flach', async () => {
    expect((await layer(spec(['oo', 'oo']), 1.2)).pieces).toBe(2); // Rand und Rohr
  });

  it('die Stege lassen Platz für die Noppen darunter und die Rohre innen offen', async () => {
    for (const rows of [['oo', 'oo'], ['oooo'], ['oooo', 'oooo']]) {
      const sp = spec(rows);
      expect((await layer(sp, 0.3, centres(sp), 2.35)).inside, rows.join('/')).toBeCloseTo(0, 1);
    }
    expect((await layer(spec(['oo', 'oo']), 0.3, [[0, 0]], 2.3)).inside).toBeCloseTo(0, 1);
  });
});

describe('Stein: Angaben prüfen', () => {
  it('leer, nicht verbunden, falsche Sonderform: je ein Satz', () => {
    expect(brickProblem(spec([]))).toContain('Tippe');
    expect(brickProblem(spec(['o.o']))).toContain('hängen nicht zusammen');
    expect(brickProblem(spec(['o.', '.o']))).toContain('hängen nicht zusammen'); // nur über die Ecke
    expect(brickProblem(spec(['ooo', 'ooo'], { form: 'round' }))).toContain('Rund');
    expect(brickProblem(spec(['oooo'], { form: 'slope' }))).toContain('Dachstein');
    expect(brickProblem(spec(['oo', 'oo'], { form: 'slope', height: 'plate' }))).toContain('Platte');
    expect(brickProblem(spec(['oo', 'oo'], { hole: true, height: 'plate' }))).toContain('Loch');
    expect(brickProblem(spec(['o'.repeat(9)]))).toContain('höchstens');
  });

  it('Rand abschneiden', () => {
    expect(trimRows(['....', '.oo.', '.o..', '....'])).toEqual(['oo', 'o.']);
    expect(trimRows(['..', '..'])).toEqual([]);
  });

  it('Dachstein hat nur hinten Noppen, Rundstein 4 × 4 keine in den Ecken', () => {
    expect(cells(spec(['oooo', 'oooo'], { form: 'slope' })).filter((c) => c.stud)).toHaveLength(4);
    const round = cells(spec(['oooo', 'oooo', 'oooo', 'oooo'], { form: 'round' })).filter((c) => c.stud);
    expect(round).toHaveLength(12);
  });
});

describe('Einrasten und Stapeln', () => {
  it('Noppen liegen auf dem 8-mm-Raster, auch gedreht', async () => {
    const p = await makeBrickPart(spec(['ooo', 'ooo'])); // 3 breit
    const q = snapBrick({ ...p, x: 5.1, y: -2.2, rot: 0 });
    expect(q.x).toBeCloseTo(4, 6); // linke Kante auf -8
    expect(q.y).toBeCloseTo(0, 6);
    const t = snapBrick({ ...p, x: 5.1, y: -2.2, rot: 93 });
    expect(t.rot).toBe(90);
    expect(t.x).toBeCloseTo(8, 6); // gedreht 2 breit
    expect(t.y).toBeCloseTo(-4, 6);
  });

  it('übereinander: gemeinsames Feld, Oberseite ohne Noppen', async () => {
    const a = await makeBrickPart(DEFAULT_BRICK);
    const b = snapBrick({ ...(await makeBrickPart(spec(['oo', 'oo']))), x: 8, y: 0 });
    expect(sharesCell(a, b)).toBe(true);
    expect(sharesCell(a, { ...b, x: 40 })).toBe(false);
    expect(deckZ(a)).toBeCloseTo(9.6, 6);
    expect(coversPoint(a, 0, 0)).toBe(true);
    expect(coversPoint(a, 30, 0)).toBe(false);
  });

  it('rebuildBrick behält Platz und Drehung', async () => {
    const a = { ...(await makeBrickPart(DEFAULT_BRICK)), x: 16, y: 8, z: 9.6, rot: 90 };
    const r = await rebuildBrick(a, 0.1);
    expect([r.id, r.x, r.y, r.z, r.rot]).toEqual([a.id, 16, 8, 9.6, 90]);
  });
});

describe('Steine in der Arbeit: Stapeln, Export, Speichern', () => {
  const printer = { bed, nozzle: 0.4 };

  it('ein verschobener Stein fällt auf die Oberseite des Steins darunter (ohne Noppen), ein Aufsatz auch', async () => {
    const a = await makeBrickPart(DEFAULT_BRICK);
    const b = snapBrick({ ...(await makeBrickPart(spec(['oo', 'oo']))), x: 8, y: 0 });
    expect(supportHeight(b, [a, b])).toBeCloseTo(9.6, 6);
    expect(supportHeight({ ...b, x: 60 }, [a, b], b)).toBe(0);
    const cube: Part = { ...createPart('box', 0, 0), w: 6, d: 6, h: 6 };
    expect(supportHeight(cube, [a, cube])).toBeCloseTo(9.6, 6);
    // der untere Stein bleibt liegen, auch wenn schon einer auf ihm sitzt
    expect(supportHeight(a, [a, { ...b, z: 9.6 }], a)).toBe(0);
  });

  it('einzeln: jeder Stein mit seinem Aufsatz ein Stück, flach nebeneinander', async () => {
    const a = await makeBrickPart(DEFAULT_BRICK);
    const b = { ...(await makeBrickPart(spec(['oo', 'oo']))), x: 8, y: 0, z: 9.6 };
    const top: Part = { ...createPart('box', 8, 0), w: 6, d: 6, h: 5, z: 19.2 };
    const groups = brickGroups([a, b, top]);
    expect(groups.map((g) => g.length).sort()).toEqual([1, 2]);
    const r = await buildBrickModel([a, b, top], bed, 'single', 0);
    const f = r.model as FinalModel;
    expect(f.components).toHaveLength(2);
    for (const c of f.components) expect(c.min[2]).toBeCloseTo(0, 3);
    const [p, q] = f.components;
    expect(p.max[0] <= q.min[0] || q.max[0] <= p.min[0] || p.max[1] <= q.min[1] || q.max[1] <= p.min[1]).toBe(true);
    expect(printCheck(r.parts, f, bed, 0.4)).toMatchObject({ outside: false, floating: false, thin: false });
  });

  it('ein Stück: gestapelte und nebeneinander liegende Steine verschmelzen', async () => {
    const a = await makeBrickPart(DEFAULT_BRICK);
    const beside = snapBrick({ ...(await makeBrickPart(spec(['oo', 'oo']))), x: 24, y: 0 });
    const up = { ...(await makeBrickPart(spec(['oo', 'oo']))), x: 8, y: 0, z: 9.6 };
    const r = await buildBrickModel([a, beside, up], bed, 'one', 0);
    expect((r.model as FinalModel).components).toHaveLength(1);
  });

  it('Passwert 1–5 bedeutet eine feste Passung, 3 ist das Grundmaß', () => {
    expect(FIT_NUMBERS.map(fitOfNumber)).toEqual([-0.1, -0.05, 0, 0.05, 0.1]);
    expect(fitOfNumber(undefined)).toBe(0);
    expect(fitOfNumber(9)).toBe(0);
  });

  it('Noppenwert 1–5 bedeutet 5,0 bis 5,4 mm, ohne Zahl gilt die mittlere', () => {
    expect(FIT_NUMBERS.map(studOfNumber)).toEqual([5, 5.1, 5.2, 5.3, 5.4]);
    expect(studOfNumber(undefined)).toBe(5.2);
    expect(studOfNumber(0)).toBe(5.2);
  });

  it('der Noppenwert ändert nur die Noppen, der Passwert nur die Unterseite', async () => {
    // eine Noppe (1 x 1): ihr Durchmesser ist die Breite aller Punkte oberhalb des Steins
    const stud = async (fit: number, studNo?: number): Promise<number> => {
      const r = await buildBrickModel([await makeBrickPart(spec(['o']))], bed, 'single', fit, studOfNumber(studNo));
      const m = r.model as FinalModel;
      const top = Math.max(...m.pos.filter((_, i) => i % 3 === 2));
      const xs = m.pos.filter((_, i) => i % 3 === 0 && Math.abs(m.pos[i + 2] - top) < 0.01);
      return Math.max(...xs) - Math.min(...xs);
    };
    for (const n of FIT_NUMBERS) expect(await stud(0, n)).toBeCloseTo(studOfNumber(n), 2);
    expect(await stud(-0.1, 3)).toBeCloseTo(await stud(0.1, 3), 4);
    // am Bildschirm bleibt das Normmaß: der Körper selbst ändert sich durch die Zahlen nicht
    expect((await makeBrickPart(DEFAULT_BRICK)).h).toBeCloseTo(BODY_HEIGHT.brick + STUD_H, 2);
  });

  it('Noppenwert wird mit der Arbeit gespeichert', () => {
    expect(packDesign({ id: 'a', created: 1, bricks: true, brickNumber: 3, studNumber: 5 }, []).studNumber).toBe(5);
  });

  it('Passwert wird mit der Arbeit gespeichert', () => {
    const d = createBrickDesign();
    expect(d.brickNumber).toBeUndefined(); // wird beim Start eingetippt
    expect(packDesign({ id: d.id, created: 1, bricks: true, brickNumber: 4 }, []).brickNumber).toBe(4);
  });

  it('Passprobe: fünf Paare 2 x 2 Steine, von locker nach fest (Unterseite und Noppen zusammen)', async () => {
    const f = (await fitTest(bed)) as FinalModel;
    expect(f.components).toHaveLength(10);
    for (const c of f.components) expect(c.max[2] - c.min[2]).toBeCloseTo(BODY_HEIGHT.brick + STUD_H, 2);
    expect(printCheck([], f, bed, 0.4)).toMatchObject({ outside: false, floating: false });
    // zwei Steine eines Paares liegen nebeneinander und sind gleich groß; die Paare folgen einander von links nach rechts
    for (let n = 0; n < 5; n++) {
      const [a, b] = [f.components[2 * n], f.components[2 * n + 1]];
      expect(b.max[0] - b.min[0]).toBeCloseTo(a.max[0] - a.min[0], 3);
      if (n) expect(a.min[0]).toBeGreaterThan(f.components[2 * n - 1].max[0]);
    }
  });

  it('Speichern und ZIP behalten die Steine', async () => {
    const d = createBrickDesign();
    expect(d.bricks).toBe(true);
    const parts = [await makeBrickPart(DEFAULT_BRICK)];
    const saved = packDesign({ id: d.id, created: d.created, bricks: d.bricks }, parts);
    expect(saved.bricks).toBe(true);
    expect(unpackDesign(saved)[0].brick).toEqual(DEFAULT_BRICK);
    const zip = await buildZip3d([{ ...saved, profile: 'k' }], [{ id: 'k', name: 'Anna' }], printer, 'stl');
    expect(zip).not.toBeNull();
  });
});
