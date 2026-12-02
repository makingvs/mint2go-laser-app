// Bilder der Steine für das Stein-Fenster: aus demselben Netz wie der echte Stein gerendert, damit Auswahl und Ergebnis
// gleich aussehen (schräg von vorn rechts oben). Ein gemeinsamer Zeichner, fertige Bilder werden gemerkt.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BODY_HEIGHT, PITCH, STUD_H, gridSize, makeBrickPart, trimRows, type BrickSpec } from './bricks';
import { meshOf, type Part } from './model3d';
import { PART_COLOR } from './view3d';

const W = 320;
const H = 240;
const VIEW = new THREE.Vector3(0.5, -0.72, 0.52).normalize(); // vom Stein zur Kamera
const RIGHT = new THREE.Vector3().crossVectors(VIEW.clone().negate(), new THREE.Vector3(0, 0, 1)).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, VIEW.clone().negate()).normalize();

/** Halbe Bildhöhe in mm, bei der der Stein ganz ins Bild passt. */
export function frameFor(spec: BrickSpec): number {
  const { nx, ny } = gridSize({ ...spec, rows: trimRows(spec.rows) });
  const half = new THREE.Vector3(Math.max(nx, 1) * PITCH, Math.max(ny, 1) * PITCH, BODY_HEIGHT[spec.height] + STUD_H).multiplyScalar(0.5);
  const extent = (a: THREE.Vector3): number => Math.abs(a.x) * half.x + Math.abs(a.y) * half.y + Math.abs(a.z) * half.z;
  return Math.max(extent(UP), (extent(RIGHT) * H) / W) * 1.08;
}

let renderer: THREE.WebGLRenderer | null = null;
const parts = new Map<string, Promise<Part>>();
const pictures = new Map<string, string>();

function render(part: Part, frame: number): string {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(W, H, false);
    renderer.setClearColor(0x000000, 0);
  }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa7c4, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-150, -250, 400);
  scene.add(sun);

  const m = meshOf(part);
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  base.setIndex(m.idx);
  const geometry = toCreasedNormals(base, (35 * Math.PI) / 180);
  const material = new THREE.MeshStandardMaterial({ color: PART_COLOR, roughness: 0.55 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.set(part.w, part.d, part.h);
  scene.add(mesh);
  // Kanten nachziehen: so sind Noppen und Stufen auch in kleinen Bildern gut zu erkennen
  const edges = new THREE.EdgesGeometry(geometry, 30);
  const line = new THREE.LineBasicMaterial({ color: 0x3f5a10, transparent: true, opacity: 0.55 });
  const outline = new THREE.LineSegments(edges, line);
  outline.scale.copy(mesh.scale);
  scene.add(outline);

  const camera = new THREE.OrthographicCamera((-frame * W) / H, (frame * W) / H, frame, -frame, 1, 2000);
  camera.up.set(0, 0, 1);
  const centre = new THREE.Vector3(0, 0, part.h / 2);
  camera.position.copy(VIEW).multiplyScalar(500).add(centre);
  camera.lookAt(centre);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  for (const x of [base, geometry, edges, material, line]) x.dispose();
  return url;
}

/** Bild eines Steins als data-URL. `frame` = halbe Bildhöhe in mm (gleicher Wert = gleicher Maßstab). */
export async function brickPicture(spec: BrickSpec, frame = frameFor(spec)): Promise<string | null> {
  const s: BrickSpec = { ...spec, rows: trimRows(spec.rows) };
  const brick = `${s.rows.join('/')}|${s.height}|${s.form}|${s.hole}`;
  const key = `${brick}|${frame.toFixed(2)}`;
  const known = pictures.get(key);
  if (known) return known;
  try {
    let part = parts.get(brick);
    if (!part) {
      part = makeBrickPart(s);
      parts.set(brick, part);
    }
    const url = render(await part, frame);
    pictures.set(key, url);
    return url;
  } catch {
    parts.delete(brick);
    return null; // ohne Bild bleibt die Beschriftung
  }
}
