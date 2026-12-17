// Urbsetrus — buildings as InstancedMesh buckets by archetype.
//
// One draw call per archetype. Geometries are generated: a tower with
// setbacks, a slab, a row with a pitched roof, a long warehouse, a house, and
// the civic silhouettes. The facade shader grids windows in world metres so
// instance scaling cannot stretch them, lights a per-window hash of the
// instance seed (more lights as the authored day moves to evening), and eases
// this year's arrivals from height 0 to full, staggered by a hash of the id.
// Older years always render complete.

import * as THREE from "three";
import { CELL_M, GRID, Archetype } from "../sim/types";
import type { CityState } from "../sim/model";
import type { Terrain } from "../sim/terrain";

const FLOOR_M = 3.4;

const BUILD_VS = /* glsl */ `
attribute vec3 aTint;
attribute vec3 aMat;      // glass, metal, rough
attribute float aSeed;    // occupancy/window phase hash
attribute float aYear;
uniform float uRevealYear;
varying vec3 vW;
varying vec3 vN;
varying vec3 vTint;
varying vec3 vMat;
varying float vSeed;
varying float vShown;
varying vec4 vShadow;
uniform mat4 uShadowMat;
uniform vec3 uSunDir;
#include <common>
#include <logdepthbuf_pars_vertex>
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
void main() {
  float t = 1.0;
  float y0 = floor(uRevealYear);
  vShown = 1.0;
  if (aYear > y0 + 0.0001) {
    vShown = 0.0;
    t = 0.0;
  } else if (y0 < 1.0e8 && abs(aYear - y0) < 0.0001) {
    float delay = hash11(aSeed * 71.31) * 0.35;
    t = clamp((uRevealYear - y0 - delay) / 0.65, 0.0, 1.0);
    t = 1.0 - (1.0 - t) * (1.0 - t); // ease out
  }
  vec3 p = position;
  p.y *= t;
  vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vW = world.xyz;
  vN = normalize(mat3(instanceMatrix) * normal);
  vTint = aTint;
  vMat = aMat;
  vSeed = aSeed;
  vShadow = uShadowMat * vec4(world.xyz + vN * 0.3 + normalize(uSunDir) * 1.4, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`;

const BUILD_FS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uSkyCol;
uniform vec3 uGndCol;
uniform float uLit;      // 0 noon .. 1 evening: window light share
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogCol;
uniform float uMist;
uniform mat4 uShadowMat;
uniform sampler2D uShadowMap;
uniform float uShadowOn;
varying vec3 vW;
varying vec3 vN;
varying vec3 vTint;
varying vec3 vMat;
varying float vSeed;
varying float vShown;
varying vec4 vShadow;
#include <common>
#include <logdepthbuf_pars_fragment>

float hash21(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

float shadowAt() {
  if (uShadowOn < 0.5) return 1.0;
  if (vShadow.w <= 0.0) return 1.0; // behind the light: cannot be in the map
  vec3 p = vShadow.xyz / vShadow.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z < 0.0 || p.z > 1.0) return 1.0;
  float s = 0.0;
  for (int oy = 0; oy < 2; oy++)
    for (int ox = 0; ox < 2; ox++) {
      vec2 off = (vec2(float(ox), float(oy)) - 0.5) / 2048.0;
      float d = texture2D(uShadowMap, p.xy + off).r;
      s += step(p.z - 0.0012, d);
    }
  return 0.45 + 0.55 * (s / 4.0);
}

