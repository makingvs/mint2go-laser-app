// Sende-Test (Lehrkraft-Bereich): gibt eine kleine Probe-Datei (Würfel, 10 mm) auf vier Arten an das Teilen-Menü,
// um herauszufinden, bei welcher Art LocalSend im Teilen-Menü des iPads erscheint. Jede Taste ruft navigator.share
// direkt im Tipp auf (nur dann öffnet das iPad das Menü); die Probe-Datei liegt schon bereit.
import { button, h, overlay } from '../../src/dom';
import { ICONS } from '../../src/icons';
import { makeZip } from '../../src/zip';
import { toStl } from './printExport';

/** Würfel 10 mm als Netz (12 Dreiecke, nach außen gerichtet). */
export function testCube(): { pos: Float32Array; idx: Uint32Array } {
  const pos = new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10]);
  const idx = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { pos, idx };
}

interface Variant {
  key: string;
  text: string;
  file: () => File;
  title: boolean;
}

function variants(stl: Uint8Array<ArrayBuffer>): Variant[] {
  return [
    { key: 'A', text: 'Wie bisher: Datei .stl, Typ „octet-stream“, mit Titel', file: () => new File([stl], 'Sendetest-A.stl', { type: 'application/octet-stream' }), title: true },
    { key: 'B', text: 'Datei .stl, Typ „octet-stream“, ohne Titel', file: () => new File([stl], 'Sendetest-B.stl', { type: 'application/octet-stream' }), title: false },
    { key: 'C', text: 'Als ZIP (.zip) verpackt, ohne Titel', file: () => new File([makeZip([{ name: 'Sendetest-C.stl', data: stl }])], 'Sendetest-C.zip', { type: 'application/zip' }), title: false },
    { key: 'D', text: 'Datei .stl, Typ „model/stl“, ohne Titel', file: () => new File([stl], 'Sendetest-D.stl', { type: 'model/stl' }), title: false },
  ];
}

export function openShareTest(): void {
  const o = overlay('overlay-dim');
  const panel = h('div', 'panel teacher');
  const head = h('div', 'panel-head');
  head.append(button('btn', ICONS.cross, () => o.close(), 'Schließen'), h('h2', '', 'Sende-Test'));
  const body = h('div', 'tform');
  body.append(h('p', 'hint', 'Tippe nacheinander A bis D. Das Teilen-Menü öffnet sich jeweils mit einer kleinen Probe-Datei (Würfel). Schau, bei welchen Tasten LocalSend im Menü steht, und sag es mir.'));

  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const stl = toStl(testCube());
  for (const v of variants(stl)) {
    const row = h('div', 'tform-block');
    const result = h('p', 'hint', v.text);
    const run = button('chip', `Test ${v.key}`, () => {
      const file = v.file();
      const data: ShareData = v.title ? { files: [file], title: file.name } : { files: [file] };
      if (typeof nav.share !== 'function' || !nav.canShare?.(data)) {
        result.textContent = `${v.text} – geht hier nicht (Teilen für diese Datei nicht möglich)`;
        return;
      }
      nav.share(data).then(
        () => (result.textContent = `${v.text} – Menü ging auf, geteilt`),
        (e: unknown) => (result.textContent = `${v.text} – ${(e as DOMException)?.name === 'AbortError' ? 'abgebrochen' : `Fehler: ${(e as Error)?.name ?? 'unbekannt'}`}`),
      );
    });
    row.append(run, result);
    body.append(row);
  }
  panel.append(head, body);
  o.root.append(panel);
}
