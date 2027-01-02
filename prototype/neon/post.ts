/** Full-screen passes: blur, bloom and the final grade. All inputs and outputs are linear light. */
import * as THREE from 'three';

const VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function pass(fragment: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: `varying vec2 vUv;\n${fragment}`, uniforms, depthTest: false, depthWrite: false, ...extra });
}

/** Seven-sample Gaussian in one direction. */
const BLUR = `uniform sampler2D tMap; uniform vec2 uStep;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 0.27;
  c += (texture2D(tMap, vUv + uStep * 1.4).rgb + texture2D(tMap, vUv - uStep * 1.4).rgb) * 0.27;
  c += (texture2D(tMap, vUv + uStep * 3.3).rgb + texture2D(tMap, vUv - uStep * 3.3).rgb) * 0.095;
  gl_FragColor = vec4(c, 1.0);
}`;

const DOWN = `uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    c *= max(0.0, l - uThreshold) / max(l, 0.001);
    c = min(c, vec3(6.0));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const UP = `uniform sampler2D tMap; uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 0.4;
  c += texture2D(tMap, vUv + uTexel * vec2( 1.0, 0.0)).rgb * 0.15;
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, 0.0)).rgb * 0.15;
  c += texture2D(tMap, vUv + uTexel * vec2( 0.0, 1.0)).rgb * 0.15;
  c += texture2D(tMap, vUv + uTexel * vec2( 0.0,-1.0)).rgb * 0.15;
  gl_FragColor = vec4(c, 1.0);
}`;

const FINAL = `uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tLut;
uniform float uBloom; uniform float uGrade; uniform float uTime;
// Identity in the darks and mids; only what is brighter than white is rolled off.
vec3 shoulder(vec3 c) { return mix(c, 0.75 + 0.25 * (1.0 - exp(-(c - 0.75) / 0.25)), step(0.75, c)); }
vec3 lut(vec3 c) {
  float b = c.b * 15.0; float i = floor(b); float j = min(i + 1.0, 15.0);
  vec2 p = vec2(c.r * 15.0 + 0.5, c.g * 15.0 + 0.5);
  vec3 a = texture2D(tLut, vec2((p.x + i * 16.0) / 256.0, p.y / 16.0)).rgb;
  vec3 d = texture2D(tLut, vec2((p.x + j * 16.0) / 256.0, p.y / 16.0)).rgb;
  return mix(a, d, b - i);
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  c = shoulder(c);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  if (uGrade > 0.5) {
    c = lut(clamp(c, 0.0, 1.0));
    vec2 v = vUv - 0.5;
    c *= 1.0 - 0.55 * smoothstep(0.25, 0.75, length(v * vec2(1.0, 0.85)));
    c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 96.0;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export function createPost(renderer: THREE.WebGLRenderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;

  const blur = pass(BLUR, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const down = pass(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
  const up = pass(UP, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
  const final = pass(FINAL, { tScene: { value: null }, tBloom: { value: black }, tLut: { value: null }, uBloom: { value: 1 }, uGrade: { value: 1 }, uTime: { value: 0 } });

  const draw = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  };

  return {
    black,
    final,
    draw,
    blur(from: THREE.Texture, to: THREE.WebGLRenderTarget, x: number, y: number) {
      blur.uniforms.tMap.value = from;
      blur.uniforms.uStep.value.set(x, y);
      draw(blur, to);
    },
    /** Bright pass into the first level, down the chain and back up, adding. */
    bloom(source: THREE.WebGLRenderTarget, levels: THREE.WebGLRenderTarget[]) {
      let from = source;
      levels.forEach((level, i) => {
        down.uniforms.tMap.value = from.texture;
        down.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
        down.uniforms.uThreshold.value = i ? 0 : 0.85;
        draw(down, level);
        from = level;
      });
      renderer.autoClear = false;
      for (let i = levels.length - 1; i > 0; i--) {
        up.uniforms.tMap.value = levels[i].texture;
        up.uniforms.uTexel.value.set(1 / levels[i].width, 1 / levels[i].height);
        draw(up, levels[i - 1]);
      }
      renderer.autoClear = true;
    },
  };
}
