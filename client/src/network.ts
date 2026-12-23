import * as pc from "playcanvas";
import { Client, Callbacks } from "@colyseus/sdk";
import track from "../../shared/track.json";
import trackSegments from "../../shared/track-segments.json";
import {
  FP,
  ANGLE_STEPS,
  CarState,
  WallSegment,
  stepCar,
  resolveCarWallsDual,
  resolveCarCollisionDual,
  stepCarVertical,
} from "../../shared/fixedCarPhysics";

import { CarVisual, createCarVisual } from "./carVisual";
import { DebugHud } from "./debugHud";

export interface PendingInput {
  tick: number;
  throttle: number;
  steer: number;
}

export interface RaceSession {
  sessionId: string;
  cars: Map<string, CarVisual>;
  getLocalCar: () => CarState | null;
  getVisualErr: () => { x: number; z: number; yaw: number };
  decayVisualErr: (dt: number) => void;
  stepInput: (inp: PendingInput) => void;
}

const FAKE_RTT_MS = 150;
const FAKE_JITTER_MS = 20;
const LEAD_TICKS = 3;

type RawSegment =
  | { ax: number; az: number; bx: number; bz: number }
  | { x1: number; z1: number; x2: number; z2: number };

function normalizeSegments(raw: readonly RawSegment[]): WallSegment[] {
  return raw.map((seg) =>
    "ax" in seg
      ? { ax: seg.ax, az: seg.az, bx: seg.bx, bz: seg.bz }
      : { ax: seg.x1, az: seg.z1, bx: seg.x2, bz: seg.z2 }
  );
}

