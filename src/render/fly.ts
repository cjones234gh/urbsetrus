// Urbsetrus — flying. The camera is a ghost through buildings: WASD on the
// horizontal plane relative to yaw, Q down, E up, Shift ×4, Ctrl ×0.25, the
// wheel changes base speed, the mouse looks once the pointer is locked. Esc
// releases the pointer (the browser does that itself). Never closer than 8 m
// to the ground, never above 6000 m.

import * as THREE from "three";

export type Fly = {
  /** The camera is being driven by the user right now. */
  active: () => boolean;
  /** Enter (or stay in) fly: takes the camera pose as-is. */
  enter: () => void;
  leave: () => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const KEYS = new Set(["w", "a", "s", "d", "q", "e"]);

export function createFly(
  camera: THREE.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  heightAt: (x: number, z: number) => number,
  onInput: () => void,
): Fly {
  let on = false;
  let yaw = 0;
  let pitch = 0;
  let baseSpeed = 60; // m/s
  const held = new Set<string>();

  function syncFromCamera(): void {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    yaw = Math.atan2(dir.x, dir.z);
    pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  }

  function keydown(e: KeyboardEvent): void {
    const k = e.key.toLowerCase();
    if (KEYS.has(k)) {
      held.add(k);
      if (!on) {
        on = true; // any fly input yields the cinematic immediately
        syncFromCamera();
        onInput();
      }
      e.preventDefault();
    }
  }
  function keyup(e: KeyboardEvent): void {
    held.delete(e.key.toLowerCase());
  }
  function blur(): void {
    held.clear();
  }

  function pointerlock(): void {
    if (document.pointerLockElement !== canvas) {
      void canvas.requestPointerLock();
    }
  }
  function mousemove(e: MouseEvent): void {
    if (document.pointerLockElement !== canvas) return;
    if (!on) {
      on = true;
      syncFromCamera();
      onInput();
    }
    yaw -= e.movementX * 0.0022;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.45, 1.45);
  }
  function wheel(e: WheelEvent): void {
    if (!on) return;
    e.preventDefault();
    baseSpeed = THREE.MathUtils.clamp(baseSpeed * (e.deltaY > 0 ? 0.85 : 1.18), 2, 1200);
  }

  document.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);
  canvas.addEventListener("click", pointerlock);
  document.addEventListener("mousemove", mousemove);
  canvas.addEventListener("wheel", wheel, { passive: false });

  return {
    active: () => on,
    enter: () => {
      on = true;
      syncFromCamera();
    },
    leave: () => {
      on = false;
      held.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    },
    update: (dt: number) => {
      if (!on) return;
      let mult = 1;
      if (held.has("shift")) mult *= 4;
      if (held.has("control")) mult *= 0.25;
      const sp = baseSpeed * mult * dt;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const p = camera.position;
      if (held.has("w")) {
        p.x += sin * sp;
        p.z += cos * sp;
      }
      if (held.has("s")) {
        p.x -= sin * sp;
        p.z -= cos * sp;
      }
      if (held.has("a")) {
        p.x -= cos * sp;
        p.z += sin * sp;
      }
      if (held.has("d")) {
        p.x += cos * sp;
        p.z -= sin * sp;
      }
      if (held.has("q")) p.y -= sp;
      if (held.has("e")) p.y += sp;
      const floor = heightAt(p.x, p.z) + 8;
      p.y = THREE.MathUtils.clamp(p.y, Math.max(floor, -50), 6000);
      const look = new THREE.Vector3(
        p.x + Math.sin(yaw) * Math.cos(pitch),
        p.y + Math.sin(pitch),
        p.z + Math.cos(yaw) * Math.cos(pitch),
      );
      camera.lookAt(look);
    },
    dispose: () => {
      document.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      canvas.removeEventListener("click", pointerlock);
      document.removeEventListener("mousemove", mousemove);
      canvas.removeEventListener("wheel", wheel);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    },
  };
}