void main() {
  if (vShown < 0.5) discard;
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  bool roof = N.y > 0.55;
  vec3 col;
  float rough;
  float metal;
  if (roof) {
    col = vTint * 0.32 + vec3(0.02);
    col *= 0.88 + 0.24 * hash21(floor(vW.xz * 1.7));
    rough = 0.95;
    metal = 0.0;
  } else {
    // world-metre window grid on the dominant horizontal axis
    float u = abs(N.x) > abs(N.z) ? vW.z : vW.x;
    float gu = fract(u / 3.2 + vSeed * 13.7);
    float gv = fract(vW.y / 3.6);
    float win = step(0.16, gu) * step(gu, 0.84) * step(0.22, gv) * step(gv, 0.8);
    float floorNo = floor(vW.y / 3.6);
    float cellNo = floor(u / 3.2 + vSeed * 13.7);
    float litHash = hash21(vec2(cellNo, floorNo) + vSeed * 91.0);
    float occ = clamp(vMat.x * 0.5 + 0.35, 0.0, 0.9);
    float lit = win * step(1.0 - uLit * occ, litHash);
    col = vTint;
    // a curtain-wall building hangs glass: the skin itself goes to a cool
    // sky tone so a glass city does not read as a brick city at range
    col = mix(col, vec3(0.26, 0.33, 0.41), vMat.x * 0.7);
    col = mix(col, vec3(0.06, 0.08, 0.1), win * 0.55);           // glass panes
    col = mix(col, vec3(1.0, 0.78, 0.45) * 1.6, lit);            // lit windows
    rough = mix(0.75, vMat.z, vMat.x);
    metal = vMat.y * 0.7;
  }
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 sunL = uSunColor * uSunI * ndl * mix(1.0, 0.35, metal) * shadowAt();
  vec3 amb = mix(uGndCol, uSkyCol, 0.5 + 0.5 * N.y) * (0.4 + 0.14 * ndl);
  vec3 litCol = col * (sunL + amb);
  // glass sheen
  if (!roof && vMat.x > 0.4) {
    vec3 V = normalize(cameraPosition - vW);
    vec3 R = reflect(-uSunDir, N);
    litCol += uSunColor * uSunI * pow(max(dot(R, V), 0.0), 40.0) * 0.35 * vMat.x;
  }
  // aerial perspective to the blue distance, same family as the terrain
  float dist = length(vW - cameraPosition);
  float haze = smoothstep(uFogNear, uFogFar, dist);
  float valley = smoothstep(600.0, 0.0, dist) * uMist;
  litCol = mix(litCol, uFogCol, clamp(haze * 0.6 + valley * 0.5, 0.0, 0.6));
  gl_FragColor = vec4(litCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function box(w: number, h: number, d: number, y: number, zc = 0, xc = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(xc, y + h / 2, zc);
  return g;
}

function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // minimal merge: positions + normals + no uv needed (shader is procedural)
  let vc = 0;
  for (const g of geos) vc += g.getAttribute("position").count;
  const pos = new Float32Array(vc * 3);
  const nor = new Float32Array(vc * 3);
  let idx: Uint32Array | null = null;
  let ic = 0;
  for (const g of geos) if (g.index) ic += g.index.count;
  if (ic) idx = new Uint32Array(ic);
  let vo = 0,
    io = 0;
  for (const g of geos) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    pos.set(p.array as Float32Array, vo * 3);
    nor.set(n.array as Float32Array, vo * 3);
    if (idx && g.index) {
      for (let k = 0; k < g.index.count; k++) idx[io + k] = g.index.getX(k) + vo;
      io += g.index.count;
    }
    vo += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  if (idx) out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function prism(w: number, h: number, d: number, y: number): THREE.BufferGeometry {
  // ridge roof along z
  const pos = new Float32Array([
    -w / 2, y, -d / 2, w / 2, y, -d / 2, w / 2, y + h, 0, // front slope
    -w / 2, y, d / 2, -w / 2, y + h, 0, w / 2, y, d / 2, // back slope
    -w / 2, y, -d / 2, 0, y + h, 0, -w / 2, y, d / 2, // left gable
    w / 2, y, -d / 2, w / 2, y, d / 2, 0, y + h, 0, // right gable
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Footprint-normalised geometries: x/z span 1 (scaled by instance), y in metres. */
function archetypeGeo(a: number): THREE.BufferGeometry {
  switch (a) {
    case Archetype.Tower:
      return merge([box(1, 42, 1, 0), box(0.78, 26, 0.78, 42), box(0.52, 14, 0.52, 68), box(0.14, 7, 0.14, 82)]);
    case Archetype.Slab:
      return merge([box(1, 26, 0.72, 0), box(0.9, 4, 0.6, 26)]);
    case Archetype.Row:
      return merge([box(1, 11, 0.8, 0), prism(1, 3.2, 0.8, 11)]);
    case Archetype.Warehouse:
      return merge([box(1, 7, 0.85, 0), box(0.35, 1.6, 0.5, 7, 0, -0.2)]);
    case Archetype.House:
      return merge([box(0.8, 6, 0.7, 0), prism(0.8, 2.6, 0.7, 6)]);
    case Archetype.CivicSchool:
      return merge([box(1, 8, 0.55, 0), box(0.26, 13, 0.3, 8, 0, -0.1), box(0.3, 0.8, 0.34, 21, 0, -0.1)]);
    case Archetype.CivicClinic:
      return merge([box(0.85, 10, 0.7, 0), box(1.0, 0.5, 0.3, 3.4, 0, 0.45)]);
    case Archetype.CivicFire:
      return merge([box(0.9, 8, 0.7, 0), box(0.22, 12, 0.22, 8, 0.3, 0.1)]);
    case Archetype.CivicPolice:
      return merge([box(0.9, 11, 0.65, 0), box(0.9, 3, 0.9, 11)]);
    case Archetype.CivicHospital:
      return merge([box(0.55, 30, 0.6, 0, 0, -0.2), box(0.95, 12, 0.5, 0, 0, 0.25)]);
    case Archetype.Pier:
      return merge([box(0.9, 0.5, 0.14, 0)]);
    case Archetype.Shed:
      return merge([box(0.8, 3.4, 0.6, 0)]);
    case Archetype.Store:
      return merge([box(0.95, 5.5, 0.6, 0), box(1.0, 0.35, 0.2, 3.2, 0, 0.42)]);
    default:
      return box(0.8, 8, 0.8, 0);
  }
}

const ARCH_COUNT = 13;

/** Albedo families by land use, keyed by the style's architecture index:
 *  0 curtain_wall, 1 masonry, 2 brutalist, 3 timber, 4 monumental. */
function tint(use: number, style: number, seed: number): [number, number, number] {
  let r: number, g: number, b: number;
  switch (use) {
    case 8: // Residential
      if (style === 0) [r, g, b] = [0.36, 0.42, 0.48]; // glass-and-metal slab
      else if (style === 1) [r, g, b] = [0.4, 0.24, 0.17]; // brick
      else if (style === 2) [r, g, b] = [0.45, 0.44, 0.42]; // concrete
      else if (style === 3) [r, g, b] = [0.5, 0.4, 0.28]; // timber
      else [r, g, b] = [0.55, 0.52, 0.46]; // monumental stone
      break;
    case 10: // Office
      [r, g, b] = style === 0 ? [0.28, 0.34, 0.42] : style === 2 ? [0.4, 0.4, 0.4] : [0.42, 0.4, 0.35];
      break;
    case 9: // Industrial
      [r, g, b] = [0.4, 0.38, 0.35];
      break;
    case 11: // Retail
      [r, g, b] = [0.5, 0.44, 0.36];
      break;
    case 12: // Civic
      [r, g, b] = style === 4 ? [0.62, 0.6, 0.55] : [0.6, 0.58, 0.53];
      break;
    case 6: // Yard
      [r, g, b] = [0.45, 0.42, 0.36];
      break;
    default:
      [r, g, b] = [0.5, 0.48, 0.44];
  }
  const j = 0.9 + 0.2 * seed;
  return [r * j, g * j, b * j];
}

function hashF(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export type CityBuildings = {
  mesh: THREE.Group;
  setReveal: (yearFrac: number) => void;
  setDay: (lit: number) => void;
  setSun: (dir: THREE.Vector3, color: THREE.Color, intensity: number) => void;
  setFog: (near: number, far: number, col: THREE.Color, mist: number) => void;
  setShadow: (map: THREE.Texture | null, m: THREE.Matrix4) => void;
  rebuild: (s: CityState) => void;
  dispose: () => void;
};

export function createBuildings(terrain: Terrain): CityBuildings {
  const group = new THREE.Group();
  group.name = "urb-buildings";
  const cellHeight = terrain.cellHeight;

  const mat = new THREE.ShaderMaterial({
    vertexShader: BUILD_VS,
    fragmentShader: BUILD_FS,
    uniforms: {
      uRevealYear: { value: 1e9 },
      uSunDir: { value: new THREE.Vector3(0.7, 0.4, 0.3).normalize() },
      uSunColor: { value: new THREE.Color(1, 0.85, 0.7) },
      uSunI: { value: 2.2 },
      uSkyCol: { value: new THREE.Color(0.36, 0.48, 0.56) },
      uGndCol: { value: new THREE.Color(0.14, 0.15, 0.13) },
      uLit: { value: 0.0 },
      uFogNear: { value: 2600 },
      uFogFar: { value: 16000 },
      uFogCol: { value: new THREE.Color(0.3, 0.4, 0.47) },
      uMist: { value: 0.03 },
      uShadowMat: { value: new THREE.Matrix4() },
      uShadowMap: { value: null as THREE.Texture | null },
      uShadowOn: { value: 0 },
    },
  });

  const geos = new Map<number, THREE.BufferGeometry>();
  const meshes: THREE.InstancedMesh[] = [];

  function rebuild(s: CityState): void {
    for (const m of meshes) {
      m.geometry.dispose();
      group.remove(m);
    }
    meshes.length = 0;
    const b = s.buildings;
    const counts = new Uint16Array(ARCH_COUNT);
    for (let i = 0; i < s.buildingCount; i++) counts[b.archetype[i]]++;
    const m4 = new THREE.Matrix4();
    const offs = new Uint16Array(ARCH_COUNT);
    for (const a of Object.keys(counts).map(Number)) {
      if (!counts[a]) continue;
      let geo = geos.get(a);
      if (!geo) {
        geo = archetypeGeo(a);
        geos.set(a, geo);
      }
      const inst = new THREE.InstancedMesh(geo, mat, counts[a]);
      const tints = new Float32Array(counts[a] * 3);
      const mats = new Float32Array(counts[a] * 3);
      const seeds = new Float32Array(counts[a]);
      const years = new Float32Array(counts[a]);
      let n = 0;
      for (let i = 0; i < s.buildingCount; i++) {
        if (b.archetype[i] !== a) continue;
        const cell = b.cell[i];
        const ci = cell % GRID,
          cj = (cell / GRID) | 0;
        const seed = hashF(i * 3.1 + 17);
        const fp = Math.max(1, b.footprint[i]);
        // footprint factor plausible for the use, deterministic
        let w = fp,
          h = 1;
        for (let cand = Math.min(4, fp); cand >= 1; cand--) {
          if (fp % cand === 0 && fp / cand <= 4) {
            w = cand;
            h = fp / cand;
            break;
          }
        }
        if (w > h) {
          const t = w;
          w = h;
          h = t;
        } // longer in z, streets read as rows
        const px = (ci + w / 2 - 0.5) * CELL_M;
        const pz = (cj + h / 2 - 0.5) * CELL_M;
        const y = Math.max(cellHeight[cell], a === Archetype.Pier ? 0.35 : -0.2);
        const sx = w * CELL_M * (a === Archetype.Pier ? 1.1 : 0.88);
        const sz = h * CELL_M * (a === Archetype.Pier ? 1.1 : 0.88);
        const floors = Math.max(1, b.floors[i]);
        // total model height of each archetype geometry, so floors map to metres
        const GEO_H = [89, 30, 14.2, 8.6, 8.6, 21.8, 10.5, 20, 14, 30, 0.5, 3.4, 5.5][a] || 15;
        const sy = a === Archetype.Pier ? 1 : (floors * FLOOR_M) / GEO_H;
        m4.makeScale(sx, sy, sz);
        m4.setPosition(px, y, pz);
        inst.setMatrixAt(n, m4);
        const [r, g, bb] = tint(b.use[i], b.style[i], hashF(i * 7.7));
        tints[n * 3] = r;
        tints[n * 3 + 1] = g;
        tints[n * 3 + 2] = bb;
        mats[n * 3] = b.glass[i];
        mats[n * 3 + 1] = b.metal[i];
        mats[n * 3 + 2] = b.rough[i];
        seeds[n] = seed;
        years[n] = b.year[i];
        n++;
      }
      inst.count = n;
      inst.name = "urb-build-" + a;
      inst.frustumCulled = false;
      inst.castShadow = true;
      inst.receiveShadow = true;
      geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tints, 3));
      geo.setAttribute("aMat", new THREE.InstancedBufferAttribute(mats, 3));
      geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
      geo.setAttribute("aYear", new THREE.InstancedBufferAttribute(years, 1));
      group.add(inst);
      meshes.push(inst);
      void offs;
    }
  }

  return {
    mesh: group,
    setReveal: (y: number) => {
      mat.uniforms.uRevealYear.value = y;
    },
    setDay: (lit: number) => {
      mat.uniforms.uLit.value = lit;
    },
    setSun: (dir, color, intensity) => {
      (mat.uniforms.uSunDir.value as THREE.Vector3).copy(dir).normalize();
      (mat.uniforms.uSunColor.value as THREE.Color).copy(color);
      mat.uniforms.uSunI.value = intensity;
    },
    setFog: (near, far, col, mist) => {
      mat.uniforms.uFogNear.value = near;
      mat.uniforms.uFogFar.value = far;
      (mat.uniforms.uFogCol.value as THREE.Color).copy(col);
      mat.uniforms.uMist.value = mist;
    },
    setShadow: (map, m) => {
      mat.uniforms.uShadowMap.value = map;
      (mat.uniforms.uShadowMat.value as THREE.Matrix4).copy(m);
      mat.uniforms.uShadowOn.value = map ? 1 : 0;
    },
    rebuild,
    dispose: () => {
      for (const m of meshes) m.geometry.dispose();
      for (const g of geos.values()) g.dispose();
      mat.dispose();
    },
  };
}
