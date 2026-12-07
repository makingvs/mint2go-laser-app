import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '../src/exporter';

describe('Teilen-Menü', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Ohne Titel fehlte LocalSend im Teilen-Menü des iPads (07.12.2026). Der Titel muss bleiben, auch wenn er dort zusätzlich als .txt ankommt.
  it('gibt die Datei zusammen mit ihrem Namen als Titel weiter', async () => {
    const share = vi.fn(async (_data: ShareData) => {});
    vi.stubGlobal('navigator', { maxTouchPoints: 5, share, canShare: () => true });
    expect(await saveFile('Test.stl', 'abc', 'application/octet-stream')).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0][0];
    expect(data.title).toBe('Test.stl');
    expect(data.files?.map((f) => f.name)).toEqual(['Test.stl']);
  });
});
