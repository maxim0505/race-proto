import * as pc from "playcanvas";
import { FP, ANGLE_STEPS, getTrackHeight, CAR_HALF_LEN } from "../../shared/fixedCarPhysics";
import { createScene } from "./scene";
import { readCarInput } from "./input";
import { createDebugHud } from "./debugHud";
import { loadGlb, animateCarVisual } from "./carVisual";
import { connectRace } from "./network";
import { createSkidMarks } from "./skidMarks";
import { createSmokeFx } from "./smokeFx";
import { createSoundFx } from "./soundFx";
import trackSegments from "../../shared/track-segments.json";

const FIXED_DT = 1 / 60;
const MAX_SPEED_M_PER_TICK = 600 / FP; // 0.6 м/тик

async function start() {
  const { app, camera } = createScene("app");
  const debugHud = createDebugHud();
  const skidMarks = createSkidMarks(app, trackSegments.ramps);
  const smokeFx = createSmokeFx(app);
  const soundFx = createSoundFx();

  const wasAirborne = new Map<string, boolean>();
const airborneVy = new Map<string, number>();
const LANDING_IMPACT_THRESHOLD = 0.1; // м/тик, примерно 1.5 м/с
  const [localCarAsset, remoteCarAsset, trackAsset] = await Promise.all([
    loadGlb(app, "/models/vehicle-truck-green.glb"),
    loadGlb(app, "/models/vehicle-truck-red.glb"),
    loadGlb(app, "/models/track1.glb"),
  ]);

  const trackEntity = (
    trackAsset.resource as pc.ContainerResource
  ).instantiateRenderEntity();
  trackEntity.setPosition(0, 0, 0);
  app.root.addChild(trackEntity);

  const session = await connectRace(app, localCarAsset, remoteCarAsset, debugHud);

  let accumulator = 0;
  let tick = 0;
  let lastSteer = 0;
  let camShake = 0;
  let prevLocalSpeed = 0;

  function addCamShake(intensity: number) {
    camShake = Math.min(0.65, Math.max(camShake, intensity));
  }

  app.on("update", (dt: number) => {
    debugHud.update(dt);

    const clampedDt = Math.min(dt, 0.1);
    accumulator += clampedDt;
    while (accumulator >= FIXED_DT) {
      accumulator -= FIXED_DT;
      tick++;

      const { throttle, steer } = readCarInput(app.keyboard);
      lastSteer = steer;
      session.stepInput({ tick, throttle, steer });
    }

    const lerpFactor = 1 - Math.exp(-16 * clampedDt);
    session.decayVisualErr(clampedDt);
    const err = session.getVisualErr();
    const localCar = session.getLocalCar();

    session.cars.forEach((c, id) => {
      const isLocal = id === session.sessionId;
      const pos = c.entity.getPosition();
      const prevX = pos.x;
      const prevZ = pos.z;
      const prevYaw = c.curYaw;

      let nx: number;
      let nz: number;
      let ny: number;

      if (isLocal && localCar) {
        nx = localCar.x / FP + err.x;
        nz = localCar.z / FP + err.z;
        ny = localCar.y / FP;

        c.entity.setPosition(nx, ny, nz);
        c.targetYaw = (localCar.angle * 360) / ANGLE_STEPS;
        c.curYaw = c.targetYaw + err.yaw;
        c.entity.setEulerAngles(0, c.curYaw, 0);

        const rad = (localCar.angle * Math.PI * 2) / ANGLE_STEPS;
        const rx = Math.cos(rad);
        const rz = -Math.sin(rad);
        c.latVel = -((localCar.vx / FP) * rx + (localCar.vz / FP) * rz);

        const curSpeed = Math.hypot(localCar.vx, localCar.vz) / FP;
        const speedDrop = prevLocalSpeed - curSpeed;
        if (speedDrop > 0.14) {
          const power = Math.min(1, speedDrop * 1.8);
          addCamShake(Math.min(0.55, speedDrop * 1.4));
          soundFx.playImpact(power);
        }
        prevLocalSpeed = curSpeed;

        const groundCenter =
          getTrackHeight(Math.round(nx * FP), Math.round(nz * FP), trackSegments.ramps) / FP;
        const groundedNow = ny <= groundCenter + 0.12;
        const speed01 = curSpeed / MAX_SPEED_M_PER_TICK;
        const engineDrift = Math.abs(c.latVel) > 0.08;
        const drift01 = Math.max(0, (Math.abs(c.latVel) - 0.05) / 0.2);
        soundFx.updateEngineAndSkid(speed01, drift01, groundedNow, engineDrift);
      } else {
        const ticksDt = clampedDt * 60;
        c.targetX += c.vx * ticksDt;
        c.targetZ += c.vz * ticksDt;

        nx = prevX + (c.targetX - prevX) * lerpFactor;
        nz = prevZ + (c.targetZ - prevZ) * lerpFactor;
        ny = pos.y + (c.targetY - pos.y) * lerpFactor;

        c.entity.setPosition(nx, ny, nz);
        const diff = ((((c.targetYaw - c.curYaw + 540) % 360) + 360) % 360) - 180;
        c.curYaw += diff * lerpFactor;
        c.entity.setEulerAngles(0, c.curYaw, 0);
      }

      const groundUnderCenter =
        getTrackHeight(Math.round(nx * FP), Math.round(nz * FP), trackSegments.ramps) / FP;
      const vyMetersPerTick = isLocal && localCar ? localCar.vy / FP : c.vy;

      let targetPitch: number;
      if (ny > groundUnderCenter + 0.08) {
        targetPitch = Math.max(-28, Math.min(28, -vyMetersPerTick * 180));
      } else {
        const rad = (c.curYaw * Math.PI) / 180;
        const ox = Math.sin(rad) * CAR_HALF_LEN;
        const oz = Math.cos(rad) * CAR_HALF_LEN;
        const yFront = getTrackHeight(
          Math.round(nx * FP + ox),
          Math.round(nz * FP + oz),
          trackSegments.ramps
        );
        const yBack = getTrackHeight(
          Math.round(nx * FP - ox),
          Math.round(nz * FP - oz),
          trackSegments.ramps
        );
        const rawPitch = -Math.atan2(yFront - yBack, CAR_HALF_LEN * 2) * (180 / Math.PI);
        targetPitch = Math.max(-25, Math.min(25, rawPitch));
      }

      animateCarVisual(c, clampedDt, nx - prevX, nz - prevZ, prevYaw, isLocal, lastSteer, targetPitch);

      const isDrifting = Math.abs(c.latVel) > 0.05;
      skidMarks.updateCar(id, nx, ny, nz, c.curYaw, isDrifting);

      const grounded = ny <= groundUnderCenter + 0.12;
      const prevAir = wasAirborne.get(id) ?? false;

      // Сохраняем скорость падения, пока машина в воздухе:
      // на кадре касания физика уже могла обнулить вертикальную скорость.
      if (!grounded) {
        airborneVy.set(id, vyMetersPerTick);
      }

      wasAirborne.set(id, !grounded);

      const impactVy = airborneVy.get(id) ?? 0;
      if (prevAir && grounded && impactVy <= -LANDING_IMPACT_THRESHOLD) {
        smokeFx.emitLandingBurst(nx, ny, nz);

        if (isLocal) {
          addCamShake(0.32);
          soundFx.playLanding(0.8);
        }
      }

      if (grounded) {
        airborneVy.delete(id);
      }

      if (grounded && Math.abs(c.latVel) > 0.06) {
        const intensity = Math.min(1, Math.abs(c.latVel) / 0.25);
        smokeFx.emitWheelSmoke(clampedDt, nx, ny, nz, c.curYaw, intensity);
      }
    });

    smokeFx.update(clampedDt);

    const localVisual = session.cars.get(session.sessionId);
    if (localVisual) {
      const p = localVisual.entity.getPosition();
      let sx = 0;
      let sz = 0;
      if (camShake > 0.005) {
        sx = (Math.random() * 2 - 1) * camShake;
        sz = (Math.random() * 2 - 1) * camShake;
        camShake = Math.max(0, camShake - 2.6 * clampedDt);
      }
      camera.setPosition(p.x + sx, p.y + 24, p.z + 18 + sz);
    }
  });
}

start().catch(console.error);