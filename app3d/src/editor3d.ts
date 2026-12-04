// Editor der 3D-App: Körper-Leiste, 3D-Ansicht, Maße-Leiste, Rückgängig.
import { button, confirmDialog, h, lab } from '../../src/dom';
import { ICONS } from '../../src/icons';
import { formatNumber, openNumpad } from '../../src/numpad';
import type { Shape } from '../../src/geometry';
import type { Bed } from './bed';
import { openBrickDesigner, openFitNumbers } from './brickDialog';
import { DEFAULT_BRICK, PITCH, coversPoint, deckZ, makeBrickPart, snapBrick, type BrickSpec } from './bricks';
import { combine } from './csg';
import { explain, openKindPicker, openProblems, openShapePicker, openShortcutHelp, openSketch, openTextDialog, pickSvg } from './dialogs3d';
import { createDesign, packDesign, unpackDesign } from './designIO';
import { busyOverlay, exportParts } from './exportFlow';
import { BASE_MAX, BASE_MIN, FIGURE_BED, figureCheck, figureProblems, isBase, makeBase, makeFigureKind, maxHeightAt, problemText, resizeBase, type FigureCheck } from './figure';
import { History } from './history';
import { ICONS3D, KIND_ICONS, SPECIAL_ICONS } from './icons3d';
import { MAX_TEETH, MIN_TEETH } from './shapes3d';
import { alignCenter, copyOffset, mirrorPart, tiltPart } from './transform';
import { Coach } from './werkstatt/coach3d';
import { openFinish } from './werkstatt/dialogs3dw';
import type { GuideState, Highlight, Snapshot } from './werkstatt/engine3d';
import { projectByNumber } from './werkstatt/projects3d';
import type { PartKind } from './mesh';
import { MAX_SIZE, MIN_SIZE, applyDim, centered, cloneParts, createPart, findFreeSpot, isOutside, makeGearPart, makeOutlinePart, makeTubePart, newId, partBounds, type DimField, type OutlineSize, type Part } from './model3d';
import { MSG, freeProblems } from './problems3d';
import { buildFinal, printCheck } from './printExport';
import { storage, type Design, type ExportFormat, type Profile, type Settings } from './storage3d';
import { arrowDelta, shortcut3dFor, type Action3d } from './shortcuts3d';
import { restOn, supportHeight } from './support';
import { View3d } from './view3d';

export interface EditorOptions {
  profile: Profile;
  /** gespeicherte Arbeit oder null = neue Arbeit */
  design: Design | null;
  settings: Settings;
  onExit: () => void;
  /** zur Werkstatt-Auswahl (Fertig-Fenster) */
  onWerkstatt?: () => void;
  /** zur Galerie (Fertig-Fenster) */
  onGallery?: () => void;
}

const DIMS: { field: DimField; icon: string; unit: string; label: string }[] = [
  { field: 'w', icon: ICONS.arrowH, unit: 'mm', label: 'Breite' },
  { field: 'd', icon: ICONS3D.depth, unit: 'mm', label: 'Tiefe' },
  { field: 'h', icon: ICONS.arrowV, unit: 'mm', label: 'Höhe' },
  { field: 'rot', icon: ICONS.rotate, unit: '°', label: 'Drehung' },
  { field: 'z', icon: ICONS3D.lift, unit: 'mm', label: 'Abstand zum Bett' },
];

export class Editor3d {
  readonly root = h('div', 'editor3d');
  private view: View3d;
  private parts: Part[] = [];
  private selectedId: string | null = null;
  private history: History<Part[]>;
  private design: Design;
  private printer: Settings;
  private dirty = false;
  private everSaved: boolean;
  private saveTimer: number | undefined;
  private saving: Promise<void> = Promise.resolve();
  private lock = true;
  private btn = {} as Record<'undo' | 'redo' | 'copy' | 'del' | 'hole' | 'merge' | 'export', HTMLButtonElement>;
  private format: ExportFormat;
  private dimEls = new Map<DimField, HTMLElement>();
  private dims!: HTMLElement;
  private lockBtn!: HTMLButtonElement;
  private status!: HTMLButtonElement;
  private stage!: HTMLElement;
  private coach: Coach | null = null;
  private exported = false;
  /** Welche Kopie stammt von welchem Körper (für "Kopie merkt den Abstand") */
  private copyOf = new Map<string, string>();
  private railBtn = {} as Record<'body' | 'shapes' | 'draw' | 'text' | 'svg' | 'tilt' | 'mirror' | 'align', HTMLButtonElement>;
  private dimBtns = new Map<DimField, HTMLButtonElement>();
  private tiltPanel: HTMLElement | null = null;
  private tiltStep = 15;
  /** Zwischenablage für Strg+C / Strg+V */
  private clip: Part | null = null;
  private pasteCount = 0;
  private centerBtn!: HTMLButtonElement;
  /** Spielfigur-Modus: Sockel + Formen/Buchstaben, höchstens 30 mm, Druckprüfung sperrt den Export */
  private fig = false;
  /** Arbeitsfläche der Ansicht (bei der Spielfigur klein, 60 x 60 x 30 mm; sonst das Druckbett) */
  private bed: Bed;
  private figCheck: FigureCheck | null = null;
  private figTimer: number | undefined;
  private figSeq = 0;
  /** zuletzt gebauter Stein: damit beginnt das Fenster beim nächsten Mal */
  private lastBrick: BrickSpec = DEFAULT_BRICK;
  private brickBtn: { add: HTMLButtonElement; edit: HTMLButtonElement; fit: HTMLButtonElement } | null = null;

