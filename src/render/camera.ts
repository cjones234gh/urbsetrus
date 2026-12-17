// Urbsetrus — camera poses for shots and the slow launch arc.
//
// The hero camera sits in the southwest, high, looking northeast: water falls
// in the lower left of the frame, the plain sits centred, the peaks in the
// upper right. Shots are aimed with real coordinates from the terrain.

import * as THREE from "three";
import { MAP_METERS } from "../sim/types";
import type { Terrain } from "../sim/terrain";
import type { Shot } from "../url";

export type Pose = {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
};

function harborXZ(t: Terrain): { x: number; z: number; elevation: number } {
  if (t.harbor) return { x: t.harbor.x, z: t.harbor.z, elevation: t.harbor.elevation };
  return { x: MAP_METERS * 0.28, z: MAP_METERS * 0.5, elevation: 6 };
}

export function poseFor(shot: Shot | null, t: Terrain, time: number): Pose {
  const hb = harborXZ(t);
  switch (shot) {
    case "harbor": {
      return {
        position: new THREE.Vector3(hb.x - 620, hb.elevation + 95, hb.z + 380),
        target: new THREE.Vector3(hb.x + 140, 6, hb.z - 60),
        fov: 52,
      };
    }
    case "near": {
      return {
        position: new THREE.Vector3(hb.x + 500, 240, hb.z - 420),
        target: new THREE.Vector3(hb.x + 1500, 40, hb.z + 500),
        fov: 55,
      };
    }
    case "skyline": {
      return {
        position: new THREE.Vector3(MAP_METERS * 0.3, 860, MAP_METERS * 0.28),
        target: new THREE.Vector3(MAP_METERS * 0.56, 120, MAP_METERS * 0.6),
        fov: 42,
      };
    }
    case "aerial": {
      // high southwest, looking north-northeast, framed on the harbor: bay
      // left-of-centre, plain right, the spine and its snow carried up-right
      return {
        position: new THREE.Vector3(hb.x - 2600, 3200, hb.z - 4400),
        target: new THREE.Vector3(hb.x + 700, 120, hb.z + 600),
        fov: 44,
      };
    }
    default: {
      // launch: the hero aerial framing itself (approved Phase 5 look) with a
      // slow drift — bay lower left, plain centre, peaks upper right. Like
      // the hero, the camera sits southwest of the map, so no edge faces it.
      const drift = Math.sin(time * 0.02);
      return {
        position: new THREE.Vector3(
          hb.x - 2600 + drift * 260,
          3200 + 160 * Math.sin(time * 0.05),
          hb.z - 4400 - drift * 200,
        ),
        target: new THREE.Vector3(hb.x + 700, 120, hb.z + 600),
        fov: 44,
      };
    }
  }
}
