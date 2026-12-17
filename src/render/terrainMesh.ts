// Urbsetrus — the terrain mesh.
//
// One indexed mesh from the 1025x1025 heightmap. The albedo is a shader blend
// of sand, wet meadow, lowland grass, forest, rock, and snow driven by the
// simulation's derived cell fields (slope, moisture, snow, forest), with
// triplanar procedural detail so slopes are not stretched, aerial perspective
// so distant mountains go blue, and a valley mist that thins through the day.

import * as THREE from "three";
import { HEIGHTMAP, MAP_METERS } from "../sim/types";
import type { Terrain } from "../sim/terrain";
import { HAZE_COLOR } from "./sky";

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int k = 0; k < 4; k++) {
    v += a * vnoise(p);
    p *= 2.07;
    a *= 0.5;
  }
  return v;
}`;

const TERRAIN_VS = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec2 vGrid;
varying vec4 vShadow;
uniform mat4 uShadowMat;
uniform vec3 uSunDir;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vW = world.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vGrid = uv;
  vShadow = uShadowMat * vec4(world.xyz + vN * 0.35 + normalize(uSunDir) * 1.6, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`;

const TERRAIN_FS = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec2 vGrid;
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uFields; // r slope/90, g moisture, b snow, a forest
uniform sampler2D uMask;   // r submerged, g channel, h onPlain, a waterDist/16
uniform sampler2D uWash;   // r protected (launch-panel wash)
uniform float uWashOn;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uSkyCol;
uniform vec3 uGndCol;
uniform vec3 uHaze;
uniform float uMist;
uniform float uCamAlt;
uniform vec3 uCamPos;
uniform mat4 uShadowMat;
uniform sampler2D uShadowMap;
uniform float uShadowOn;
varying vec4 vShadow;

${NOISE_GLSL}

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
      s += step(p.z - 0.0011, d);
    }
  return 0.5 + 0.5 * (s / 4.0);
}

