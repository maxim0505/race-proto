import * as pc from "playcanvas";
import { FP, getTrackHeight, Ramp } from "../../shared/fixedCarPhysics";

interface WheelPrev {
  leftX: number;
  leftZ: number;
  rightX: number;
  rightZ: number;
  active: boolean;
}

const MAX_MARKS = 260;     // максимум полосок на трассе (кольцевой буфер)
const MARK_WIDTH = 0.28;   // ширина следа шины (м)
const REAR_Z = -0.85;      // смещение задней оси от центра машины
const HALF_TRACK = 0.65;   // половина ширины колеи между задними колёсами
const MIN_SEG_LEN = 0.18;  // минимальный шаг между сегментами

export function createSkidMarks(app: pc.Application, ramps: readonly Ramp[]) {
  const mat = new pc.StandardMaterial();
  mat.diffuse = new pc.Color(0.05, 0.05, 0.06);
  mat.opacity = 0.05;
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.update();

  // Предсоздаём пул плашек один раз (без тормозов во время гонки)
  const pool: pc.Entity[] = [];
  for (let i = 0; i < MAX_MARKS; i++) {
    const e = new pc.Entity("skid");
    e.addComponent("render", { type: "plane", material: mat });
    e.enabled = false;
    app.root.addChild(e);
    pool.push(e);
  }

  let cursor = 0;
  const prevByCar = new Map<string, WheelPrev>();

  function placeSegment(ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < MIN_SEG_LEN) return;

    const e = pool[cursor];
    cursor = (cursor + 1) % MAX_MARKS;

    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const my = getTrackHeight(Math.round(mx * FP), Math.round(mz * FP), ramps) / FP + 0.04;
    const angleDeg = (Math.atan2(dx, dz) * 180) / Math.PI;

    e.setPosition(mx, my, mz);
    e.setEulerAngles(0, angleDeg, 0);
    // Чуть растягиваем по длине (+0.05), чтобы стыки не просвечивали
    e.setLocalScale(MARK_WIDTH, 1, len + 0.05);
    e.enabled = true;
  }

  return {
    updateCar(
      carId: string,
      x: number,
      y: number,
      z: number,
      yawDeg: number,
      isDrifting: boolean
    ) {
      const groundY = getTrackHeight(Math.round(x * FP), Math.round(z * FP), ramps) / FP;
      const grounded = y <= groundY + 0.12;

      if (!grounded || !isDrifting) {
        const p = prevByCar.get(carId);
        if (p) p.active = false;
        return;
      }

      // Мировые координаты задних колёс
      const rad = (yawDeg * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fz = Math.cos(rad);
      const rx = fz;
      const rz = -fx;

      const leftX = x + fx * REAR_Z - rx * HALF_TRACK;
      const leftZ = z + fz * REAR_Z - rz * HALF_TRACK;
      const rightX = x + fx * REAR_Z + rx * HALF_TRACK;
      const rightZ = z + fz * REAR_Z + rz * HALF_TRACK;

      let prev = prevByCar.get(carId);
      if (!prev) {
        prev = { leftX, leftZ, rightX, rightZ, active: true };
        prevByCar.set(carId, prev);
        return;
      }

      if (prev.active) {
        const dist = Math.hypot(leftX - prev.leftX, leftZ - prev.leftZ);
        if (dist >= MIN_SEG_LEN) {
          placeSegment(prev.leftX, prev.leftZ, leftX, leftZ);
          placeSegment(prev.rightX, prev.rightZ, rightX, rightZ);
          prev.leftX = leftX;
          prev.leftZ = leftZ;
          prev.rightX = rightX;
          prev.rightZ = rightZ;
        }
      } else {
        prev.leftX = leftX;
        prev.leftZ = leftZ;
        prev.rightX = rightX;
        prev.rightZ = rightZ;
        prev.active = true;
      }
    },

    removeCar(carId: string) {
      prevByCar.delete(carId);
    },
  };
}