  constructor(private o: EditorOptions) {
    this.printer = o.settings;
    this.format = o.settings.format;
    this.design = o.design ?? createDesign();
    this.everSaved = !!o.design;
    this.parts = unpackDesign(this.design);
    this.fig = !!this.design.figure;
    this.bed = this.fig ? FIGURE_BED : this.printer.bed;
    if (this.fig && !this.parts.some(isBase)) this.parts = [makeBase(), ...this.parts];
    this.history = new History<Part[]>(this.parts);
    const top = h('div', 'topbar');
    const back = button('btn labeled', lab(ICONS.gallery, 'Galerie'), () => void this.exit(), 'Galerie');
    this.btn.undo = button('btn labeled', lab(ICONS.undo, 'Zurück'), () => this.undo(), 'Rückgängig');
    this.btn.redo = button('btn labeled', lab(ICONS.redo, 'Vor'), () => this.redo(), 'Wiederholen');
    this.btn.copy = button('btn labeled', lab(ICONS.copy, 'Kopie'), () => this.duplicate(), 'Kopieren');
    this.btn.del = button('btn labeled danger', lab(ICONS.trash, 'Löschen'), () => void this.remove(), 'Löschen');
    this.btn.hole = button('btn labeled', lab(ICONS3D.hole, 'Loch'), () => this.toggleHole(), 'Loch');
    this.btn.merge = button('btn labeled', lab(ICONS3D.merge, 'Vereinen'), () => void this.merge(), 'Vereinen');
    this.btn.export = button('btn send labeled', lab(ICONS.share, 'Export'), () => void this.exportModel(), 'Exportieren');
    this.status = button('status', ICONS.warn, () => void this.showProblems(), 'Was ist das Problem?');
    const home = button('btn labeled', lab(ICONS3D.home, 'Ansicht'), () => this.view.resetView(), 'Ansicht zurücksetzen');
    const group = h('div', 'top-group');
    group.append(this.btn.undo, this.btn.redo, this.btn.copy, this.btn.del);
    const groupCombine = h('div', 'top-group');
    groupCombine.append(this.btn.hole, this.btn.merge);
    const group2 = h('div', 'top-group');
    group2.append(this.status, home, this.btn.export);
    top.append(back, h('div', 'top-center'), ...(this.fig ? [] : [groupCombine]), group, group2);

    const body = h('div', 'editor-body');
    const rail = h('div', 'rail left-rail');
    // Körper aus der Auswahl; Zeichnen: Umriss festlegen, danach die Höhe geben
    this.railBtn.body = button('btn labeled tool', lab(KIND_ICONS.box, 'Körper'), () => void this.pickKind(), 'Körper');
    this.railBtn.shapes = button('btn labeled tool', lab(ICONS.shapes, 'Formen'), () => void this.drawShape(), 'Formen');
    this.railBtn.draw = button('btn labeled tool', lab(ICONS.draw, 'Freihand'), () => void this.drawSketch(), 'Freihand');
    const textLabel = this.fig ? 'Buchstabe' : 'Text';
    this.railBtn.text = button('btn labeled tool', lab(ICONS.text, textLabel), () => void this.drawText(), textLabel);
    this.railBtn.svg = button('btn labeled tool', lab(ICONS.svgUp, 'SVG'), () => this.drawSvg(), 'SVG-Datei');
    if (this.design.bricks) {
      this.brickBtn = {
        add: button('btn labeled tool', lab(ICONS3D.brick, 'Stein'), () => void this.addBrick(), 'Neuer Stein'),
        edit: button('btn labeled tool', lab(ICONS3D.brick, 'Ändern'), () => void this.changeBrick(), 'Stein ändern'),
        fit: button('btn labeled tool', this.fitLabel(), () => void this.changeFitNumbers(), 'Passwerte ändern'),
      };
      rail.append(this.brickBtn.add);
    }
    if (this.fig) rail.append(this.railBtn.body, this.railBtn.shapes, this.railBtn.draw, this.railBtn.text);
    else rail.append(this.railBtn.body, h('div', 'rail-sep'), this.railBtn.shapes, this.railBtn.draw, this.railBtn.text, this.railBtn.svg);

    // rechte Leiste: Körper umformen
    const right = h('div', 'rail right-rail');
    this.railBtn.tilt = button('btn labeled tool', lab(ICONS3D.tilt, 'Kippen'), () => this.toggleTilt(), 'Kippen');
    this.railBtn.mirror = button('btn labeled tool', lab(ICONS3D.mirror, 'Spiegeln'), () => this.mirror(), 'Spiegeln');
    this.railBtn.align = button('btn labeled tool', lab(ICONS3D.align, 'Ausrichten'), () => this.align(), 'Ausrichten');
    right.append(...(this.brickBtn ? [this.brickBtn.edit, this.brickBtn.fit] : []), this.railBtn.tilt, this.railBtn.mirror, this.railBtn.align);

    const stage = h('div', 'stage');
    this.stage = stage;
    const host = h('div', 'view-host');
    stage.append(host, this.buildDims());
    body.append(rail, stage, ...(this.fig ? [] : [right]));
    this.root.append(top, body);

    this.view = new View3d(host, this.bed, {
      select: (id) => this.select(id),
      update: (id, next) => this.replace(id, next),
      commit: () => this.commit(),
    });
    if (this.fig) this.view.setFixed(new Set(this.parts.filter(isBase).map((p) => p.id))); // Sockel: keine Griffe, nicht verschiebbar
    if (this.design.bricks) this.view.setHomeZoom(2.4); // Steine sind klein: näher heran
    this.refresh();
    this.startGuide();
    this.scheduleFigureCheck();
    // Eine leere Arbeit mit Klemmbausteinen beginnt gleich mit dem ersten Stein
    if (this.design.bricks && !this.parts.length) window.setTimeout(() => void this.addBrick(), 0);
    // Beim Wechseln der App/Schließen sofort sichern
    document.addEventListener('visibilitychange', this.onHide);
    document.addEventListener('keydown', this.onKey);
    window.addEventListener('pagehide', this.onHide);
  }