export async function connectRace(
  app: pc.Application,
  localCarAsset: pc.Asset,
  remoteCarAsset: pc.Asset,
  debugHud: DebugHud
): Promise<RaceSession> {
  let nextSendTime = 0;
  let nextRecvTime = 0;

  const rawWalls = (trackSegments.segments ?? (track as { walls?: RawSegment[] }).walls ?? []) as RawSegment[];
  const walls = normalizeSegments(rawWalls);
  const wallBounce = typeof track.wallBounce === "number" ? track.wallBounce : 450;

  function scheduleOrdered(isSend: boolean, fn: () => void) {
    if (FAKE_RTT_MS <= 0) {
      fn();
      return;
    }
    const now = performance.now();
    const oneWay = FAKE_RTT_MS / 2 + (Math.random() * 2 - 1) * FAKE_JITTER_MS;
    const prev = isSend ? nextSendTime : nextRecvTime;
    const target = Math.max(now + Math.max(0, oneWay), prev + 1);
    if (isSend) nextSendTime = target;
    else nextRecvTime = target;
    setTimeout(fn, target - now);
  }

  let localCar: CarState | null = null;
  let pendingInputs: PendingInput[] = [];
  let visualErrX = 0;
  let visualErrZ = 0;
  let visualErrYaw = 0;

  const wsProtocol = location.protocol === "https:" ? "wss:" : "ws:";
  const serverHost = location.hostname || "localhost";
  const client = new Client(`${wsProtocol}//${serverHost}:2567`);
  const room = await client.joinOrCreate("race");

  const cars = new Map<string, CarVisual>();
  const $ = Callbacks.get(room);

  function collideLocalWithRemotes(car: CarState) {
    cars.forEach((other, id) => {
      if (id === room.sessionId) return;

      const p = other.entity.getPosition();
      const otherCopy: CarState = {
        x: Math.round(p.x * FP),
        z: Math.round(p.z * FP),
        y: car.y,
        vy: 0,
        vx: Math.round(other.vx * FP),
        vz: Math.round(other.vz * FP),
        angle: Math.round((other.curYaw * ANGLE_STEPS) / 360) & (ANGLE_STEPS - 1),
        roll: 0,
      };

      resolveCarCollisionDual(car, otherCopy);
    });
  }

  $.onAdd("cars", (carState: any, sessionId: string) => {
    const isLocal = sessionId === room.sessionId;
    const x = carState.x / FP;
    const z = carState.z / FP;
    const yaw = (carState.angle * 360) / ANGLE_STEPS;

    const { visual, colliderDebug } = createCarVisual(
      app,
      isLocal ? localCarAsset : remoteCarAsset,
      isLocal,
      x,
      z,
      yaw
    );
    debugHud.registerCollider(colliderDebug);
    cars.set(sessionId, visual);

    if (isLocal) {
      localCar = {
        x: carState.x,
        z: carState.z,
        vx: carState.vx,
        vz: carState.vz,
        angle: carState.angle,
        roll: carState.roll ?? 0,
        y: carState.y,
        vy: carState.vy,
      };
    }

    $.onChange(carState, () => {
      const snap = {
        x: carState.x,
        z: carState.z,
        y: carState.y,
        vy: carState.vy,
        vx: carState.vx,
        vz: carState.vz,
        angle: carState.angle,
        roll: carState.roll ?? 0,
        lastTick: carState.lastTick,
      };

      scheduleOrdered(false, () => {
        const c = cars.get(sessionId);
        if (!c) return;

        const nx = snap.x / FP;
        const nz = snap.z / FP;

        if (isLocal && localCar) {
          const oldVisX = localCar.x / FP + visualErrX;
          const oldVisZ = localCar.z / FP + visualErrZ;
          const oldVisYaw = (localCar.angle * 360) / ANGLE_STEPS + visualErrYaw;

          localCar.x = snap.x;
          localCar.z = snap.z;
          localCar.vx = snap.vx;
          localCar.vz = snap.vz;
          localCar.angle = snap.angle;
          localCar.roll = snap.roll;
          localCar.y = snap.y;
          localCar.vy = snap.vy;

          pendingInputs = pendingInputs.filter((inp) => inp.tick > snap.lastTick);
          for (const inp of pendingInputs) {
            stepCar(localCar, inp);
            stepCarVertical(localCar, trackSegments.ramps);
            collideLocalWithRemotes(localCar);
            resolveCarWallsDual(localCar, walls, wallBounce);
          }

          const errDx = oldVisX - localCar.x / FP;
          const errDz = oldVisZ - localCar.z / FP;
          if (errDx * errDx + errDz * errDz < 16) {
            visualErrX = errDx;
            visualErrZ = errDz;
          } else {
            visualErrX = 0;
            visualErrZ = 0;
          }

          const newYaw = (localCar.angle * 360) / ANGLE_STEPS;
          visualErrYaw = ((((oldVisYaw - newYaw + 540) % 360) + 360) % 360) - 180;

          c.prevTargetX = c.targetX;
          c.prevTargetZ = c.targetZ;
          c.targetX = localCar.x / FP;
          c.targetZ = localCar.z / FP;
          c.targetYaw = newYaw;
          return;
        }

        const dx = nx - c.targetX;
        const dz = nz - c.targetZ;
        const yawRad = (c.targetYaw * Math.PI) / 180;
        const fx = Math.sin(yawRad);
        const fz = Math.cos(yawRad);
        const rx = fz;
        const rz = -fx;
        const rawLat = dx * rx + dz * rz;
        c.latVel = c.latVel * 0.6 + rawLat * 0.4;
        c.targetY = snap.y / FP;
        c.vy = snap.vy / FP;
        c.vx = snap.vx / FP;
        c.vz = snap.vz / FP;
        c.prevTargetX = c.targetX;
        c.prevTargetZ = c.targetZ;
        c.targetX = nx + c.vx * LEAD_TICKS;
        c.targetZ = nz + c.vz * LEAD_TICKS;
        c.targetYaw = (snap.angle * 360) / ANGLE_STEPS;
      });
    });
  });

  $.onRemove("cars", (_carState: any, sessionId: string) => {
    const c = cars.get(sessionId);
    if (c) {
      c.entity.destroy();
      cars.delete(sessionId);
    }
  });

  return {
    sessionId: room.sessionId,
    cars,
    getLocalCar: () => localCar,
    getVisualErr: () => ({ x: visualErrX, z: visualErrZ, yaw: visualErrYaw }),
    decayVisualErr(dt: number) {
      const errDecay = Math.exp(-10 * dt);
      visualErrX *= errDecay;
      visualErrZ *= errDecay;
      visualErrYaw *= errDecay;
    },
    stepInput(inp: PendingInput) {
      scheduleOrdered(true, () => room.send("input", inp));
      if (localCar) {
        pendingInputs.push(inp);
        if (pendingInputs.length > 180) pendingInputs.shift();

        stepCar(localCar, inp);
        stepCarVertical(localCar, trackSegments.ramps);
        collideLocalWithRemotes(localCar);
        resolveCarWallsDual(localCar, walls, wallBounce);
      }
    },
  };
}