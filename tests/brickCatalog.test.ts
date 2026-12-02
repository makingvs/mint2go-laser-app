import { describe, expect, it } from 'vitest';
import { DEFAULT_BRICK, brickProblem, cells, makeBrickPart, type BrickSpec } from '../app3d/src/bricks';
import { KINDS, brickTitle, heightsFor, kindInfo, kindOf, sizesFor, startSpec, type BrickKind } from '../app3d/src/brickCatalog';
import { buildFinal, printCheck, type FinalModel } from '../app3d/src/printExport';

const spec = (rows: string[], extra: Partial<BrickSpec> = {}): BrickSpec => ({ rows, height: 'brick', form: 'normal', hole: false, ...extra });
const bed = { width: 220, depth: 220, height: 250 };
const offered = KINDS.flatMap((k) => k.sizes.flatMap((size) => k.heights.map((height) => ({ kind: k.kind, label: `${k.label} ${size.label} ${height}`, spec: spec(size.rows, { height, form: k.form, hole: k.hole }) }))));

describe('Stein-Auswahl: erst die Art, dann was dazu passt', () => {
  it('jede angebotene Kombination ist ein gültiger Stein und gehört zu ihrer Art', () => {
    for (const o of offered) {
      expect(brickProblem(o.spec), o.label).toBeNull();
      expect(kindOf(o.spec), o.label).toBe(o.kind);
    }
  });

  it('jede angebotene Kombination ergibt einen zusammenhängenden Körper auf dem Bett', async () => {
    for (const o of offered) {
      const p = await makeBrickPart(o.spec);
      const f = (await buildFinal([p])) as FinalModel;
      expect(f.components, o.label).toHaveLength(1);
      expect(printCheck([p], f, bed, 0.4), o.label).toMatchObject({ outside: false, floating: false });
    }
  }, 30000);

  it('jede Art hat einen Start, der in ihrer Liste steht', () => {
    for (const k of KINDS) {
      const s = startSpec(k.kind);
      expect(kindOf(s)).toBe(k.kind);
      if (k.sizes.length) expect(brickProblem(s), k.label).toBeNull();
      else expect(s.rows).toEqual([]);
    }
  });

  it('beim Wechsel der Art bleibt die Größe, wenn es sie dort gibt', () => {
    expect(startSpec('glatt', DEFAULT_BRICK)).toEqual(spec(['xxxx', 'xxxx'], { height: 'plate' }));
    expect(startSpec('loch', DEFAULT_BRICK)).toEqual(spec(['oooo', 'oooo'], { hole: true }));
    expect(startSpec('dach', DEFAULT_BRICK).rows).toEqual(['oooo', 'oooo']);
    expect(startSpec('rund', DEFAULT_BRICK).rows).toEqual(['oo', 'oo']); // 2 × 4 gibt es rund nicht
    expect(startSpec('stein', startSpec('stein', DEFAULT_BRICK))).toEqual(DEFAULT_BRICK);
    expect(startSpec('eigen', DEFAULT_BRICK).rows).toEqual(DEFAULT_BRICK.rows);
    expect(startSpec('eigen', startSpec('rund')).rows).toEqual([]);
  });

  it('Steine aus älteren Arbeiten behalten ihre Form beim Ändern', () => {
    const old: [BrickSpec, BrickKind][] = [
      [spec(['oo', 'oo', 'oo'], { form: 'slope', height: 'tall' }), 'dach'],
      [spec(['oo', 'oo'], { form: 'round', height: 'tall' }), 'rund'],
      [spec(['o'], { hole: true, height: 'tall' }), 'loch'],
      [spec(['xx', 'xx']), 'eigen'], // früher "Glatt": hoher Stein ohne Noppen
      [spec(['ooo', '.o.']), 'eigen'],
      [spec(['ooo', 'ooo', 'ooo'], { height: 'plate' }), 'eigen'],
    ];
    for (const [s, kind] of old) {
      expect(kindOf(s), s.rows.join('/')).toBe(kind);
      expect(startSpec(kind, s)).toEqual(s);
      if (kind !== 'eigen') {
        expect(sizesFor(kind, s).some((z) => z.rows.join() === s.rows.join())).toBe(true);
        expect(heightsFor(kind, s)).toContain(s.height);
      }
    }
    expect(sizesFor('dach', old[0][0]).at(-1)!.label).toBe('Wie jetzt');
    expect(heightsFor('rund', old[1][0])).toEqual(['plate', 'brick', 'tall']);
    expect(heightsFor('rund')).toEqual(kindInfo('rund').heights);
  });

  it('Überschriften nennen Größe und Art', () => {
    expect(brickTitle(DEFAULT_BRICK)).toBe('2 × 4 Stein');
    expect(brickTitle(startSpec('dach'))).toBe('2 × 2 Dachstein');
    expect(brickTitle(startSpec('glatt'))).toBe('2 × 4 glatte Platte');
    expect(brickTitle(startSpec('loch'))).toBe('1 × 4 Lochstein');
    expect(brickTitle(spec(['oo', 'o.']))).toBe('Eckstein');
    expect(brickTitle(spec(['ooo', '.o.']))).toBe('Eigener Stein');
  });

  it('Größen im Dach-Fenster: Noppen nur hinten', () => {
    for (const z of kindInfo('dach').sizes) expect(cells(spec(z.rows, { form: 'slope' })).filter((c) => c.stud)).toHaveLength(z.rows[0].length);
  });
});
