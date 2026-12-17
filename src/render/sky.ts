// Urbsetrus — sky, sun, and the environment map.
//
// Preetham-style atmosphere from the three.js Sky (atmospheric gradient + sun
// disc), one slow broken cloud layer on a dome, and a PMREM environment rebuilt
// when the sun has moved enough to matter. The dim hemisphere is only a filler
// for the first frames before the IBL exists — the sun and sky do the lighting.

import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";

export type SunState = {
  /** Radians above the horizon. */
  elevationDeg: number;
  /** Compass-ish radians; 0 = +X (east from the map's frame). */
  azimuthDeg: number;
  /** 0..1 across the authored day, drives warm colour and mist thinning. */
  day: number;
};

/** Authored light: years 0-8 morning, drift to late day, golden hour at the end. */
export function sunForYear(year: number, complete: boolean): SunState {
  if (complete) return { elevationDeg: 26, azimuthDeg: 238, day: 0.92 };
  if (year <= 8) return { elevationDeg: 13, azimuthDeg: 130, day: 0.06 };
  const t = Math.min(1, (year - 8) / 92);
  return {
    // endpoints are continuous with the completion hour (26°/238°): the drift
    // hands over to golden hour without a jump. Southeast morning sun so the
    // south faces — which the launch and harbor cameras watch — are lit.
    elevationDeg: 13 + Math.sin(t * Math.PI * 0.9) * 44,
    azimuthDeg: 130 + t * 108,
    day: 0.06 + t * 0.86,
  };
}

export function sunDirection(s: SunState): THREE.Vector3 {
  // compass convention: azimuth 0 = north (+Z), clockwise, so 90 = east
  const el = (s.elevationDeg * Math.PI) / 180;
  const az = (s.azimuthDeg * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}

const CLOUD_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const CLOUD_FS = /* glsl */ `
varying vec3 vDir;
uniform float uTime;
uniform vec3 uCloudColor;
uniform float uBreak;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int k = 0; k < 5; k++) {
    v += a * vnoise(p);
    p *= 2.03;
    a *= 0.52;
  }
  return v;
}

void main() {
  float y = vDir.y;
  if (y < 0.015) discard;
  // project the dome onto a slow-scrolling plane
  vec2 q = vDir.xz / max(y, 0.06);
  q *= 0.55;
  q += vec2(uTime * 0.0035, uTime * 0.0012);
  float n = fbm(q * 0.6);
  float n2 = fbm(q * 1.7 + 11.3);
  float cloud = smoothstep(uBreak, uBreak + 0.3, n * 0.72 + n2 * 0.38);
  // thin near the horizon so the spine stays readable
  cloud *= smoothstep(0.015, 0.14, y) * (1.0 - smoothstep(0.55, 0.95, y) * 0.55);
  vec3 col = uCloudColor;
  gl_FragColor = vec4(col, cloud * 0.55);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export type SkyRig = {
  sky: Sky;
  clouds: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** Set uniforms + rebuild IBL when the sun moved enough. Cheap if it did not. */
  setSun: (s: SunState) => void;
  dir: THREE.Vector3;
  dispose: () => void;
};

export function createSkyRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  initial: SunState,
): SkyRig {
  const sky = new Sky();
  sky.scale.setScalar(30000);
  const u = sky.material.uniforms as Record<string, { value: number | THREE.Vector3 }>;
  u["turbidity"].value = 2.6;
  u["rayleigh"].value = 3.0;
  u["mieCoefficient"].value = 0.005;
  u["mieDirectionalG"].value = 0.84;
  // Preetham is unphysical below the horizon and washed pale — where no sea
  // reaches (beyond the plane edge) it must read as deep water shadow, not sky
  const skyMat = sky.material as THREE.ShaderMaterial;
  skyMat.fragmentShader = skyMat.fragmentShader.replace(
    "gl_FragColor = vec4( texColor, 1.0 );",
    "vec3 underSea = vec3(0.030, 0.062, 0.086);\n\t\tfloat sub = smoothstep(0.0, -160.0, vWorldPosition.y);\n\t\tgl_FragColor = vec4( mix(texColor, underSea, sub), 1.0 );",
  );
  scene.add(sky);

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(28000, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: CLOUD_VS,
      fragmentShader: CLOUD_FS,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCloudColor: { value: new THREE.Color(0.9, 0.92, 0.95) },
        uBreak: { value: 0.46 },
      },
    }),
  );
  clouds.renderOrder = -5;
  scene.add(clouds);

  const sun = new THREE.DirectionalLight(0xffdcb8, 2.4);
  sun.castShadow = false; // enabled with buildings in phase 5
  scene.add(sun);
  // dim filler only — the environment map carries the real sky light
  const hemi = new THREE.HemisphereLight(0x9db9c9, 0x27301f, 0.35);
  scene.add(hemi);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  envScene.add(envSky);
  let envTexture: THREE.Texture | null = null;
  let lastEl = -999;
  let lastAz = -999;

  const rig: SkyRig = {
    sky,
    clouds,
    sun,
    hemi,
    dir: sunDirection(initial),
    setSun: (s: SunState) => {
      rig.dir = sunDirection(s);
      u["sunPosition"].value = rig.dir.clone();
      (envSky.material.uniforms as Record<string, { value: THREE.Vector3 }>)["sunPosition"].value.copy(rig.dir);
      // copy the atmospheric params to the env copy
      const eu = envSky.material.uniforms as Record<string, { value: number }>;
      for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG"]) eu[k].value = u[k].value as number;
      sun.position.copy(rig.dir).multiplyScalar(6000);
      const warm = 1 - s.day * 0.28;
      sun.color.setRGB(1.0, 0.85 * warm + 0.1 * s.day, 0.7 * warm + 0.05 * s.day);
      // low sun = warmer, dimmer
      sun.intensity = 2.1 + 0.6 * Math.min(1, s.elevationDeg / 35);
      clouds.material.uniforms["uCloudColor"].value.setRGB(0.92, 0.9, 0.86);
      if (Math.abs(s.elevationDeg - lastEl) > 3 || Math.abs(s.azimuthDeg - lastAz) > 3) {
        lastEl = s.elevationDeg;
        lastAz = s.azimuthDeg;
        const next = pmrem.fromScene(envScene, 0, 1, 2000);
        if (envTexture) envTexture.dispose();
        envTexture = next.texture;
        scene.environment = envTexture;
      }
    },
    dispose: () => {
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      clouds.geometry.dispose();
      (clouds.material as THREE.Material).dispose();
      envSky.geometry.dispose();
      (envSky.material as THREE.Material).dispose();
      if (envTexture) envTexture.dispose();
      pmrem.dispose();
    },
  };
  rig.setSun(initial);
  return rig;
}

/** Shared aerial-perspective tint: distant land goes blue-green, not gray. */
export const HAZE_COLOR = new THREE.Color(0.3, 0.4, 0.47);