void main() {
  vec3 N = normalize(vN);
  vec4 f = texture2D(uFields, vGrid);
  vec4 m = texture2D(uMask, vGrid);
  float h = vW.y;
  float slope = f.r * 90.0;
  float moist = f.g;
  float snow = f.b;
  float forest = f.a;
  float wdist = m.a * 16.0; // cells to open water

  vec3 sand = vec3(0.62, 0.55, 0.40);
  vec3 grass = vec3(0.18, 0.24, 0.10);
  vec3 meadow = vec3(0.14, 0.22, 0.11);
  vec3 forestC = vec3(0.05, 0.10, 0.05);
  vec3 rock = vec3(0.21, 0.2, 0.19);
  vec3 snowC = vec3(0.82, 0.84, 0.86);

  vec3 col = grass;
  // wetter meadow near water and on moist low ground
  float wet = moist * (1.0 - smoothstep(1.0, 9.0, wdist)) * (1.0 - smoothstep(30.0, 90.0, h));
  col = mix(col, meadow, clamp(wet * 1.25, 0.0, 1.0));
  // forest on moist slopes, not on beach, not under snow
  float forestW = forest * (1.0 - smoothstep(34.0, 52.0, slope)) * (1.0 - smoothstep(4.0, 9.0, h)) * (1.0 - smoothstep(950.0, 1250.0, h));
  // forest reads as canopy: clumpy, not a paint can
  forestW *= 0.55 + 0.75 * fbm2(vW.xz * 0.05);
  col = mix(col, forestC, clamp(forestW, 0.0, 0.92));
  // rock on steep ground and high up
  float rockW = smoothstep(30.0, 46.0, slope) + smoothstep(760.0, 1080.0, h) * (0.35 + 0.65 * smoothstep(14.0, 30.0, slope));
  col = mix(col, rock, clamp(rockW, 0.0, 0.95));
  // thin beach at the waterline
  float beach = (1.0 - smoothstep(1.2, 4.6, h)) * (1.0 - smoothstep(0.5, 2.2, slope)) * (1.0 - smoothstep(1.5, 5.0, wdist));
  col = mix(col, sand, clamp(beach, 0.0, 1.0));
  // terrain under water darkens; shallows stay visible
  col *= mix(0.5, 1.0, smoothstep(-2.0, 2.4, h));
  // snow with shape: albedo near 0.85, north slopes a little lower
  float snowW = smoothstep(0.25, 0.55, snow) * (1.0 - smoothstep(26.0, 50.0, slope) * 0.4);
  col = mix(col, snowC, clamp(snowW, 0.0, 1.0));
  // rock shows through the snow on ridges — softened and faded: a hard step
  // on a distant cliff aliases into vertical comb stripes
  float vdist = length(vW - uCamPos);
  float ridge = smoothstep(0.53, 0.63, fbm2(vW.xz * 0.035 + vW.y * 0.01)) * smoothstep(26.0, 44.0, slope) *
    (1.0 - smoothstep(1400.0, 3800.0, vdist));
  col = mix(col, rock * 1.05, snowW * ridge);

  // triplanar detail so slopes are not stretched — on steep faces fall back
  // to the planar pattern so vertical sampling cannot stripe the coastal skirt;
  // the whole term fades out with distance so far ranges cannot alias
  vec3 an = abs(N);
  float dplanar = fbm2(vW.xz * 0.09);
  float d = (fbm2(vW.xz * 0.09) * an.y + fbm2(vW.xy * 0.09 + 31.0) * an.x + fbm2(vW.zy * 0.09 + 71.0) * an.z) / (an.x + an.y + an.z + 1e-4);
  d = mix(d, dplanar, smoothstep(0.55, 0.8, 1.0 - abs(N.y)));
  d = mix(d, 0.5, smoothstep(1800.0, 4500.0, vdist));
  col *= 0.9 + 0.2 * d;
  // fine speckle, quiet — only near horizontal, only nearby: at range it
  // would alias into stripes on the seabed and plains
  col *= 0.97 + 0.06 * hash21(floor(vW.xz * 0.5)) * smoothstep(0.85, 0.97, abs(N.y)) *
    (1.0 - smoothstep(1200.0, 2600.0, length(vW - uCamPos)));

  // the launch panel's quiet wash: land that will be kept wild reads as
  // deeper, clumpier green while the genesis is being chosen
  if (uWashOn > 0.5) {
    float prot = texture2D(uWash, vGrid).r;
    vec3 washCol = vec3(0.075, 0.145, 0.08) + 0.05 * fbm2(vW.xz * 0.045);
    float washW = prot * (1.0 - smoothstep(0.42, 0.72, slope)) * (1.0 - smoothstep(70.0, 220.0, h));
    col = mix(col, washCol, clamp(washW, 0.0, 1.0));
  }

  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 sunL = uSunColor * uSunI * ndl * shadowAt();
  // gentle wrap so shadowed valleys stay readable
  vec3 amb = mix(uGndCol, uSkyCol, 0.5 + 0.5 * N.y) * (0.42 + 0.16 * ndl);
  vec3 lit = col * (sunL + amb);
  // a touch of sun sheen on snow
  lit += snowC * pow(ndl, 3.0) * snow * 0.04;

  // aerial perspective + valley mist in the morning
  float dist = length(vW - uCamPos);
  float haze = 1.0 - exp(-dist * 0.000085);
  float valley = 1.0 - smoothstep(0.0, 170.0, vW.y);
  float mist = uMist * valley * (1.0 - exp(-dist * 0.00028)) * (0.3 + 0.7 * (1.0 - smoothstep(400.0, 3500.0, uCamAlt)));
  float mixAmt = clamp(haze * (0.2 + 0.2 * valley) + mist, 0.0, 0.55);
  lit = mix(lit, uHaze, mixAmt);

  gl_FragColor = vec4(lit, 1.0);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export type TerrainMesh = {
  mesh: THREE.Mesh;
  heightTexture: THREE.DataTexture;
  maskTexture: THREE.DataTexture;
  setSun: (dir: THREE.Vector3, color: THREE.Color, intensity: number) => void;
  setMist: (v: number) => void;
  setCamera: (p: THREE.Vector3) => void;
  setShadow: (map: THREE.Texture | null, m: THREE.Matrix4) => void;
  /** Launch-panel wash: paint kept-wild land; null hides the wash. */
  setProtected: (prot: Uint8Array | null) => void;
  dispose: () => void;
};

export function createTerrainMesh(t: Terrain): TerrainMesh {
  // --- geometry -------------------------------------------------------------
  // A short skirt beyond each map edge drops the coast into the sea so the
  // world never reads as a floating slab from the air. Kept short: a long
  // high skirt just becomes a terraced cliff at the resolution limit.
  const SK = 260;
  const seg = HEIGHTMAP - 1;
  const E = HEIGHTMAP + SK * 2; // vertices per side
  const n = E * E;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const step = MAP_METERS / seg;
  const h = new Float32Array(n);
  const hmAt = (ia: number, ib: number) => t.height[ib * HEIGHTMAP + ia];
  // tangential blur of the boundary ring: where a mountain is cut off by the
  // map edge, its jagged end-on columns would read as an organ-pipe wall of
  // fluted panels above the sea; interior terrain keeps its true heights
  const blurAlong = (ia: number, ib: number, di: number, dj: number) =>
    hmAt(ia, ib) * 0.4 +
    (hmAt(Math.max(ia - di, 0), Math.max(ib - dj, 0)) +
      hmAt(Math.min(ia + di, seg), Math.min(ib + dj, seg))) *
      0.2 +
    (hmAt(Math.max(ia - 2 * di, 0), Math.max(ib - 2 * dj, 0)) +
      hmAt(Math.min(ia + 2 * di, seg), Math.min(ib + 2 * dj, seg))) *
      0.1;
  for (let b = 0; b < E; b++) {
    for (let a = 0; a < E; a++) {
      const k = b * E + a;
      const ia = Math.min(Math.max(a - SK, 0), seg);
      const ib = Math.min(Math.max(b - SK, 0), seg);
      const edgeH = t.height[ib * HEIGHTMAP + ia];
      const rx = a < SK ? SK - a : a > seg + SK ? a - (seg + SK) : 0;
      const rz = b < SK ? SK - b : b > seg + SK ? b - (seg + SK) : 0;
      const r = Math.hypot(rx, rz);
      const tt = Math.min(1, r / SK);
      if (r === 0) {
        const ringI = (a === SK || a === seg + SK) && b >= SK && b <= seg + SK;
        const ringJ = (b === SK || b === seg + SK) && a >= SK && a <= seg + SK;
        if (ringI && ringJ) h[k] = (blurAlong(ia, ib, 0, 1) + blurAlong(ia, ib, 1, 0)) * 0.5;
        else if (ringI) h[k] = blurAlong(ia, ib, 0, 1);
        else if (ringJ) h[k] = blurAlong(ia, ib, 1, 0);
        else h[k] = edgeH;
      } else {
        // monotone taper from the true edge height down under the sea: no
        // vertical cliff at the map boundary, and no per-vertex noise while
        // the face is steep (that noise is what stripe-carved the old wall)
        // The boundary height is blurred along the edge: each skirt column
        // otherwise extrudes one jagged heightmap column as a flat panel and
        // a mountain cut off at the map edge reads as an organ-pipe wall
        let eh = edgeH;
        if (a < SK || a > seg + SK) {
          eh = blurAlong(ia, ib, 0, 1);
        } else if (b < SK || b > seg + SK) {
          eh = blurAlong(ia, ib, 1, 0);
        }
        const noise = Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453 % 1);
        // the sea floor claims the skirt within its first third even when the
        // map edge is cut through a mountain: stretching the wall outward made
        // a fluted cliff face along the whole coast
        const drop = Math.min(1, tt * 3.2);
        const floorH = Math.min(eh, -1) - 52; // the sea floor below the edge
        const slopeH = eh * (1 - drop) + floorH * drop;
        const steep = 1 - Math.min(1, Math.abs(slopeH - eh) / 40);
        h[k] = slopeH + (noise - 0.5) * 2 * steep;
      }
    }
  }
  // normals come from a wide-separable-boxed height: a true 800 m cliff in
  // one vertex step otherwise swings per-column normals over a ~100 m
  // wavelength and shades as a fluted curtain at the waterline
  const hs = new Float32Array(n);
  {
    const tmp = new Float32Array(n);
    const R = 7;
    for (let bb = 0; bb < E; bb++) {
      for (let aa = 0; aa < E; aa++) {
        let s = 0;
        for (let o = -R; o <= R; o++) s += h[bb * E + Math.min(Math.max(aa + o, 0), E - 1)];
        tmp[bb * E + aa] = s / (2 * R + 1);
      }
    }
    for (let bb = 0; bb < E; bb++) {
      for (let aa = 0; aa < E; aa++) {
        let s = 0;
        for (let o = -R; o <= R; o++) s += tmp[Math.min(Math.max(bb + o, 0), E - 1) * E + aa];
        hs[bb * E + aa] = s / (2 * R + 1);
      }
    }
  }
  for (let b = 0; b < E; b++) {
    for (let a = 0; a < E; a++) {
      const k = b * E + a;
      pos[k * 3] = (a - SK) * step;
      pos[k * 3 + 1] = h[k];
      pos[k * 3 + 2] = (b - SK) * step;
      uvs[k * 2] = Math.min(Math.max((a - SK) / seg, 0), 1);
      uvs[k * 2 + 1] = Math.min(Math.max((b - SK) / seg, 0), 1);
      // central-difference normal from the smoothed extended height
      const al = Math.max(a - 4, 0);
      const ar = Math.min(a + 4, E - 1);
      const bl = Math.max(b - 4, 0);
      const br = Math.min(b + 4, E - 1);
      const dhdx = (hs[b * E + ar] - hs[b * E + al]) / ((ar - al) * step);
      const dhdz = (hs[br * E + a] - hs[bl * E + a]) / ((br - bl) * step);
      let nx = -dhdx;
      let ny = 1;
      let nz = -dhdz;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nor[k * 3] = nx * inv;
      nor[k * 3 + 1] = ny * inv;
      nor[k * 3 + 2] = nz * inv;
    }
  }
  const index = new Uint32Array((E - 1) * (E - 1) * 6);
  let p = 0;
  for (let b = 0; b < E - 1; b++) {
    for (let a = 0; a < E - 1; a++) {
      const q = b * E + a;
      // winding chosen so faces point +Y (viewed from above, counter-clockwise)
      index[p++] = q;
      index[p++] = q + E;
      index[p++] = q + 1;
      index[p++] = q + 1;
      index[p++] = q + E;
      index[p++] = q + E + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(MAP_METERS / 2, 400, MAP_METERS / 2), 11000);

  // --- data textures ----------------------------------------------------------
  const G = t.slope.length ** 0.5; // 256
  const fields = new Uint8Array(G * G * 4);
  const mask = new Uint8Array(G * G * 4);
  for (let k = 0; k < G * G; k++) {
    // DataTexture rows run +V with +Y; grid j runs +Z, and the mesh maps b(+Z)
    // to v, so j indexes directly.
    fields[k * 4] = Math.min(255, (t.slope[k] / 90) * 255) | 0;
    fields[k * 4 + 1] = (t.moisture[k] * 255) | 0;
    fields[k * 4 + 2] = (t.snow[k] * 255) | 0;
    fields[k * 4 + 3] = (t.forest[k] * 255) | 0;
    mask[k * 4] = t.submerged[k] * 255;
    mask[k * 4 + 1] = t.channel[k] * 255;
    mask[k * 4 + 2] = t.onPlain[k] * 255;
    mask[k * 4 + 3] = Math.min(16, t.waterDistC[k]) * (255 / 16);
  }
  const mkTex = (data: Uint8Array): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, G, G, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.NoColorSpace; // these are data, not colour
    tex.needsUpdate = true;
    return tex;
  };
  const fieldsTex = mkTex(fields);
  const maskTex = mkTex(mask);
  const wash = new Uint8Array(G * G * 4);
  const washTex = mkTex(wash);

  // Half-float height, metres/4 + 25 bias, for the water shader's depth test.
  const heightTexture = makeHeightTexture(t);

  const mat = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VS,
    fragmentShader: TERRAIN_FS,
    // push terrain depth away so the near-coplanar sea at grazing shore
    // angles wins the depth test instead of z-fighting into a striped comb
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    defines: { USE_SHADOWMAP: "" },
    uniforms: {
      uShadowMat: { value: new THREE.Matrix4() },
      uShadowMap: { value: null as THREE.Texture | null },
      uShadowOn: { value: 0 },
      uFields: { value: fieldsTex },
      uMask: { value: maskTex },
      uWash: { value: washTex },
      uWashOn: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.7, 0.2, 0.4) },
      uSunColor: { value: new THREE.Color(1, 0.85, 0.7) },
      uSunI: { value: 2.4 },
      uSkyCol: { value: new THREE.Color(0.36, 0.48, 0.56) },
      uGndCol: { value: new THREE.Color(0.1, 0.11, 0.08) },
      uHaze: { value: HAZE_COLOR.clone() },
      uMist: { value: 0.3 },
      uCamAlt: { value: 1500 },
      uCamPos: { value: new THREE.Vector3() },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "urb-terrain-sk" + SK;
  mesh.frustumCulled = false;
  const U = mat.uniforms as Record<string, { value: unknown }>;

  return {
    mesh,
    heightTexture,
    maskTexture: maskTex,
    setSun: (dir, color, intensity) => {
      (U["uSunDir"].value as THREE.Vector3).copy(dir);
      (U["uSunColor"].value as THREE.Color).copy(color);
      U["uSunI"].value = intensity;
    },
    setMist: (v: number) => {
      U["uMist"].value = v;
    },
    setCamera: (p: THREE.Vector3) => {
      (U["uCamPos"].value as THREE.Vector3).copy(p);
      U["uCamAlt"].value = p.y;
    },
    setShadow: (map: THREE.Texture | null, m: THREE.Matrix4) => {
      U["uShadowMap"].value = map;
      (U["uShadowMat"].value as THREE.Matrix4).copy(m);
      U["uShadowOn"].value = map ? 1 : 0;
    },
    setProtected: (prot: Uint8Array | null) => {
      if (!prot) {
        U["uWashOn"].value = 0;
        return;
      }
      for (let k = 0; k < G * G; k++) wash[k * 4] = prot[k] ? 255 : 0;
      washTex.needsUpdate = true;
      U["uWashOn"].value = 1;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      fieldsTex.dispose();
      maskTex.dispose();
      washTex.dispose();
    },
  };
}

export function makeHeightTexture(t: Terrain): THREE.DataTexture {
  const S = HEIGHTMAP;
  // Height baked into RGBA8 (R + G/255 over a -1000..5000 m window, ~0.09 m
  // steps). A plain byte texture is filterable everywhere; half-float data
  // textures silently sample as zero on some software GL stacks.
  const data = new Uint8Array(S * S * 4);
  const h = t.height;
  for (let k = 0; k < S * S; k++) {
    const e = Math.min(1, Math.max(0, (h[k] + 1000) / 6000));
    data[k * 4] = (e * 255) | 0;
    data[k * 4 + 1] = ((e * 255 - ((e * 255) | 0)) * 255) | 0;
    data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter; // packed height: no cross-channel lerp
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** (kept for reference: the height texture is authored in single-precision.) */