  destroy(): void {
    this.coach?.destroy();
    clearTimeout(this.saveTimer);
    clearTimeout(this.figTimer);
    this.figSeq += 1;
    document.removeEventListener('visibilitychange', this.onHide);
    document.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pagehide', this.onHide);
    this.view.destroy();
  }

  // ---------- Speichern (automatisch nach jeder Änderung) ----------
  private onHide = (): void => {
    if (document.visibilityState === 'hidden' || document.visibilityState === undefined) void this.saveNow();
  };

  private scheduleSave(): void {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), 600);
  }

  /** Arbeit sichern (mit Vorschaubild). Mehrere Aufrufe laufen nacheinander. */
  saveNow(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saving = this.saving.then(async () => {
      if (!this.dirty) return;
      if (this.parts.length === 0 && !this.everSaved) {
        this.dirty = false;
        return;
      }
      this.dirty = false;
      try {
        const thumb = this.view.snapshot() ?? undefined;
        this.design = packDesign({ id: this.design.id, created: this.design.created, thumb, guide: this.design.guide, figure: this.design.figure, bricks: this.design.bricks, brickNumber: this.design.brickNumber, studNumber: this.design.studNumber }, this.parts);
        await storage.saveDesign(this.o.profile.id, this.design);
        this.everSaved = true;
      } catch {
        this.dirty = true;
        this.saveTimer = window.setTimeout(() => void this.saveNow(), 5000); // später nochmal versuchen
      }
    });
    return this.saving;
  }

  /** Zur Galerie: erst sichern. */
  private async exit(): Promise<void> {
    await this.saveNow();
    this.o.onExit();
  }

  // ---------- Maße-Leiste ----------
  private buildDims(): HTMLElement {
    this.dims = h('div', 'dims');
    for (const d of DIMS) {
      const b = button('dim', `<span class="dim-ico">${d.icon}</span><span class="dim-val"></span><span class="dim-unit">${d.unit}</span>`, () => void this.editDim(d.field), d.label);
      this.dimEls.set(d.field, b.querySelector('.dim-val')!);
      this.dimBtns.set(d.field, b);
      this.dims.append(b);
    }
    this.lockBtn = button('dim lock active', ICONS.lock, () => {
      this.lock = !this.lock;
      this.view.setLock(this.lock);
      this.refresh();
    }, 'Seitenverhältnis');
    const center = button('dim mitte', `<span class="dim-ico">${ICONS.center}</span><span class="dim-lbl">Mitte</span>`, () => this.centerSelected(), 'In die Mitte');
    this.centerBtn = center;
    this.dims.insertBefore(this.lockBtn, this.dims.children[3]); // Schloss gehört zu Breite/Tiefe/Höhe
    this.dims.append(center);
    return this.dims;
  }

  private async editDim(field: DimField): Promise<void> {
    const p = this.selected();
    if (!p) return;
    const meta = DIMS.find((d) => d.field === field)!;
    if (isBase(p)) {
      // Sockel: nur der Durchmesser (bleibt rund)
      if (field !== 'w' && field !== 'd') return;
      const dia = await openNumpad({ icon: meta.icon, value: p.w, unit: 'mm', min: BASE_MIN, max: BASE_MAX });
      if (dia === null) return;
      this.replace(p.id, resizeBase(p, dia));
      this.commit();
      return;
    }
    if (p.brick && (field === 'w' || field === 'd' || field === 'h')) return; // ein Stein ändert seine Größe nur über "Ändern"
    const top = this.fig ? (field === 'h' ? maxHeightAt(p.z) : this.bed.width) : MAX_SIZE; // Spielfigur: höchstens 30 mm hoch, nicht breiter als die Fläche
    const range = field === 'rot' ? [0, 359.9] : field === 'z' ? [0, this.bed.height] : [MIN_SIZE, top];
    const v = await openNumpad({ icon: meta.icon, value: p[field], unit: meta.unit, min: range[0], max: range[1] });
    if (v === null) return;
    this.replace(p.id, snapBrick(applyDim(p, field, v, this.lock, this.bed)));
    this.commit();
  }

  // ---------- Klemmbausteine ----------
  private async makeBrick(spec: BrickSpec): Promise<Part | null> {
    const busy = busyOverlay();
    const p = await makeBrickPart(spec).catch(() => null);
    busy.close();
    if (p) this.lastBrick = p.brick!;
    else void explain(ICONS.warn, MSG.brickFailed);
    return p;
  }

  /** Neuer Stein aus dem Fenster auf einen freien Platz im Noppenraster. */
  private async addBrick(): Promise<void> {
    const spec = await openBrickDesigner({ last: this.lastBrick });
    const made = spec && (await this.makeBrick(spec));
    if (!made) return;
    const spot = findFreeSpot(made, this.parts, this.printer.bed);
    this.insert(snapBrick({ ...made, x: spot.x, y: spot.y }));
  }

  /** Den gewählten Stein neu zusammenstellen; er bleibt an seinem Platz. */
  private async changeBrick(): Promise<void> {
    const p = this.selected();
    if (!p?.brick) return void explain(ICONS3D.brick, MSG.brickNoSelection);
    const spec = await openBrickDesigner({ edit: p.brick });
    const made = spec && (await this.makeBrick(spec));
    if (!made) return;
    this.replace(p.id, snapBrick({ ...made, id: p.id, x: p.x, y: p.y, z: p.z, rot: p.rot }));
    this.commit();
  }

  private fitLabel(): string {
    return lab(`<b class="fit-no">${this.design.brickNumber ?? '?'}·${this.design.studNumber ?? '?'}</b>`, 'Passwert');
  }

  /** Passwert und Noppenwert ändern (z. B. wenn die Lehrperson andere Zahlen nennt). */
  private async changeFitNumbers(): Promise<void> {
    const n = await openFitNumbers({ fit: this.design.brickNumber, studs: this.design.studNumber });
    if (n === null || !this.brickBtn) return;
    this.design.brickNumber = n.fit;
    this.design.studNumber = n.studs;
    this.brickBtn.fit.innerHTML = this.fitLabel();
    this.scheduleSave();
  }

  /** Stein, auf den ein neuer Körper gesetzt wird: der gewählte Stein oder der, auf dem der gewählte Aufsatz sitzt. */
  private deckTarget(): Part | undefined {
    const s = this.selected();
    if (!s) return undefined;
    if (s.brick) return s;
    return this.parts.find((q) => q.brick && !q.hole && Math.abs(s.z - deckZ(q)) < 0.05 && coversPoint(q, s.x, s.y));
  }

  /** Aufsatz: in die Mitte des Steins, so groß, dass er darauf passt; die Noppen darunter verschwinden im Aufsatz. */
  private onDeck(part: Part, brick: Part): Part {
    const b = partBounds(brick);
    const f = Math.min(1, (b.max[0] - b.min[0]) / part.w, (b.max[1] - b.min[1]) / part.d);
    const r1 = (v: number): number => Math.round(v * 10) / 10;
    const sized = f < 1 ? { ...part, w: r1(part.w * f), d: r1(part.d * f), h: part.kind === 'extrude' ? part.h : r1(part.h * f) } : part;
    return { ...sized, x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: deckZ(brick) };
  }

  /** Neuen Körper aufnehmen und wählen. */
  private insert(p: Part): void {
    this.parts = [...this.parts, p];
    this.selectedId = p.id;
    this.commit();
  }

  // ---------- Zustand ----------
  private selected(): Part | undefined {
    return this.parts.find((p) => p.id === this.selectedId);
  }

  private select(id: string | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.refresh();
  }

  private replace(id: string, next: Part): void {
    this.parts = this.parts.map((p) => (p.id === id ? next : p));
    this.refresh();
  }

  private commit(): void {
    this.history.commit(this.parts);
    this.refresh();
    this.scheduleSave();
    this.scheduleFigureCheck();
  }

  private add(kind: PartKind): void {
    if (this.fig) return this.placeOnBase(makeFigureKind(kind));
    const deck = this.deckTarget();
    if (deck) return this.insert(this.onDeck(createPart(kind), deck));
    const spot = findFreeSpot(kind, this.parts, this.printer.bed);
    const p = createPart(kind, spot.x, spot.y);
    this.parts = [...this.parts, p];
    this.selectedId = p.id;
    this.commit();
  }

  // ---------- Kombinieren ----------
  /** Voll <-> Loch: ein Loch wird nicht gedruckt, sondern schneidet beim Vereinen aus. */
  private toggleHole(): void {
    const p = this.selected();
    if (!p) return;
    this.replace(p.id, { ...p, hole: !p.hole });
    this.commit();
  }

  /** Den gewählten Körper mit allen, die ihn berühren, zu einem Teil vereinen (Löcher schneiden aus). */
  private async merge(): Promise<void> {
    const p = this.selected();
    if (!p) return void explain(ICONS3D.merge, MSG.mergeNoSelection); // Die Taste bleibt anwählbar und erklärt, was zu tun ist
    const busy = busyOverlay();
    const r = await combine(p.id, this.parts).catch(() => ({ kind: 'error' as const }));
    busy.close();
    if (r.kind === 'none') return void explain(ICONS3D.merge, MSG.mergeNothingTouches);
    if (r.kind === 'error') return void explain(ICONS3D.merge, MSG.mergeBroken);
    this.parts = [...this.parts.filter((q) => !r.ids.includes(q.id)), ...(r.part ? [r.part] : [])];
    this.selectedId = r.part?.id ?? null;
    this.commit();
  }

  // ---------- Exportieren ----------
  /** Druckprüfung zeigen, Dateiart wählen, Dateiname vom Kind tippen lassen, speichern (STL/3MF). */
  private async exportModel(): Promise<void> {
    const f = await exportParts(this.parts, this.printer, this.format, this.fig, this.design.brickNumber, this.design.studNumber);
    if (f) {
      this.format = f;
      this.exported = true; // für die Werkstatt: abgeschickt
      this.coach?.update(true);
    }
  }

  private async pickKind(): Promise<void> {
    const kind = await openKindPicker(this.fig);
    if (kind === 'tube') this.addSpecial(makeTubePart(this.printer.bed, 24, 60));
    else if (kind === 'gear') {
      const n = await openNumpad({ icon: SPECIAL_ICONS.gear, value: 10, unit: 'Zähne', min: MIN_TEETH, max: MAX_TEETH });
      if (n !== null) this.addSpecial(makeGearPart(n, 5, this.printer.bed));
    } else if (kind) this.add(kind);
  }

  /** Neuen Körper über die Mitte halten und fallen lassen: er landet auf dem Höchsten, was dort steht (auch auf einem hohen Körper). */
  private dropOnto(part: Part): Part {
    return restOn({ ...part, x: 0, y: 0, z: this.bed.height }, this.parts);
  }

  /** Spielfigur: Körper in die Mitte des Sockels setzen; er fällt auf das, was dort unter ihm ist (Sockel, Körper darunter). */
  private placeOnBase(part: Part): void {
    const rest = this.dropOnto(part);
    const p = { ...rest, h: Math.min(rest.h, maxHeightAt(rest.z)) };
    this.parts = [...this.parts, p];
    this.selectedId = p.id;
    this.commit();
  }

  /** Röhre oder Zahnrad auf einen freien Platz setzen. */
  private addSpecial(part: Part): void {
    const deck = this.deckTarget();
    if (deck) return this.insert(this.onDeck(part, deck));
    const spot = findFreeSpot(part, this.parts, this.printer.bed);
    const p = { ...part, x: spot.x, y: spot.y };
    this.parts = [...this.parts, p];
    this.selectedId = p.id;
    this.commit();
  }

  // ---------- Zeichnen: Umriss -> Körper mit Höhe ----------
  private async drawShape(): Promise<void> {
    const r = await openShapePicker();
    if (r) await this.addDrawn(r.shape, { longest: this.fig ? 14 : 40 }, this.fig ? 8 : 10, `shape:${r.id}`);
  }

  private async drawSketch(): Promise<void> {
    const shape = await openSketch(this.fig);
    if (shape) await this.addDrawn(shape, { longest: this.fig ? 18 : 50 }, 8, 'sketch'); // Spielfigur: passt auf den Sockel
  }

  private async drawText(): Promise<void> {
    const r = await openTextDialog(this.fig); // Spielfigur: ein einzelner Buchstabe
    if (r) await this.addDrawn(r.shape, { scale: r.scale }, this.fig ? 8 : 5, 'text');
  }

  private drawSvg(): void {
    pickSvg(
      (shape) => void this.addDrawn(shape, { longest: 50 }, 8, 'svg'),
      () => void explain(ICONS.warn, MSG.svgBad),
    );
  }

  /** Umriss als Körper auf freien Platz setzen, dann nach der Höhe fragen (Abbrechen behält die Starthöhe). */
  private async addDrawn(shape: Shape, size: OutlineSize, height: number, tag?: string): Promise<void> {
    const probe = makeOutlinePart(shape, size, height, this.bed, 0, 0, tag);
    if (!probe) return void explain(ICONS.warn, MSG.drawEmpty);
    let p: Part;
    const deck = this.fig ? undefined : this.deckTarget();
    if (this.fig) p = this.dropOnto(probe); // Spielfigur: Mitte des Sockels
    else if (deck) p = this.onDeck(probe, deck); // Aufsatz auf den gewählten Stein
    else {
      const spot = findFreeSpot(probe, this.parts, this.printer.bed);
      p = { ...probe, x: spot.x, y: spot.y };
    }
    this.parts = [...this.parts, p];
    this.selectedId = p.id;
    this.refresh();
    const v = await openNumpad({ icon: ICONS.arrowV, value: Math.min(p.h, this.fig ? maxHeightAt(p.z) : p.h), unit: 'mm', min: MIN_SIZE, max: this.fig ? maxHeightAt(p.z) : this.bed.height });
    if (v !== null) this.replace(p.id, applyDim(p, 'h', v, false, this.printer.bed)); // nur die Höhe, nicht gleichmäßig
    this.commit();
  }

  // ---------- Tastenkürzel (PC-Tastatur) ----------
  private onKey = (ev: KeyboardEvent): void => {
    const t = ev.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (document.querySelector('.overlay')) return; // Fenster offen (Zahlentastatur, Auswahl, Rückfrage ...)
    const act = shortcut3dFor(ev);
    if (!act) return;
    ev.preventDefault();
    this.runAction(act, ev.shiftKey);
  };

  /** Aktion ausführen. Tasten, die es in dieser Ansicht nicht gibt (z. B. Loch bei der Spielfigur) oder die gesperrt sind, tun nichts. */
  private runAction(a: Action3d, shift: boolean): void {
    const press = (b: HTMLButtonElement): void => {
      if (b.isConnected && !b.disabled) b.click();
    };
    const p = this.selected();
    const step = shift ? 10 : 1;
    switch (a) {
      case 'undo': return this.undo();
      case 'redo': return this.redo();
      case 'copy':
        if (p && !isBase(p)) {
          this.clip = cloneParts([p])[0];
          this.pasteCount = 0;
        }
        return;
      case 'paste': return this.paste();
      case 'duplicate': return press(this.btn.copy);
      case 'delete': return press(this.btn.del);
      case 'deselect': return this.select(null);
      case 'left':
      case 'right':
      case 'up':
      case 'down': return this.nudge(a, step);
      case 'raise': return this.setDim('z', step);
      case 'lower': return this.setDim('z', -step);
      case 'rotate': return this.setDim('rot', 15);
      case 'rotateBack': return this.setDim('rot', -15);
      case 'next': return this.cycle(1);
      case 'prev': return this.cycle(-1);
      case 'body': return press(this.railBtn.body);
      case 'shapes': return press(this.railBtn.shapes);
      case 'draw': return press(this.railBtn.draw);
      case 'text': return press(this.railBtn.text);
      case 'svg': return press(this.railBtn.svg);
      case 'hole': return press(this.btn.hole);
      case 'merge': return press(this.btn.merge);
      case 'tilt': return press(this.railBtn.tilt);
      case 'mirror': return press(this.railBtn.mirror);
      case 'align': return press(this.railBtn.align);
      case 'center': return press(this.centerBtn);
      case 'home': return this.view.resetView();
      case 'export': return press(this.btn.export);
      case 'help': return openShortcutHelp();
    }
  }

  /** Pfeiltaste: gewählten Körper um `step` mm verschieben, in Richtung wie im Bild; ein aufliegender Körper fällt auf die neue Auflage. */
  private nudge(dir: 'left' | 'right' | 'up' | 'down', step: number): void {
    const p = this.selected();
    if (!p || isBase(p)) return;
    const [dx, dy] = arrowDelta(dir, this.view.yaw);
    const others = this.parts.filter((q) => q.id !== p.id);
    const resting = !p.hole && Math.abs(p.z - supportHeight(p, others, p)) < 0.05;
    const dist = p.brick ? PITCH * (step > 1 ? 2 : 1) : step; // Steine: ein oder zwei Noppen weit
    let next: Part = snapBrick({ ...p, x: p.x + dx * dist, y: p.y + dy * dist });
    if (resting) next = { ...next, z: supportHeight(next, others, p) };
    this.replace(p.id, next);
    this.commit();
  }

  /** Anheben/Absenken (z) oder Drehen (rot) um `delta`. Der Sockel bleibt, wo er ist. */
  private setDim(field: 'z' | 'rot', delta: number): void {
    const p = this.selected();
    if (!p || isBase(p)) return;
    const by = field === 'rot' && p.brick ? Math.sign(delta) * 90 : delta; // Steine drehen in Vierteln
    this.replace(p.id, snapBrick(applyDim(p, field, p[field] + by, this.lock, this.bed)));
    this.commit();
  }

  /** Tab: den nächsten (oder vorherigen) Körper wählen. */
  private cycle(dir: 1 | -1): void {
    const n = this.parts.length;
    if (!n) return;
    const i = this.parts.findIndex((q) => q.id === this.selectedId);
    this.select(this.parts[i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n].id);
  }

  /** Strg+V: Kopie des mit Strg+C gemerkten Körpers, jedes Mal etwas weiter versetzt. */
  private paste(): void {
    if (!this.clip) return;
    this.pasteCount += 1;
    const off = 10 * this.pasteCount;
    const c: Part = snapBrick({ ...cloneParts([this.clip])[0], id: newId(), x: this.clip.x + off, y: this.clip.y - off });
    this.parts = [...this.parts, c];
    this.selectedId = c.id;
    this.commit();
  }

  private duplicate(): void {
    const p = this.selected();
    if (!p) return;
    // Wurde dieser Körper selbst als Kopie gemacht und verschoben, springt die neue Kopie gleich weit
    const srcId = this.copyOf.get(p.id);
    const [dx, dy, dz] = copyOffset(p, srcId ? this.parts.find((q) => q.id === srcId) : undefined);
    let c: Part = { ...p, id: newId(), x: p.x + dx, y: p.y + dy, z: p.z + dz };
    if (p.brick) {
      // ein kopierter Stein kommt auf einen freien Platz im Raster
      const spot = findFreeSpot(p, this.parts, this.printer.bed);
      c = snapBrick({ ...c, x: spot.x, y: spot.y, z: 0 });
    }
    this.copyOf.set(c.id, p.id);
    this.parts = [...this.parts, c];
    this.selectedId = c.id;
    this.commit();
  }

  private async remove(): Promise<void> {
    const p = this.selected();
    if (!p || isBase(p) || !(await confirmDialog(ICONS.trash))) return;
    this.parts = this.parts.filter((q) => q.id !== p.id);
    this.selectedId = null;
    this.commit();
  }

  private centerSelected(): void {
    const p = this.selected();
    if (!p) return;
    // lag der Körper auf etwas (z. B. Text auf einem Quader), landet er in der Mitte auf dem, was dort ist
    const others = this.parts.filter((q) => q.id !== p.id);
    const resting = Math.abs(p.z - supportHeight(p, others, p)) < 0.05;
    const moved = snapBrick(centered(p));
    this.replace(p.id, resting ? restOn(moved, others, p) : moved);
    this.commit();
  }

  private restore(parts: Part[] | null): void {
    if (!parts) return;
    this.parts = cloneParts(parts);
    if (!this.selected()) this.selectedId = null;
    this.refresh();
    this.scheduleSave();
    this.scheduleFigureCheck();
  }

  private undo(): void {
    this.restore(this.history.undo());
  }

  private redo(): void {
    this.restore(this.history.redo());
  }

  private refresh(): void {
    const outside = new Set(this.parts.filter((p) => !p.hole && isOutside(p, this.bed)).map((p) => p.id)); // Löcher werden nicht gedruckt
    const wrong = this.figCheck && !this.figCheck.ok && !this.figCheck.onlyBase;
    for (const id of this.figCheck?.overhangParts ?? []) outside.add(id); // Spielfigur: Körper mit zu großem Überhang rot
    this.view.setParts(this.parts, this.selectedId, outside);
    const sel = this.selected();
    const base = !!sel && isBase(sel);
    this.dims.classList.toggle('off', !sel);
    const brick = !!sel?.brick;
    // Sockel: nur der Durchmesser; Klemmbaustein: Größe nur über "Ändern"
    for (const [f, b] of this.dimBtns) b.disabled = (base && f !== 'w' && f !== 'd') || (brick && (f === 'w' || f === 'd' || f === 'h'));
    this.brickBtn?.edit.classList.toggle('soft', !brick);
    for (const d of DIMS) this.dimEls.get(d.field)!.textContent = sel ? formatNumber(sel[d.field]) : '–';
    this.lockBtn.classList.toggle('active', this.lock);
    this.lockBtn.innerHTML = this.lock ? ICONS.lock : ICONS.unlock;
    this.btn.undo.disabled = !this.history.canUndo;
    this.btn.redo.disabled = !this.history.canRedo;
    this.btn.copy.disabled = !sel || base;
    this.btn.del.disabled = !sel || base;
    this.btn.hole.disabled = !sel || brick;
    this.btn.hole.classList.toggle('active', !!sel?.hole);
    this.btn.merge.classList.toggle('soft', !sel); // nicht gesperrt: ohne Auswahl erklärt die Taste, was zu tun ist
    for (const k of ['tilt', 'mirror', 'align'] as const) this.railBtn[k].disabled = !sel || brick;
    if (brick && this.tiltPanel) this.closeTilt();
    if (!sel && this.tiltPanel) this.closeTilt();
    this.status.classList.toggle('bad', outside.size > 0 || !!wrong);
    this.coach?.update();
  }

  /** Auf das Warnzeichen getippt: erklären, was nicht passt (Spielfigur: alle Prüfungen, sonst nur "außerhalb"). */
  private async showProblems(): Promise<void> {
    if (this.fig) {
      clearTimeout(this.figTimer);
      await this.runFigureCheck(); // aktuellen Stand prüfen
      const c = this.figCheck;
      if (!c) return void (await explain(ICONS.warn, MSG.checkFailed));
      if (c.onlyBase) return void (await explain(ICONS3D.figure, MSG.exportBase));
      const icons = { outside: ICONS3D.bed, tooTall: ICONS3D.height, overhang: ICONS3D.overhang, loose: ICONS3D.loose, thin: ICONS3D.thin };
      return void (await openProblems(figureProblems(c).map((k) => ({ icon: icons[k], text: problemText(k, c) }))));
    }
    // freie Arbeit: die ganze Druckprüfung (Druckbett, schwebt, zu dünn/klein) auf Abruf
    const busy = busyOverlay();
    const model = await buildFinal(this.parts).catch(() => 'error' as const);
    busy.close();
    if (model === 'error') return void (await explain(ICONS.warn, MSG.checkFailed));
    if (!model) return void (await openProblems(this.parts.length ? [{ icon: ICONS.warn, text: MSG.exportEmpty }] : []));
    const icons = { outside: ICONS3D.bed, floating: ICONS3D.lift, thin: ICONS3D.thin };
    const items = freeProblems(printCheck(this.parts, model, this.printer.bed, this.printer.nozzle), this.printer.nozzle).map((p) => ({ icon: icons[p.kind], text: p.text }));
    await openProblems(items);
  }

  // ---------- Spielfigur: laufende Druckprüfung ----------
  /** Kurz nach jeder Änderung prüfen (Höhe, Überhang, lose Teile ...): Warnzeichen oben, Körper mit Überhang werden rot. */
  private scheduleFigureCheck(): void {
    if (!this.fig) return;
    clearTimeout(this.figTimer);
    this.figTimer = window.setTimeout(() => void this.runFigureCheck(), 400);
  }

  private async runFigureCheck(): Promise<void> {
    const seq = ++this.figSeq;
    const parts = this.parts;
    const model = await buildFinal(parts).catch(() => 'error' as const);
    if (seq !== this.figSeq) return; // inzwischen geändert
    this.figCheck = model && model !== 'error' ? figureCheck(parts, model, this.printer.nozzle) : null;
    this.refresh();
  }

  // ---------- Umformen: Kippen, Spiegeln, Ausrichten ----------
  /** Kipp-Fenster auf/zu: Pfeile kippen den gewählten Körper um die gewählte Gradzahl. */
  private toggleTilt(): void {
    if (this.tiltPanel) return this.closeTilt();
    if (!this.selected()) return;
    const panel = h('div', 'tilt-panel');
    const arrow = (txt: string, label: string, axis: 'x' | 'y', sign: 1 | -1, cls: string) =>
      button(`tilt-arrow ${cls}`, txt, () => this.tilt(axis, sign * this.tiltStep), label);
    const steps = h('div', 'tilt-steps');
    const chips: HTMLButtonElement[] = [];
    for (const d of [5, 15, 45, 90]) {
      const c = button('tilt-chip' + (d === this.tiltStep ? ' active' : ''), `${d}°`, () => {
        this.tiltStep = d;
        chips.forEach((x, i) => x.classList.toggle('active', [5, 15, 45, 90][i] === d));
      }, `${d} Grad`);
      chips.push(c);
      steps.append(c);
    }
    const pad = h('div', 'tilt-pad');
    // oben = nach hinten kippen (Oberseite wandert nach hinten), unten = nach vorn, links/rechts entsprechend
    pad.append(arrow('⬆️', 'Nach hinten kippen', 'x', -1, 'up'), arrow('⬅️', 'Nach links kippen', 'y', -1, 'left'), arrow('➡️', 'Nach rechts kippen', 'y', 1, 'right'), arrow('⬇️', 'Nach vorn kippen', 'x', 1, 'down'));
    panel.append(pad, steps, button('tilt-close', ICONS.check, () => this.closeTilt(), 'Fertig'));
    this.stage.append(panel);
    this.tiltPanel = panel;
    this.railBtn.tilt.classList.add('active');
  }

  private closeTilt(): void {
    this.tiltPanel?.remove();
    this.tiltPanel = null;
    this.railBtn.tilt.classList.remove('active');
  }

  private tilt(axis: 'x' | 'y', deg: number): void {
    const p = this.selected();
    if (!p) return;
    this.replace(p.id, tiltPart(p, axis, deg));
    this.commit();
  }

  /** Links und rechts vertauschen. */
  private mirror(): void {
    const p = this.selected();
    if (!p) return;
    this.replace(p.id, mirrorPart(p));
    this.commit();
  }

  /** Mitte auf Mitte mit dem Körper, auf/neben dem er liegt. */
  private align(): void {
    const p = this.selected();
    if (!p) return;
    const a = alignCenter(p, this.parts);
    if (!a) return void explain(ICONS3D.align, MSG.alignNone); // nichts in der Nähe
    this.replace(p.id, a);
    this.commit();
  }

  // ---------- 3D-Werkstatt: Coach ----------
  private startGuide(): void {
    const g = this.design.guide;
    const project = g ? projectByNumber(g.project) : undefined;
    if (!g || !project) return;
    this.coach = new Coach(project, g as GuideState, {
      snapshot: () => this.snapshot(),
      targets: (k) => this.targets(k),
      changed: () => {
        this.design.guide = g;
        this.scheduleSave();
      },
      finished: () => openFinish(project, { onGallery: () => void this.exitTo(this.o.onGallery), onWerkstatt: () => void this.exitTo(this.o.onWerkstatt) }),
    });
    this.stage.prepend(this.coach.el);
  }

  private async exitTo(fn?: () => void): Promise<void> {
    await this.saveNow();
    (fn ?? this.o.onExit)();
  }

  /** Stand für die Prüfung der Schritte. */
  snapshot(): Snapshot {
    return { parts: this.parts, selected: this.selected() ?? null, exported: this.exported, bed: this.printer.bed };
  }

  /** Tasten und Felder, die der Coach hervorheben kann. */
  private targets(k: Highlight): HTMLElement[] {
    const dim = (f: DimField): HTMLElement[] => (this.dimBtns.get(f) ? [this.dimBtns.get(f)!] : []);
    switch (k) {
      case 'body': return [this.railBtn.body];
      case 'shapes': return [this.railBtn.shapes];
      case 'draw': return [this.railBtn.draw];
      case 'text': return [this.railBtn.text];
      case 'svg': return [this.railBtn.svg];
      case 'tilt': return [this.railBtn.tilt];
      case 'mirror': return [this.railBtn.mirror];
      case 'align': return [this.railBtn.align];
      case 'hole': return [this.btn.hole];
      case 'merge': return [this.btn.merge];
      case 'copy': return [this.btn.copy];
      case 'delete': return [this.btn.del];
      case 'undo': return [this.btn.undo];
      case 'export': return [this.btn.export];
      case 'lock': return [this.lockBtn];
      case 'width': return dim('w');
      case 'depth': return dim('d');
      case 'height': return dim('h');
      case 'rot': return dim('rot');
      case 'z': return dim('z');
      default: return [];
    }
  }

}
