/**
 * Modern: the neon highway. A level camera looks down on a floor through a shifted lens, which makes the gentle
 * tilt exact in pixels: the Strike line sits where asked, Strings are a fifth of the width apart there,
 * and at the far end of the look-ahead they are still FAR times that.
 *
 * Order of a frame: mirrored pass (low size) and its blur, main pass, bloom, grade to the screen,
 * then Notes, targets and Hit effects on top, ungraded and without bloom so that they stay high-contrast.
 */
import * as THREE from 'three';
import type { Note } from '../analysis';
import { BELOW, firstAt, notesBetween, stringUnder, type Highway, type View } from '../highway';
import type { DesignSettings } from '../settings';
import { STRING_COLOURS } from '../strings';
import { createPost } from './post';
import { floorTextures, metalTextures } from './textures';

const LOOKAHEAD = 1.8;
/** Size at the far end of the look-ahead compared with the Strike line. */
const FAR = 0.56;
const TARGET_SCALE = 1.3;
const NOTE_HEIGHT = 22;
const FLOOR = -0.28;

const PALETTES = {
  blue: { string: 0x2f8cff, accent: 0x22e0ff, light: 0x2a62ff, sky: 0x040a1c, shadow: [0.0, 0.015, 0.05], tint: [0.94, 1.0, 1.08] },
  violet: { string: 0x9b45ff, accent: 0xff4fd8, light: 0x7a2cff, sky: 0x0d0520, shadow: [0.03, 0.0, 0.05], tint: [1.04, 0.96, 1.08] },
  red: { string: 0xff4a1c, accent: 0xffa21f, light: 0xff2a24, sky: 0x180506, shadow: [0.05, 0.008, 0.0], tint: [1.08, 0.98, 0.92] },
} as const;
export type PaletteName = keyof typeof PALETTES;
export type Effects = DesignSettings['effects'];

const QUALITY = {
  Low: { ratio: 1, samples: 0, mirror: 0.2, levels: 3, first: 4, beams: 4 },
  Medium: { ratio: 1.5, samples: 0, mirror: 0.25, levels: 4, first: 2, beams: 8 },
  High: { ratio: 2, samples: 4, mirror: 0.33, levels: 5, first: 2, beams: 10 },
} as const;
export type QualityName = keyof typeof QUALITY;

interface Frame extends View {
  now: number;
  /** The page's clock, in milliseconds. */
  clock: number;
  /** Seconds since the last frame. */
  dt: number;
  notes: Note[];
  beats: number[];
}

export interface Look {
  effects: Effects;
  quality: QualityName;
  palette: PaletteName;
}

/** A pill (or rounded bar) lying flat on the floor, centred on the origin. */
function pill(width: number, depth: number, thickness = 0) {
  const r = Math.min(width, depth) / 2;
  const shape = new THREE.Shape();
  shape.absarc(width / 2 - r, depth / 2 - r, r, 0, Math.PI / 2, false);
  shape.absarc(-width / 2 + r, depth / 2 - r, r, Math.PI / 2, Math.PI, false);
  shape.absarc(-width / 2 + r, -depth / 2 + r, r, Math.PI, 1.5 * Math.PI, false);
  shape.absarc(width / 2 - r, -depth / 2 + r, r, 1.5 * Math.PI, 2 * Math.PI, false);
  const geometry = thickness ? new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 8 }) : new THREE.ShapeGeometry(shape, 8);
  return geometry.rotateX(-Math.PI / 2);
}

const flat = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...extra });
const glow = (color: number, opacity = 1) => flat(color, { transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });

const STRING_VERTEX = `uniform float uBend; uniform float uLength; uniform float uStrike;
varying float vAlong; varying vec3 vNormalView;
void main() {
  vec3 p = position;
  // A standing wave with its foot at the Strike line.
  float s = (uStrike - p.z) / uLength;
  p.x += uBend * sin(3.14159265 * 4.0 * s) * step(0.0, s) * step(s, 1.0);
  vAlong = s;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const STRING_FRAGMENT = `uniform vec3 uColor; uniform float uPower;
