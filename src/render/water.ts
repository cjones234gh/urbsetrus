// Urbsetrus — water.
//
// A plane at Y = 0.2 over the map plus a margin. Depth colours it, fresnel
// reflects the sky, normals drift slowly, a thin foam line shows where depth
// is small, and the sun carries a specular path. The shallows stay translucent
// so the terrain underneath reads; deep water falls off to near-black teal.

import * as THREE from "three";
import { MAP_METERS } from "../sim/types";

export const WATER_Y = 0.2;

const WATER_VS = /* glsl */ `
varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vW = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`;

const WATER_FS = /* glsl */ `
varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uHeight; // half float: metres/4 + 25
uniform sampler2D uMask;   // rgba data: g = river channel
uniform vec2 uMapMin;
uniform float uMapSpan;
uniform float uWaterY;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uTime;
uniform vec3 uCamPos;
uniform float uMist;

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec3 skyTint(vec3 d) {
  float y = clamp(d.y, 0.0, 1.0);
  // the grazing reflection that dominates a distant sea is the dark water
  // sky, not the bright haze band — the art brief wants water darker than sky
  return mix(uHorizon, uZenith, pow(y, 0.55)) * (0.62 + 0.38 * smoothstep(0.0, 0.35, y));
}

void main() {
  // sample terrain height (RGBA8: (R + G/255) over -1000..5000 m)
  vec2 g = (vW.xz - uMapMin) / uMapSpan;
  vec2 gc = clamp(g, 0.0005, 0.9995);
  // 2x2 average of nearest decodes: mip-free but stable at grazing angles —
  // a single nearest tap across the steep skirt made the waterline comb
  vec2 px = vec2(1.0 / 1025.0);
  float terrain = 0.0;
  terrain += (texture2D(uHeight, gc).r + texture2D(uHeight, gc).g / 255.0);
  terrain += (texture2D(uHeight, gc + vec2(px.x, 0.0)).r + texture2D(uHeight, gc + vec2(px.x, 0.0)).g / 255.0);
  terrain += (texture2D(uHeight, gc + vec2(0.0, px.y)).r + texture2D(uHeight, gc + vec2(0.0, px.y)).g / 255.0);
  terrain += (texture2D(uHeight, gc + px).r + texture2D(uHeight, gc + px).g / 255.0);
  terrain = terrain * 0.25 * 6000.0 - 1000.0;
  float depth = uWaterY - terrain;
  float outside = step(0.0, g.x) * step(g.x, 1.0) * step(0.0, g.y) * step(g.y, 1.0);
  depth = mix(18.0, depth, outside); // margin reads as open sea
  // the sea never sits on dry ground: clip in the shader, because polygon
  // offsets are inert when the fragment writes log depth, and the coplanar
  // fight at the grazing waterline showed up as a striped comb
  if (depth <= 0.02 && outside > 0.5) discard;
  float ch = texture2D(uMask, gc).g;
  // (river-thread depth clamp removed: it washed the whole sea when the mask
  // sampled wrong; the carved channel already sits at waterline depth)

  vec3 shallow = vec3(0.07, 0.17, 0.16);
  vec3 deep = vec3(0.015, 0.06, 0.09);
  // the wide tidal flats along this coast must still read as sea: any
  // submerged bed gets at least a few metres of colour depth
  float seaDepth = max(depth, 6.0 * step(terrain, uWaterY - 0.05));
  float dd = 1.0 - exp(-max(seaDepth, 0.0) * 0.11);
  vec3 col = mix(shallow, deep, dd);

  // riparian normals: two slow crossing swells plus a whisper of chop
  float t = uTime * 0.35;
  float w1 = sin(dot(vW.xz, vec2(0.021, 0.017)) + t * 1.1);
  float w2 = sin(dot(vW.xz, vec2(-0.014, 0.023)) + t * 0.8);
  float w3 = sin(dot(vW.xz, vec2(0.09, -0.07)) + t * 2.2);
  vec3 N = normalize(vec3(0.035 * w1 + 0.02 * w2 + 0.006 * w3, 1.0, 0.03 * w1 + 0.04 * w2 - 0.006 * w3));
  // steepen near shore so the foam line has texture
  float near = (1.0 - smoothstep(0.0, 2.5, depth));
  N = normalize(mix(N, normalize(vec3(0.12 * w3, 1.0, 0.1 * w2)), near * 0.5));
  // fade the small waves out at distance so they cannot alias into moire
  float nd = length(vW - uCamPos);
  float waveFade = 1.0 - smoothstep(900.0, 4200.0, nd);
  N = normalize(mix(vec3(0.0, 1.0, 0.0), N, 0.25 + 0.75 * waveFade));

  vec3 V = normalize(uCamPos - vW);
  float fres = 0.035 + 0.965 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  fres = min(fres, 0.38); // sea reads darker than sky, always
  vec3 R = reflect(-V, N);
  // the grazing reflection that dominates a distant sea is the dark water
  // sky, not the bright haze band
  vec3 skyRefl = mix(skyTint(normalize(R)) * vec3(0.72, 0.8, 0.9), uZenith * 1.15, 0.45);
  vec3 col2 = mix(col, skyRefl, clamp(fres, 0.0, 0.5));
  // a little sky ambient in the body of the water keeps it from going dead
  col2 += col * uZenith * 0.45;

  // sun path on the water
  vec3 Hv = normalize(uSunDir + V);
  float ndh = max(dot(N, Hv), 0.0);
  float spec = pow(ndh, 320.0) + 0.05 * pow(ndh, 90.0);
  col2 += uSunColor * spec * uSunI * 0.55;

  // tea-coloured shallows where the river meets the sea (channel mask + shallow)
  float tea = ch * smoothstep(6.0, 0.6, depth) * (1.0 - smoothstep(24.0, 60.0, vW.x));
  col2 = mix(col2, vec3(0.17, 0.13, 0.07), clamp(tea, 0.0, 0.8));

  // thin foam line where depth is small — only along the real map shoreline,
  // not on the submerged survey skirt
  float inMap = step(0.0, g.x) * step(g.x, 1.0) * step(0.0, g.y) * step(g.y, 1.0);
  float foamBand = smoothstep(0.9, 0.25, depth) * smoothstep(0.015, 0.12, depth) * inMap;
  float ripple = 0.55 + 0.45 * sin(vW.x * 0.55 + vW.y * 0.2 + vW.z * 0.4 + uTime * 1.6 + w1 * 2.0);
  float foam = clamp(foamBand * ripple, 0.0, 1.0) * 0.6;
  col2 = mix(col2, vec3(0.72, 0.76, 0.75), foam);

  // aerial perspective over the sea too
  float dist = length(vW - uCamPos);
  float haze = 1.0 - exp(-dist * 0.00008);
  vec3 seaHaze = mix(uHorizon, uZenith, 0.4) * vec3(0.62, 0.72, 0.88);
  col2 = mix(col2, seaHaze, clamp(haze * 0.36 + uMist * 0.3 * (1.0 - exp(-dist * 0.0004)), 0.0, 0.8));

  // shallows stay see-through per the brief, but the floor of the alpha is
  // high enough that the dark below-horizon sky cannot stripe the waterline
  float alpha = clamp(0.45 + depth * 1.8, 0.45, 1.0);
  if (!(alpha >= 0.0)) alpha = 0.8; // NaN guard
  gl_FragColor = vec4(col2, alpha);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export type Water = {
  mesh: THREE.Mesh;
  setSun: (dir: THREE.Vector3, color: THREE.Color, intensity: number) => void;
  setSky: (zenith: THREE.Color, horizon: THREE.Color) => void;
  setCamera: (p: THREE.Vector3) => void;
  setMist: (v: number) => void;
  tick: (dt: number) => void;
  dispose: () => void;
};

export function createWater(heightTexture: THREE.DataTexture, maskTexture: THREE.DataTexture): Water {
  const margin = 60000; // reach the visible horizon: the sky must never peek
  // under the sea edge from the hero camera
  const size = MAP_METERS + margin * 2;
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: WATER_VS,
    fragmentShader: WATER_FS,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uHeight: { value: heightTexture },
      uMask: { value: maskTexture },
      uMapMin: { value: new THREE.Vector2(0, 0) },
      uMapSpan: { value: MAP_METERS },
      uWaterY: { value: WATER_Y },
      uSunDir: { value: new THREE.Vector3(0.7, 0.2, 0.4) },
      uSunColor: { value: new THREE.Color(1, 0.85, 0.7) },
      uSunI: { value: 2.4 },
      uZenith: { value: new THREE.Color(0.16, 0.3, 0.44) },
      uHorizon: { value: new THREE.Color(0.55, 0.63, 0.66) },
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uMist: { value: 0.3 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "urb-water-margin" + margin;
  mesh.position.set(MAP_METERS / 2, WATER_Y, MAP_METERS / 2);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  const U = mat.uniforms as Record<string, { value: unknown }>;

  return {
    mesh,
    setSun: (dir, color, intensity) => {
      (U["uSunDir"].value as THREE.Vector3).copy(dir);
      (U["uSunColor"].value as THREE.Color).copy(color);
      U["uSunI"].value = intensity;
    },
    setSky: (zenith, horizon) => {
      (U["uZenith"].value as THREE.Color).copy(zenith);
      (U["uHorizon"].value as THREE.Color).copy(horizon);
    },
    setCamera: (p: THREE.Vector3) => {
      (U["uCamPos"].value as THREE.Vector3).copy(p);
    },
    setMist: (v: number) => {
      U["uMist"].value = v;
    },
    tick: (dt: number) => {
      U["uTime"].value = (U["uTime"].value as number) + dt;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
