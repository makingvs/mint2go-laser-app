import { describe, expect, it } from 'vitest';
import { testCube } from '../app3d/src/shareTest';
import { toStl } from '../app3d/src/printExport';

describe('Sende-Test: Probe-Würfel', () => {
  it('ist ein geschlossenes Netz (jede Kante zweimal, gegenläufig)', () => {
    const { idx } = testCube();
    const edges = new Map<string, number>();
    for (let t = 0; t < idx.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = idx[t + k];
        const b = idx[t + ((k + 1) % 3)];
        edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1);
      }
    }
    expect(idx.length / 3).toBe(12);
    for (const [e, n] of edges) {
      expect(n).toBe(1);
      const [a, b] = e.split('>');
      expect(edges.get(`${b}>${a}`)).toBe(1);
    }
  });

  it('ergibt eine gültige STL-Datei', () => {
    const stl = toStl(testCube());
    expect(stl.length).toBe(84 + 12 * 50);
    expect(new DataView(stl.buffer).getUint32(80, true)).toBe(12);
  });
});
