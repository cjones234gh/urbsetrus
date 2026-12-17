// Urbsetrus — the world.
//
// Owns the renderer, scene, sky rig, terrain mesh, water, and the camera. The
// first painted frame of an empty coast already carries real lighting: a sun,
// an environment map from the sky, logarithmic depth, ACES tone mapping.

import * as THREE from "three";
import type { Terrain } from "../sim/terrain";
import type { CityState } from "../sim/model";
import type { Shot } from "../url";
import { createSkyRig, sunForYear, HAZE_COLOR, type SunState } from "./sky";
import { createTerrainMesh } from "./terrainMesh";
import { createWater } from "./water";
import { createCityLayer, type CityLayer } from "./cityLayer";
import { poseFor } from "./camera";
import { createFly, type Fly } from "./fly";
import { MAP_METERS } from "../sim/types";

export type WorldOptions = {
  shot?: Shot | null;
  year?: number;
  complete?: boolean;
  /** Launch arc instead of a static pose (no shot given). */
  orbit?: boolean;
  /** A simulated city to dress the coast with (phase 5). */
  city?: CityState;
  /** Advances one model year (injected so the renderer never imports step). */
  stepCityFn?: (s: CityState) => void;
  /** Enables flying; called once when the user's first fly input yields the cinematic. */
  flyOnInput?: () => void;
};

export type World = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  setYear: (year: number, complete: boolean) => void;
  setShot: (shot: Shot | null) => void;
  /** Advance the attached city one model year and animate it in. */
  stepCity?: (animate: boolean) => void;
  /** The attached model state, for captures and the instrument UI. */
  cityState?: CityState;
  /** Attach the city to a preview scene without rebuilding the world. */
  setCity?: (city: CityState, stepFn?: (s: CityState) => void, flyOnInput?: () => void) => void;
  /** Launch-panel nature wash; null clears it. */
  setProtected?: (prot: Uint8Array | null) => void;
  /** Harbor survey mark for the launch panel; NaN clears it. */
  setSurvey?: (x: number, z: number, y: number) => void;
  /** Fly / cinematic camera control. */
  enterFly?: () => void;
  resumeCinematic?: () => void;
  flying?: () => boolean;
  /** Observation-only sun drag: null hands the light back to the authoring. */
  setSunOverride?: (t: number | null) => void;
  start: () => void;
  nudge: (n?: number) => void;
  stop: () => void;
  dispose: () => void;
};