varying float vAlong; varying vec3 vNormalView;
void main() {
  float core = pow(abs(normalize(vNormalView).y * 0.6 + normalize(vNormalView).z * 0.8), 3.0);
  vec3 c = uColor * uPower + vec3(core) * max(0.0, uPower - 0.9) * 0.4;
  float fade = 1.0 - 0.75 * smoothstep(1.0, 1.7, vAlong);
  gl_FragColor = vec4(c * fade, 1.0);
}`;

/** Light around a tube, bending with it. */
const SPILL_VERTEX = `uniform float uBend; uniform float uLength; uniform float uStrike;
varying float vAcross; varying float vAlong;
void main() {
  vec3 p = position;
  float s = (uStrike - p.z) / uLength;
  vAcross = p.x * 2.0;
  vAlong = s;
  p.x = p.x * 0.6 + uBend * sin(3.14159265 * 4.0 * s) * step(0.0, s) * step(s, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const SPILL_FRAGMENT = `uniform vec3 uColor; uniform float uPower;
varying float vAcross; varying float vAlong;
void main() {
  float soft = exp(-9.0 * vAcross * vAcross) * (1.0 - smoothstep(0.7, 1.0, abs(vAcross)));
  float fade = 1.0 - 0.75 * smoothstep(1.0, 1.7, vAlong);
  gl_FragColor = vec4(uColor * soft * fade * uPower * 0.3, 1.0);
}`;

/** A soft glow around a rounded bar of half size uCore, on a quad of size uSize. */
function halo() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uPower: { value: 1 }, uSize: { value: new THREE.Vector2(1, 1) }, uCore: { value: new THREE.Vector2(0.4, 0.2) }, uFall: { value: 0.07 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uPower; uniform vec2 uSize; uniform vec2 uCore; uniform float uFall; varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  float r = min(uCore.x, uCore.y);
  float d = length(max(abs(p) - uCore + r, 0.0)) - r;
  vec2 edge = smoothstep(vec2(0.5), vec2(0.36), abs(vUv - 0.5));
  gl_FragColor = vec4(uColor, exp(-max(d, 0.0) / uFall) * uPower * edge.x * edge.y);
  #include <colorspace_fragment>
}`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Lays a halo of this glow width around a bar of this width and depth. */
function wrap(mesh: THREE.Mesh, w: number, d: number, reach: number) {
  const material = mesh.material as THREE.ShaderMaterial;
  mesh.scale.set(w + 2 * reach, 1, d + 2 * reach);
  material.uniforms.uSize.value.set(w + 2 * reach, d + 2 * reach);
  material.uniforms.uCore.value.set(w / 2, d / 2);
  material.uniforms.uFall.value = reach * 0.3;
}

const BEAM_FRAGMENT = `uniform vec3 uColor; uniform float uPower; uniform float uTime; uniform float uSeed;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float width = 0.12 + 0.88 * vUv.y;
  float x = (vUv.x - 0.5) * 2.0 / width;
  float soft = exp(-3.5 * x * x) * smoothstep(1.0, 0.7, abs(x));
  float along = pow(1.0 - vUv.y, 1.4) * smoothstep(0.0, 0.03, vUv.y);
  float dust = 0.65 + 0.7 * noise(vec2(x * 2.5 + uSeed, vUv.y * 5.0 - uTime * 0.35));
  gl_FragColor = vec4(uColor * soft * along * dust * uPower, 1.0);
}`;
const BEAM_VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** A 16-step lookup table for one palette: a little contrast and saturation, tinted shadows. */
function lookup(palette: (typeof PALETTES)[PaletteName]) {
  const data = new Uint8Array(256 * 16 * 4);
  for (let b = 0; b < 16; b++)
    for (let g = 0; g < 16; g++)
      for (let r = 0; r < 16; r++) {
        const source = [r / 15, g / 15, b / 15];
        const grey = 0.21 * source[0] + 0.72 * source[1] + 0.07 * source[2];
        const out = source.map((v, i) => {
          let c = grey + (v - grey) * 1.15;
          c = Math.max(0, Math.min(1, c));
          c += (c * c * (3 - 2 * c) - c) * 0.35;
          c = c * (1 + (palette.tint[i] - 1) * (1 - c)) + palette.shadow[i] * (1 - c) * (1 - c);
          return Math.round(255 * Math.max(0, Math.min(1, c)));
        });
        data.set([...out, 255], (g * 256 + b * 16 + r) * 4);
      }
  const map = new THREE.DataTexture(data, 256, 16);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Throws where WebGL 2 cannot be had. `lost` is called if the context goes away later. */
export function createModern(surface: HTMLElement, look: Look, lost: () => void) {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const post = createPost(renderer);
  const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const camera = new THREE.PerspectiveCamera();
  const world = new THREE.Scene();
  /** Everything the floor reflects. Turned upside down below the floor for the mirrored pass. */
  const standing = new THREE.Group();
  /** Notes, targets and effects: drawn last. Their Notes are reflected too. */
  const over = new THREE.Scene();
  const notesGroup = new THREE.Group();
  over.add(notesGroup);
  world.add(standing);

  const hemisphere = new THREE.HemisphereLight(0x9fb4ff, 0x100c18, 0.9);
  const key = new THREE.DirectionalLight(0xffffff, 0.5);
  key.position.set(2, 6, 2);
  const lamps = [new THREE.PointLight(0xffffff, 30, 0, 1.6), new THREE.PointLight(0xffffff, 30, 0, 1.6)];
  world.add(hemisphere, key, ...lamps);

  // Floor
  let floorMaps: ReturnType<typeof floorTextures> | null = null;
  const mirrorUniforms = { tSharp: { value: post.black as THREE.Texture }, tSoft: { value: post.black as THREE.Texture }, uRes: { value: new THREE.Vector2(1, 1) }, uReflect: { value: 1 } };
  const withMirror = (material: THREE.Material, roughness: string, shift: string) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, mirrorUniforms);
      shader.fragmentShader = `uniform sampler2D tSharp; uniform sampler2D tSoft; uniform vec2 uRes; uniform float uReflect;\n${shader.fragmentShader}`.replace(
        '#include <opaque_fragment>',
        `{ vec2 suv = gl_FragCoord.xy / uRes + ${shift};
           float rough = clamp(${roughness}, 0.0, 1.0);
           vec3 seen = mix(texture2D(tSharp, suv).rgb, texture2D(tSoft, suv).rgb, smoothstep(0.15, 0.7, rough));
           outgoingLight += seen * uReflect * (1.0 - 0.7 * rough); }
         #include <opaque_fragment>`,
      );
    };
    return material;
  };
  const floorPlain = withMirror(new THREE.MeshBasicMaterial({ color: 0x0b0d16 }), '0.35', 'vec2(0.0)');
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), floorPlain);
  world.add(floor);

  // Metal frame: two rails, posts beside them and a bar under the Strike line.
  const metalPlain = new THREE.MeshBasicMaterial({ color: 0x232838 });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const frame: THREE.Mesh[] = [];
  const trimMaterial = flat(0xffffff);
  const rails = [-1, 1].map((side) => {
    const rail = new THREE.Mesh(unit.clone(), metalPlain as THREE.Material);
    const trim = new THREE.Mesh(unit, trimMaterial);
    standing.add(rail, trim);
    frame.push(rail);
    return { rail, trim, side };
  });
  const posts = Array.from({ length: 8 }, (_, i) => {
    const post_ = new THREE.Mesh(unit, metalPlain as THREE.Material);
    const cap = new THREE.Mesh(unit, trimMaterial);
    standing.add(post_, cap);
    frame.push(post_);
    return { post: post_, cap, side: i % 2 ? 1 : -1, step: i >> 1 };
  });

  // Strings
  let strikeZ = -13;
  let farZ = -23;
  const stringGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1, 8, 160, true).rotateX(-Math.PI / 2);
  const strings = [0, 1, 2, 3, 4].map((i) => {
    const material = new THREE.ShaderMaterial({
      vertexShader: STRING_VERTEX,
      fragmentShader: STRING_FRAGMENT,
      uniforms: { uColor: { value: new THREE.Color() }, uPower: { value: 0.5 }, uBend: { value: 0 }, uLength: { value: 10 }, uStrike: { value: 0 } },
    });
    const mesh = new THREE.Mesh(stringGeometry.clone(), material);
    mesh.position.x = i - 2;
    mesh.frustumCulled = false;
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 1, 160).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ vertexShader: SPILL_VERTEX, fragmentShader: SPILL_FRAGMENT, uniforms: material.uniforms, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    spill.position.y = -0.04;
    spill.frustumCulled = false;
    mesh.add(spill);
    standing.add(mesh);
    return { mesh, uniforms: material.uniforms };
  });
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  const strikeBar = new THREE.Mesh(unit, flat(0xffffff));
  standing.add(strikeBar);
  const beatLines = Array.from({ length: 8 }, () => {
    const line = new THREE.Mesh(unit, flat(0xffffff, { transparent: true, opacity: 0.2, depthWrite: false }));
    standing.add(line);
    return line;
  });

  // Beams
  const beams = Array.from({ length: 10 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const step = i >> 1;
    const material = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      uniforms: { uColor: { value: new THREE.Color() }, uPower: { value: 0.3 }, uTime: { value: 0 }, uSeed: { value: i * 7.3 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), material);
    standing.add(mesh);
    return { mesh, uniforms: material.uniforms, side, step };
  });

  // Targets and Hit effects
  let noteWidth = 0.68;
  let noteDepth = 0.28;
  const targetFill = flat(0x05060c, { transparent: true, opacity: 0.82, depthTest: false });
  const targets = [0, 1, 2, 3, 4].map((i) => {
    const group = new THREE.Group();
    const rim = new THREE.Mesh(undefined, flat(0xffffff, { depthTest: false }));
    const inside = new THREE.Mesh(undefined, targetFill);
    const lit = new THREE.Mesh(undefined, glow(0xffffff, 0));
    const ring = new THREE.Mesh(undefined, glow(0xffffff, 0));
    const aura = new THREE.Mesh(quad, halo());
    rim.renderOrder = 1;
    inside.renderOrder = 2;
    lit.renderOrder = 3;
    ring.renderOrder = 9;
    group.add(aura, rim, inside, lit, ring);
    group.position.x = i - 2;
    over.add(group);
    return { group, rim, inside, lit, ring, aura };
  });
  const sparkGeometry = new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2);
  const sparks = [0, 1, 2, 3, 4].map(() =>
    Array.from({ length: 9 }, () => {
      const spark = new THREE.Mesh(sparkGeometry, glow(0xffffff));
      spark.renderOrder = 10;
      spark.visible = false;
      over.add(spark);
      return spark;
    }),
  );

  // Notes: a dark edge, then the face in its String's colour. A Hold also has a dark bar and a tail.
  const noteEdge = flat(0x020308, { transparent: true, depthTest: false });
  const pool = Array.from({ length: 48 }, () => {
    const group = new THREE.Group();
    const edge = new THREE.Mesh(undefined, noteEdge.clone());
    const face = new THREE.Mesh(undefined, flat(0xffffff, { transparent: true, depthTest: false }));
    const mark = new THREE.Mesh(undefined, flat(0x11131f, { transparent: true, depthTest: false }));
    // A Hold's tail is a dark channel with bright sides, so that it does not pass for a brighter String.
    const tailEdge = new THREE.Mesh(unit, flat(0xffffff, { transparent: true, depthTest: false }));
    const tail = new THREE.Mesh(unit, flat(0xffffff, { transparent: true, depthTest: false }));
    const aura = new THREE.Mesh(quad, halo());
    const tailAura = new THREE.Mesh(quad, halo());
    const core = new THREE.Mesh(undefined, flat(0xffffff, { transparent: true, depthTest: false }));
    aura.renderOrder = tailAura.renderOrder = 3;
    core.renderOrder = 7.5;
    tailEdge.renderOrder = 4;
    tail.renderOrder = 5;
    edge.renderOrder = 6;
    face.renderOrder = 7;
    mark.renderOrder = 8;
    group.add(aura, tailAura, tailEdge, tail, edge, face, core, mark);
    group.visible = false;
    notesGroup.add(group);
    return { group, edge, face, mark, tail, tailEdge, aura, tailAura, core };
  });

  const struck = [-1e9, -1e9, -1e9, -1e9, -1e9];
  const tapped = [-1e9, -1e9, -1e9, -1e9, -1e9];
  let { palette, quality } = look;
  let effects = { ...look.effects };
  let width = 0;
  let height = 0;
  let focal = 1;
  let spacing = 70;
  let strikeY = 0;
  let principal = 0;
  let cameraHeight = 10;
  let level = 1;
  let environment: THREE.WebGLRenderTarget | null = null;
  let targetsList: THREE.WebGLRenderTarget[] = [];
  let main: THREE.WebGLRenderTarget;
  let mirror: THREE.WebGLRenderTarget;
  let scratch: THREE.WebGLRenderTarget;
  let sharp: THREE.WebGLRenderTarget;
  let soft: THREE.WebGLRenderTarget;
  let bloomLevels: THREE.WebGLRenderTarget[] = [];

  const colour = new THREE.Color();

  /** Far things fade into the sky. */
  const fog = () => (world.fog = new THREE.Fog(PALETTES[palette].sky, -farZ * 0.94, -farZ * 1.4));

  function paint() {
    const p = PALETTES[palette];
    world.background = new THREE.Color(p.sky);
    fog();
    strings.forEach((s, i) => s.uniforms.uColor.value.set(STRING_COLOURS[i]));
    targets.forEach((t, i) => (t.rim.material as THREE.MeshBasicMaterial).color.set(STRING_COLOURS[i]));
    beams.forEach((b, i) => b.uniforms.uColor.value.setHex(i % 4 < 2 ? p.light : p.accent));
    lamps[0].color.setHex(p.light);
    lamps[1].color.setHex(p.accent);
    trimMaterial.color.setHex(p.accent);
    strikeBar.material.color.setHex(p.accent).multiplyScalar(2);
    post.final.uniforms.tLut.value?.dispose();
    post.final.uniforms.tLut.value = lookup(p);

    environment?.dispose();
    environment = null;
    world.environment = null;
    if (!effects.pbr) return;
    // A few glowing strips in the dark, for the metal to reflect.
    const room = new THREE.Scene();
    room.background = new THREE.Color(p.sky);
    const strip = (hex: number, power: number, x: number, y: number, z: number, w: number, h: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(hex));
      mesh.material.color.multiplyScalar(power);
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      room.add(mesh);
    };
    strip(p.string, 3, -6, 2, -2, 1.5, 8);
    strip(p.accent, 3, 6, 3, -1, 1.5, 8);
    strip(0xffffff, 1.5, 0, 8, 1, 8, 1);
    strip(p.light, 2, 0, 1, -8, 12, 2);
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromScene(room, 0.04);
    world.environment = environment.texture;
    pmrem.dispose();
    room.traverse((o) => o instanceof THREE.Mesh && (o.geometry.dispose(), o.material.dispose()));
  }

  function layout() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    spacing = width / 5;
    strikeY = height - BELOW;
    const farY = height * 0.13;
    principal = (farY - FAR * strikeY) / (1 - FAR);
    focal = height * 1.2;
    const strikeDepth = focal / spacing;
    strikeZ = -strikeDepth;
    farZ = -strikeDepth / FAR;
    cameraHeight = (strikeY - principal) / spacing;
    const near = 1;
    camera.position.set(0, cameraHeight, 0);
    camera.projectionMatrix.makePerspective((-width / 2) * (near / focal), (width / 2) * (near / focal), principal * (near / focal), -(height - principal) * (near / focal), near, 200);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    noteWidth = Math.min(spacing * 0.68, 60) / spacing;
    // Screen pixels along the floor are foreshortened; this keeps a Note NOTE_HEIGHT tall at the line.
    const foreshorten = (strikeY - principal) / focal;
    const perPixel = strikeDepth / (focal * foreshorten);
    noteDepth = NOTE_HEIGHT * perPixel;

    /** The depth at which the floor reaches this screen height. */
    const depthAt = (y: number, level_: number) => (focal * (cameraHeight - level_)) / (y - principal);
    const back = depthAt(-20, FLOOR);
    const front = depthAt(height + 40, FLOOR) * 0.9;
    floor.scale.set(40, 1, back - front);
    floor.position.set(0, FLOOR, -(back + front) / 2);
    for (const map of Object.values(floorMaps ?? {})) map.repeat.set(5, (back - front) / 8);

    const length = farZ * -1 - strikeDepth;
    for (const { rail, trim, side } of rails) {
      rail.scale.set(0.16, 0.3, back - front);
      rail.position.set(side * 2.58, FLOOR + 0.15, -(back + front) / 2);
      // Bolts repeat along the rail.
      const uv = rail.geometry.attributes.uv;
      const base = unit.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, base.getX(i) * (i < 8 ? (back - front) * 2 : 1), base.getY(i) * (i >= 8 && i < 16 ? (back - front) * 2 : 1));
      uv.needsUpdate = true;
      trim.scale.set(0.035, 0.035, back - front);
      trim.position.set(side * 2.47, FLOOR + 0.3, -(back + front) / 2);
    }
    for (const { post: p, cap, side, step } of posts) {
      const z = -(strikeDepth + length * (0.3 + 0.36 * step));
      p.scale.set(0.3, 1.1, 0.3);
      p.position.set(side * 3.05, FLOOR + 0.55, z);
      cap.scale.set(0.34, 0.08, 0.34);
      cap.position.set(side * 3.05, FLOOR + 1.14, z);
    }
    for (const { mesh, uniforms } of strings) {
      mesh.scale.set(1, 1, back - front);
      // The wave is worked out in unscaled geometry units along z.
      mesh.position.z = -(back + front) / 2;
      uniforms.uStrike.value = (strikeZ - mesh.position.z) / (back - front);
      uniforms.uLength.value = length / (back - front);
    }
    for (const { mesh, side, step } of beams) {
      const z = -(strikeDepth + length * (0.12 + 0.24 * step));
      mesh.position.set(side * (2.75 + 0.22 * step), FLOOR, z);
      mesh.scale.set(2.2, 7.5, 1);
    }
    lamps[0].position.set(-2.6, 2.2, strikeZ - length * 0.25);
    lamps[1].position.set(2.6, 2.2, strikeZ - length * 0.75);
    strikeBar.scale.set(5.1, 0.04, 3 * perPixel);
    strikeBar.position.set(0, -0.05, strikeZ);
    for (const line of beatLines) line.scale.set(5, 0.01, 1.5 * perPixel);

    const w = noteWidth * TARGET_SCALE;
    const d = noteDepth * TARGET_SCALE;
    const px = 1 / spacing;
    const shapes = { rim: pill(w, d), inside: pill(w - 5 * px, d - 5 * perPixel) };
    // The shapes of the last size are let go.
    for (const t of targets) for (const mesh of [t.rim, t.inside, t.ring]) mesh.geometry.dispose();
    for (const mesh of [pool[0].edge, pool[0].face, pool[0].mark, pool[0].core]) mesh.geometry.dispose();
    for (const t of targets) {
      t.rim.geometry = shapes.rim;
      t.inside.geometry = shapes.inside;
      t.lit.geometry = shapes.inside;
      // A hollow ring: the pill with a smaller pill cut out.
      const ring = new THREE.Shape(pillPoints(w, d));
      ring.holes.push(new THREE.Path(pillPoints(w - 8 * px, d - 8 * perPixel)));
      t.ring.geometry = new THREE.ShapeGeometry(ring).rotateX(-Math.PI / 2);
      wrap(t.aura, w, d, 13 * px);
      t.group.position.z = strikeZ;
    }
    const noteShapes = { core: pill(noteWidth * 0.72, noteDepth * 0.4), edge: pill(noteWidth + 4 * px, noteDepth + 4 * perPixel), face: pill(noteWidth, noteDepth), mark: pill(noteWidth * 0.45, noteDepth * 0.26) };
    for (const n of pool) {
      n.edge.geometry = noteShapes.edge;
      n.face.geometry = noteShapes.face;
      n.mark.geometry = noteShapes.mark;
      n.core.geometry = noteShapes.core;
      wrap(n.aura, noteWidth, noteDepth, 14 * px);
    }
    fog();
    resize();
  }

  function pillPoints(w: number, d: number): THREE.Vector2[] {
    const r = d / 2;
    const points: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = -Math.PI / 2 + (i / 24) * Math.PI * 2;
      const side = i <= 12 ? 1 : -1;
      points.push(new THREE.Vector2(side * (w / 2 - r) + r * Math.cos(a), r * Math.sin(a)));
    }
    return points;
  }

  /** The textured materials, made when first wanted. */
  let pbr: { floor: THREE.Material; metal: THREE.Material } | null = null;
  function materials() {
    const maps = (floorMaps = floorTextures());
    const floorPbr = new THREE.MeshStandardMaterial({ ...maps, metalness: 0.55, roughness: 1, envMapIntensity: 0.5, normalScale: new THREE.Vector2(0.45, 0.45) });
    return {
      floor: withMirror(floorPbr, 'roughnessFactor', 'vec2(normal.x, normal.z) * 0.025'),
      metal: new THREE.MeshStandardMaterial({ ...metalTextures(), color: 0xaab0c4, metalness: 0.9, roughness: 1, envMapIntensity: 1.6 }),
    };
  }

  function dress() {
    if (effects.pbr) pbr ??= materials();
    floor.material = effects.pbr ? pbr!.floor : floorPlain;
    for (const mesh of frame) mesh.material = effects.pbr ? pbr!.metal : metalPlain;
  }

  /** Render targets for the current size and quality. */
  function resize() {
    const q = QUALITY[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.ratio));
    renderer.setSize(width, height, false);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    for (const t of targetsList) t.dispose();
    targetsList = [];
    const make = (w: number, h: number, extra: THREE.RenderTargetOptions = {}) => {
      const t = new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, ...extra });
      targetsList.push(t);
      return t;
    };
    main = make(size.x, size.y, { depthBuffer: true, samples: q.samples });
    mirror = make(size.x * q.mirror, size.y * q.mirror, { depthBuffer: true });
    scratch = make(mirror.width, mirror.height);
    sharp = make(mirror.width, mirror.height);
    soft = make(mirror.width / 2, mirror.height / 2);
    bloomLevels = Array.from({ length: q.levels }, (_, i) => make(size.x / (q.first << i), size.y / (q.first << i)));
    beams.forEach((b, i) => (b.mesh.userData.on = i < q.beams));
  }

  function place(frame_: Frame) {
    const { now, clock, notes, beats, outcomes, pressed, held } = frame_;
    const still = reduced.matches;
    const length = strikeZ - farZ;
    const z = (time: number) => strikeZ - ((time - now) / LOOKAHEAD) * length;

    for (let i = 0; i < 5; i++) {
      const age = (clock - struck[i]) / 1000;
      const flare = Math.max(0, 1 - age / 0.5);
      const u = strings[i].uniforms;
      let bend = 0;
      if (!still) {
        if (flare > 0) bend = 0.16 * Math.exp(-age / 0.18) * flare * Math.cos(age * 90);
        if (held[i] && Math.abs(bend) < 0.05) bend = 0.05 * Math.cos(clock * 0.09);
      }
      // Cylinder geometry is scaled along z only, so x is still in world units.
      u.uBend.value = bend;
      u.uPower.value = 1.35 + (still ? 1.1 : 2.6) * flare * flare + (held[i] ? 1.6 : 0);

      const t = targets[i];
      const flash = Math.max(0, 1 - age / 0.22);
      const press = pressed[i] ? 1 : Math.max(0, 1 - (clock - tapped[i]) / 120);
      const lit = t.lit.material as THREE.MeshBasicMaterial;
      lit.color.set(STRING_COLOURS[i]);
      lit.opacity = Math.max(flash * 0.9, held[i] ? 0.7 : 0.22 * press);
      t.lit.visible = lit.opacity > 0;
      (t.rim.material as THREE.MeshBasicMaterial).color.set(held[i] ? '#ffffff' : STRING_COLOURS[i]);
      const ring = t.ring.material as THREE.MeshBasicMaterial;
      const r = still ? 0 : Math.max(0, 1 - age / 0.36);
      t.ring.visible = r > 0;
      const aura = (t.aura.material as THREE.ShaderMaterial).uniforms;
      aura.uColor.value.set(STRING_COLOURS[i]);
      aura.uPower.value = 0.55 + 0.45 * Math.max(flash, press);
      ring.opacity = r;
      ring.color.set(STRING_COLOURS[i]).lerp(colour.setHex(0xffffff), 0.3);
      t.ring.scale.setScalar(1 + 0.7 * (1 - r * r));

      const burst = still ? 0 : Math.max(0, 1 - age / 0.28);
      sparks[i].forEach((spark, k) => {
        spark.visible = burst > 0;
        if (!burst) return;
        const angle = Math.PI * (0.9 + (k * 1.2) / 8);
        const far = (0.4 + 0.75 * (1 - burst * burst)) * noteWidth * 1.3;
        spark.position.set(i - 2 + Math.cos(angle) * far, 0.05, strikeZ + Math.sin(angle) * far * 1.4);
        spark.scale.setScalar((k % 2 ? 0.08 : 0.13) * (0.4 + 0.6 * burst));
        spark.scale.z *= 1.7;
        const material = spark.material as THREE.MeshBasicMaterial;
        material.color.set(k % 2 ? STRING_COLOURS[i] : '#ffffff');
        material.opacity = Math.min(1, 2 * burst);
      });
    }

    let used = 0;
    for (const note of notesBetween(notes, now - 0.3, now + LOOKAHEAD * 1.08)) {
      const end = note.time + note.duration;
      const outcome = outcomes.get(note);
      if (outcome === 'done' || used === pool.length) continue;
      const n = pool[used++];
      n.group.visible = true;
      n.group.position.x = note.string - 2;
      const tint = STRING_COLOURS[note.string];
      const hit = outcome === 'held' || outcome === 'dropped';
      const head = hit ? strikeZ : z(note.time);
      const fade = (outcome === 'missed' || outcome === 'dropped' ? 0.35 : 1) * Math.max(0, 1 - Math.max(0, now - end) / 0.3) * Math.min(1, (LOOKAHEAD * 1.08 - (note.time - now)) / 0.15);
      (n.face.material as THREE.MeshBasicMaterial).opacity = fade;
      const auraOf = (n.aura.material as THREE.ShaderMaterial).uniforms;
      auraOf.uColor.value.set(tint);
      auraOf.uPower.value = 0.8 * fade;
      n.aura.position.z = head;
      n.aura.visible = !hit;
      n.core.position.z = head;
      n.core.visible = !hit;
      (n.core.material as THREE.MeshBasicMaterial).color.set(tint).lerp(colour.setHex(0xffffff), 0.65);
      (n.core.material as THREE.MeshBasicMaterial).opacity = fade;
      for (const mesh of [n.edge, n.face, n.mark]) {
        mesh.position.z = head;
        mesh.visible = !hit;
        (mesh.material as THREE.MeshBasicMaterial).opacity = fade;
      }
      n.mark.visible &&= note.duration > 0;
      (n.face.material as THREE.MeshBasicMaterial).color.set(tint);
      n.tail.visible = n.tailEdge.visible = n.tailAura.visible = note.duration > 0;
      if (note.duration) {
        const top = Math.max(z(end), farZ - 1);
        const size = Math.max(0.001, head - top);
        n.tail.position.set(0, 0, head - size / 2);
        n.tailEdge.position.copy(n.tail.position);
        n.tail.scale.set(noteWidth * 0.5 - 7 / spacing, 0.02, size);
        n.tailEdge.scale.set(noteWidth * 0.5, 0.01, size);
        const sides = n.tailEdge.material as THREE.MeshBasicMaterial;
        sides.color.set(tint).lerp(colour.setHex(0xffffff), 0.6);
        sides.opacity = fade;
        const tailGlow = (n.tailAura.material as THREE.ShaderMaterial).uniforms;
        wrap(n.tailAura, noteWidth * 0.5, size, 11 / spacing);
        tailGlow.uColor.value.set(tint);
        tailGlow.uPower.value = (outcome === 'held' ? 1 : 0.6) * fade;
        n.tailAura.position.copy(n.tail.position);
        const material = n.tail.material as THREE.MeshBasicMaterial;
        // Fills with its colour while it is held.
        material.color.set(outcome === 'held' ? tint : '#05060c');
        material.opacity = fade * 0.92;
        // A Hold being kept down shakes along with its String.
        if (outcome === 'held') n.group.position.x += strings[note.string].uniforms.uBend.value * 0.5;
      }
    }
    for (let i = used; i < pool.length; i++) pool[i].group.visible = false;

    const next = firstAt(beats, now, Number);
    beatLines.forEach((line, i) => {
      line.visible = beats[next + i] < now + LOOKAHEAD;
      if (line.visible) line.position.set(0, -0.1, z(beats[next + i]));
    });
  }

  function lights(frame_: Frame) {
    // The Multiplier eases in and out, so a miss never makes the screen jump.
    level += (frame_.multiplier - level) * Math.min(1, frame_.dt / 0.45);
    const boost = (level - 1) / 3;
    const time = reduced.matches ? 0 : frame_.clock / 1000;
    post.final.uniforms.uBloom.value = 0.38 + 0.5 * boost;
    post.final.uniforms.uTime.value = time % 100;
    for (const b of beams) {
      b.uniforms.uPower.value = 0.22 + 0.34 * boost;
      b.uniforms.uTime.value = time;
      b.mesh.rotation.z = b.side * (0.16 - 0.06 * b.step) + (reduced.matches ? 0 : 0.09 * Math.sin(time * 0.5 + b.step * 1.7));
      b.mesh.visible = effects.beams && b.mesh.userData.on;
    }
    for (const lamp of lamps) lamp.intensity = 10 + 24 * boost;
    trimMaterial.color.setHex(PALETTES[palette].accent).multiplyScalar(0.7 + 0.7 * boost);
  }

  function render() {
    if (effects.reflections) {
      // Upside down about the floor, which is where a mirror would show it.
      standing.scale.y = -1;
      standing.position.y = 2 * FLOOR;
      world.add(notesGroup);
      notesGroup.scale.y = -1;
      notesGroup.position.y = 2 * FLOOR;
      floor.visible = false;
      strikeBar.visible = false;
      // Reflected Notes are kept faint, so that none is taken for a Note.
      const bright = pool.flatMap((n) => [n.aura, n.tailAura, n.core]).filter((m) => m.visible);
      for (const m of bright) m.visible = false;
      for (const n of pool) (n.face.material as THREE.MeshBasicMaterial).color.multiplyScalar(0.22);
      const background = world.background;
      world.background = null;
      renderer.setClearColor(0x000000, 1);
      renderer.setRenderTarget(mirror);
      renderer.render(world, camera);
      world.background = background;
      for (const m of bright) m.visible = true;
      floor.visible = strikeBar.visible = true;
      for (const n of pool) (n.face.material as THREE.MeshBasicMaterial).color.multiplyScalar(1 / 0.22);
      standing.scale.y = 1;
      standing.position.y = 0;
      over.add(notesGroup);
      notesGroup.scale.y = 1;
      notesGroup.position.y = 0;

      post.blur(mirror.texture, scratch, 0.8 / mirror.width, 0);
      post.blur(scratch.texture, sharp, 0, 0.8 / mirror.height);
      post.blur(sharp.texture, soft, 2 / mirror.width, 0);
      post.blur(soft.texture, scratch, 0, 3 / mirror.height);
    }
    mirrorUniforms.tSharp.value = effects.reflections ? sharp.texture : post.black;
    mirrorUniforms.tSoft.value = effects.reflections ? scratch.texture : post.black;
    mirrorUniforms.uRes.value.set(main.width, main.height);
    mirrorUniforms.uReflect.value = 0.9;

    renderer.setRenderTarget(main);
    renderer.render(world, camera);

    if (effects.bloom) post.bloom(main, bloomLevels);
    post.final.uniforms.tScene.value = main.texture;
    post.final.uniforms.tBloom.value = effects.bloom ? bloomLevels[0].texture : post.black;
    post.final.uniforms.uGrade.value = +effects.grade;
    post.draw(post.final, null);

    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(over, camera);
    renderer.autoClear = true;
  }

  /** A long press or a hidden tab can take the context; a lost one is not waited for. */
  const onLost = (event: Event) => {
    event.preventDefault();
    lost();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  surface.append(canvas);
  dress();
  layout();
  paint();
  const observer = new ResizeObserver(layout);
  observer.observe(canvas);
  let last = performance.now();

  return {
    reducedMotion: () => reduced.matches,
    draw(now: number, notes: Note[], beats: number[], view: View) {
      if (!width || !height) return;
      const clock = performance.now();
      const frame_ = { ...view, now, notes, beats, clock, dt: Math.min(0.1, (clock - last) / 1000) };
      last = clock;
      place(frame_);
      lights(frame_);
      render();
    },
    stringAt: (x: number, y: number) => stringUnder(surface, x, y),
    strike(i: number) {
      struck[i] = performance.now();
    },
    tap(i: number) {
      tapped[i] = performance.now();
    },
    still(i: number) {
      struck[i] = -1e9;
    },
    setEffects(next: Effects) {
      const rebuild = next.pbr !== effects.pbr;
      effects = { ...next };
      if (!rebuild) return;
      dress();
      layout();
      paint();
    },
    setPalette(name: PaletteName) {
      if (name === palette) return;
      palette = name;
      paint();
    },
    setQuality(name: QualityName) {
      if (name === quality) return;
      quality = name;
      resize();
    },
    /** Frees everything on the graphics card, with the context. */
    destroy() {
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  } satisfies Highway & Record<string, unknown>;
}
