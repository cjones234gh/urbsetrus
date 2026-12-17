// Urbsetrus — the city layer: roads, buildings, trees, and traffic as one
// attachable unit driven by the model's year steps.

import * as THREE from "three";
import type { CityState } from "../sim/model";
import type { Terrain } from "../sim/terrain";
import { createRoads, type CityRoads } from "./roads";
import { createBuildings, type CityBuildings } from "./buildings";
import { createTrees, type CityTrees } from "./trees";
import { createTraffic, type CityTraffic } from "./traffic";

export type CityLayer = {
  group: THREE.Group;
  /** After model.step advanced the year: rebuild surfaces and animate in. */
  onYear: (s: CityState, animate: boolean) => void;
  /** Snap every reveal to complete (captures, jumps). */
  settle: () => void;
  tick: (dt: number, camPos: THREE.Vector3, time: number, day: number) => void;
  setSun: (dir: THREE.Vector3, color: THREE.Color, intensity: number) => void;
  setFog: (near: number, far: number, col: THREE.Color, mist: number) => void;
  setShadow: (map: THREE.Texture | null, m: THREE.Matrix4) => void;
  dispose: () => void;
};

export function createCityLayer(terrain: Terrain): CityLayer {
  const group = new THREE.Group();
  group.name = "urb-city";
  const roads: CityRoads = createRoads(terrain);
  const buildings: CityBuildings = createBuildings(terrain);
  const trees: CityTrees = createTrees(terrain);
  const traffic: CityTraffic = createTraffic(terrain);
  group.add(roads.mesh, buildings.mesh, trees.mesh, traffic.mesh);

  let state: CityState | null = null;
  // reveal animation: fractional year climbing toward the current year
  let revealTarget = 1e9;
  let revealValue = 1e9;
  let animating = false;
  let lastTreeCam = new THREE.Vector3(1e9, 0, 0);

  function onYear(s: CityState, animate: boolean): void {
    state = s;
    roads.rebuild(s);
    buildings.rebuild(s);
    traffic.rebuild(s);
    trees.refresh(s, lastTreeCam, true);
    if (animate) {
      revealTarget = s.year;
      revealValue = Math.max(0, s.year - 1);
      animating = true;
    } else {
      settle();
    }
  }

  function settle(): void {
    animating = false;
    revealValue = 1e9;
    roads.setReveal(1e9);
    buildings.setReveal(1e9);
  }

  return {
    group,
    onYear,
    settle,
    tick: (dt, camPos, time, day) => {
      if (animating) {
        // ~1.1 s per year draw-on, shortened for older arrivals
        revealValue = Math.min(revealTarget, revealValue + dt * 0.9);
        if (revealValue >= revealTarget) settle();
        else {
          roads.setReveal(revealValue);
          buildings.setReveal(revealValue);
        }
      }
      // window lights fill as the authored day slides to evening
      const lit = Math.max(0, Math.min(1, (0.55 - day) * 2.2));
      buildings.setDay(lit);
      traffic.tick(dt, camPos, time);
      if (camPos.distanceToSquared(lastTreeCam) > (TILE_JUMP * TILE_JUMP)) {
        lastTreeCam.copy(camPos);
        trees.refresh(state, camPos, false);
      }
    },
    setSun: (dir, color, intensity) => {
      buildings.setSun(dir, color, intensity);
    },
    setFog: (near, far, col, mist) => {
      buildings.setFog(near, far, col, mist);
    },
    setShadow: (map, m) => {
      buildings.setShadow(map, m);
    },
    dispose: () => {
      roads.dispose();
      buildings.dispose();
      trees.dispose();
      traffic.dispose();
    },
  };
}

const TILE_JUMP = 180; // metres of camera travel before the tree pool regathers