export function createWorld(canvas: HTMLCanvasElement, terrain: Terrain, opts: WorldOptions = {}): World {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    logarithmicDepthBuffer: true,
    powerPreference: "high-performance",
    // keeps the last frame paintable for headless capture and thumbnails
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = false; // on with buildings, phase 5

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, 1, 0.5, 80000);
  camera.up.set(0, 1, 0);

  const year = opts.year ?? 0;
  const rig = createSkyRig(renderer, scene, sunForYear(year, opts.complete ?? false));
  const land = createTerrainMesh(terrain);
  scene.add(land.mesh);
  const sea = createWater(land.heightTexture, land.maskTexture);
  scene.add(sea.mesh);

  let city: CityLayer | null = null;
  let cityState: CityState | null = opts.city ?? null;
  let stepFn = opts.stepCityFn;

  function attachCity(cs: CityState): void {
    ensureFly();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    rig.sun.castShadow = true;
    rig.sun.shadow.mapSize.set(2048, 2048);
    rig.sun.shadow.bias = -0.0002;
    rig.sun.shadow.normalBias = 0.8;
    const sc = rig.sun.shadow.camera;
    sc.left = -1500;
    sc.right = 1500;
    sc.top = 1500;
    sc.bottom = -1500;
    sc.near = 1;
    sc.far = 8000;
    sc.updateProjectionMatrix();
    land.mesh.receiveShadow = true;
    city = createCityLayer(terrain);
    scene.add(city.group);
    city.onYear(cs, false);
    city.setFog(2600, 16000, HAZE_COLOR, 0.03);
    city.setSun(rig.dir, rig.sun.color, rig.sun.intensity * 0.58);
  }
  // (the city is attached further down, once every const in this function
  // body exists — attachCity touches the fly state, which is declared late)

  // the survey mark: the harbor in the launch panel's Map column, in 3D
  let survey: THREE.Group | null = null;

  // flying (phase 7): a ghost through buildings, clamped above the ground.
  // Created with the city: the launch preview has no fly, a run always does.
  const HM = Math.round(Math.sqrt(terrain.height.length)); // 1025
  function heightAt(x: number, z: number): number {
    const gx = THREE.MathUtils.clamp((x / MAP_METERS) * (HM - 1), 0, HM - 1.001);
    const gz = THREE.MathUtils.clamp((z / MAP_METERS) * (HM - 1), 0, HM - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const h00 = terrain.height[j * HM + i];
    const h10 = terrain.height[j * HM + i + 1];
    const h01 = terrain.height[(j + 1) * HM + i];
    const h11 = terrain.height[(j + 1) * HM + i + 1];
    return h00 + (h10 - h00) * fx + (h01 - h00) * fz + (h00 - h10 - h01 + h11) * fx * fz;
  };
  let fly: Fly | null = null;
  let flyCb = opts.flyOnInput;
  function ensureFly(): void {
    if (!fly && flyCb) {
      fly = createFly(camera, canvas, heightAt, () => flyCb?.());
    }
  }

  // observation-only sun drag (phase 7); null = authored light
  let sunManual: SunState | null = null;

  let shot: Shot | null = opts.shot ?? null;
  let orbit = opts.orbit ?? shot === null;
  // The hero aerial sells the afternoon light; other shots follow the year.
  let sunYear = shot === "aerial" && opts.year == null ? 118 : year;
  let sunComplete = shot === "aerial" && opts.year == null ? true : opts.complete ?? false;
  let time = 0;
  let raf = 0;
  let last = 0;
  let frames = 0;
  let lastDay = 0.5;

  function applyLight(): void {
    const s = sunManual ?? sunForYear(sunYear, sunComplete);
    lastDay = s.day;
    rig.setSun(s);
    land.setSun(rig.dir, rig.sun.color, rig.sun.intensity * 0.58);
    sea.setSun(rig.dir, rig.sun.color, rig.sun.intensity * 0.62);
    if (city) city.setSun(rig.dir, rig.sun.color, rig.sun.intensity * 0.58);
    const mist = s.day < 0.22 ? 0.18 * (1 - s.day / 0.22) + 0.03 : 0.03;
    land.setMist(mist);
    sea.setMist(mist);
    // keep the water's sky tint near the authored hour
    const warm = s.day;
    sea.setSky(
      new THREE.Color().setRGB(0.14 - warm * 0.02, 0.28 - warm * 0.03, 0.44 - warm * 0.06),
      new THREE.Color().setRGB(0.56 + warm * 0.1, 0.62 + warm * 0.04, 0.64 - warm * 0.04),
    );
  }
  applyLight();

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }
  }

  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
    last = now;
    time += dt;
    resize();
    let focus: THREE.Vector3;
    if (fly?.active()) {
      fly.update(dt);
      focus = camera.position.clone();
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      focus.addScaledVector(fwd, 700);
    } else {
      const pose = poseFor(shot, terrain, orbit ? time : 0);
      camera.position.copy(pose.position);
      camera.lookAt(pose.target);
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
      focus = pose.target;
    }
    (rig.clouds.material as THREE.ShaderMaterial).uniforms["uTime"].value = time;
    sea.tick(dt);
    land.setCamera(camera.position);
    sea.setCamera(camera.position);
    if (city) {
      const tgt = focus;
      // the shadow box must cover what the camera can see, or the edge of the
      // fixed frustum reads as a hard lit/shadowed rectangle across the land.
      // Fixed shots keep their authored box (the approved city frames).
      const half = orbit
        ? Math.min(3600, Math.max(1500, camera.position.distanceTo(tgt) * 0.75))
        : 1500;
      const sc = rig.sun.shadow.camera;
      if (sc.right < half - half * 0.12 || sc.right > half * 1.25) {
        sc.left = -half;
        sc.right = half;
        sc.top = half;
        sc.bottom = -half;
        sc.updateProjectionMatrix();
      }
      rig.sun.target.position.copy(tgt);
      rig.sun.target.updateMatrixWorld();
      rig.sun.position.copy(tgt).addScaledVector(rig.dir, -2400);
      rig.sun.updateMatrixWorld();
      rig.sun.shadow.updateMatrices(rig.sun);
      const map = rig.sun.shadow.map ? rig.sun.shadow.map.texture : null;
      land.setShadow(map, rig.sun.shadow.matrix);
      city.setShadow(map, rig.sun.shadow.matrix);
      city.tick(dt, camera.position, time, lastDay);
    }
    renderer.render(scene, camera);
    if (!(window as unknown as { __urbReady?: boolean }).__urbReady) {
      (window as unknown as { __urbReady?: boolean }).__urbReady = true;
    }
    if (shot !== null && !orbit && !fly?.active()) {
      // A still shot needs a few frames (compiles, IBL) then holds — no busy loop.
      frames++;
      if (frames > 3) {
        raf = 0;
        return;
      }
    }
    raf = requestAnimationFrame(frame);
  }

  if (opts.city) attachCity(opts.city); // late: needs fly/HM declared above

  window.addEventListener("resize", resize);
  resize();

  return {
    renderer,
    scene,
    camera,
    get cityState() {
      return cityState ?? undefined;
    },
    setYear: (y: number, complete: boolean) => {
      sunYear = y;
      sunComplete = complete;
      sunManual = null; // years moving hands the light back to the authoring
      applyLight();
    },
    setShot: (s: Shot | null) => {
      shot = s;
      orbit = s === null;
    },
    /** Attach the city to the live preview scene (Begin continues in place). */
    setCity: (cs: CityState, fn?: (s: CityState) => void, flyOnInput?: () => void) => {
      if (city) return;
      cityState = cs;
      stepFn = fn;
      if (flyOnInput) flyCb = flyOnInput;
      attachCity(cs);
    },
    setProtected: (prot: Uint8Array | null) => {
      land.setProtected(prot);
    },
    setSurvey: (x: number, z: number, y: number) => {
      if (survey) {
        scene.remove(survey);
        survey = null;
      }
      if (!Number.isFinite(x)) return;
      survey = new THREE.Group();
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 26, 1.6),
        new THREE.MeshStandardMaterial({ color: 0xc6a15a, roughness: 0.5, metalness: 0.4 }),
      );
      post.position.y = 13;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(14, 0.8, 8, 40),
        new THREE.MeshStandardMaterial({ color: 0xb7c9c2, roughness: 0.6 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.6;
      survey.add(post, ring);
      survey.position.set(x, y, z);
      scene.add(survey);
    },
    stepCity: (animate: boolean) => {
      if (!city || !cityState) return;
      if (cityState.complete) return;
      stepFn?.(cityState);
      city.onYear(cityState, animate);
    },
    enterFly: () => fly?.enter(),
    resumeCinematic: () => {
      if (!fly) return;
      fly.leave();
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    flying: () => fly?.active() ?? false,
    setSunOverride: (t: number | null) => {
      if (t === null) {
        sunManual = null;
      } else {
        sunManual = {
          elevationDeg: 3 + t * 55,
          azimuthDeg: 100 + t * 145,
          day: 0.05 + t * 0.9,
        };
      }
      applyLight();
    },
    start: () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    nudge: (n = 3) => {
      // re-present a few frames (used after external mutation in captures)
      frames = Math.max(0, 4 - n);
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    stop: () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    dispose: () => {
      window.removeEventListener("resize", resize);
      raf && cancelAnimationFrame(raf);
      fly?.dispose();
      rig.dispose();
      land.dispose();
      sea.dispose();
      city?.dispose();
      (land.heightTexture as THREE.Texture).dispose();
      renderer.dispose();
    },
  };
}
