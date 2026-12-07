import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '../src/exporter';

describe('Teilen-Menü', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Ein Titel wurde auf dem iPad zu einer zweiten Datei (.txt mit dem Dateinamen) – es darf nur die Datei geteilt werden
  it('gibt genau eine Datei weiter, ohne Titel oder Text', async () => {
    const share = vi.fn(async (_data: ShareData) => {});
    vi.stubGlobal('navigator', { maxTouchPoints: 5, share, canShare: () => true });
    expect(await saveFile('Test.stl', 'abc', 'application/octet-stream')).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0][0];
    expect(Object.keys(data)).toEqual(['files']);
    expect(data.files?.map((f) => f.name)).toEqual(['Test.stl']);
  });
});
