import { Room, Client } from "colyseus";

import { Schema, MapSchema, type } from "@colyseus/schema";

import track from "../../../shared/track.json";

import trackSegments from "../../../shared/track-segments.json";

import {

FP,

CarState,

CarInput,

stepCar,

resolveCarCollision,

resolveWallCollision,

resolveCarWallsDual,

resolveCarCollisionDual,

resolveCarSegmentsDual,

CAR_RADIUS,

stepCarVertical,

} from "../../../shared/fixedCarPhysics";

const ARENA_HALF_SIZE = 5000 * FP;
const FIXED_STEP_MS = 1000 / 60;
const SOLVER_ITERS = 3;

export class CarSchema extends Schema {
  @type("int32") x = 0;
  @type("int32") z = 0;
  @type("int32") vx = 0;
  @type("int32") vz = 0;
  @type("int32") angle = 0;
  @type("int32") lastTick = 0;
  @type("int32") y = 0;
  @type("int32") vy = 0;
  @type("int32") roll = 0;
}

export class RaceState extends Schema {
  @type({ map: CarSchema }) cars = new MapSchema<CarSchema>();
  @type("int32") serverTick = 0;
}

interface InternalPlayer {
  state: CarState;
  input: CarInput;
  lastClientTick: number;
  processedTick: number;
}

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

export class RaceRoom extends Room<RaceState> {
  private players = new Map<string, InternalPlayer>();
  private accumulatorMs = 0;
  private walls: WallSegment[] = [];

  onCreate() {
    this.walls = normalizeSegments(trackSegments.segments as RawSegment[]);
    this.setState(new RaceState());
    this.patchRate = 50;

    this.onMessage("input", (client: Client, msg: { tick: number; throttle: number; steer: number }) => {
      const player = this.players.get(client.sessionId);
      if (!player || typeof msg?.tick !== "number" || !Number.isFinite(msg.tick)) return;

      const tick = msg.tick | 0;
      if (tick <= player.lastClientTick) return;

      player.lastClientTick = tick;
      player.input.throttle = Math.max(-1, Math.min(1, Number(msg.throttle) || 0)) | 0;
      player.input.steer = Math.max(-1, Math.min(1, Number(msg.steer) || 0)) | 0;
    });

    this.setSimulationInterval((deltaMs) => {
      this.accumulatorMs += Math.min(deltaMs, 100);
      while (this.accumulatorMs >= FIXED_STEP_MS) {
        this.stepSimulation();
        this.accumulatorMs -= FIXED_STEP_MS;
      }
    }, FIXED_STEP_MS);
  }

  onJoin(client: Client) {
    const spawns = track.spawns;
    const spawn = spawns.length > 0 ? spawns[this.players.size % spawns.length] : { x: 0, z: 0, angle: 0 };

    const car: CarState = {
      x: spawn.x,
      z: spawn.z,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0,
      angle: spawn.angle,
      roll: 0,
    };

    this.players.set(client.sessionId, {
      state: car,
      input: { throttle: 0, steer: 0 },
      lastClientTick: -1,
      processedTick: -1,
    });

    const schema = new CarSchema();
    schema.x = car.x;
    schema.z = car.z;
    schema.y = car.y;
    schema.angle = car.angle;
    this.state.cars.set(client.sessionId, schema);
  }

  onLeave(client: Client) {
    this.players.delete(client.sessionId);
    this.state.cars.delete(client.sessionId);
  }

  private stepSimulation() {
    this.state.serverTick++;
    const list = Array.from(this.players.entries());
    const bounce = typeof track.wallBounce === "number" ? track.wallBounce : 450;

    // 1. Интеграция движения и вертикали
    for (const [, p] of list) {
      stepCar(p.state, p.input);
      stepCarVertical(p.state, trackSegments.ramps);
      p.processedTick = p.lastClientTick;
    }

    // 2. Итеративный солвер: авто-авто + стены + границы арены
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      let anyHit = false;

      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (resolveCarCollisionDual(list[i][1].state, list[j][1].state)) {
            anyHit = true;
          }
        }
      }

      for (const [, p] of list) {
        if (resolveCarWallsDual(p.state, this.walls, bounce)) {
          anyHit = true;
        }
        if (this.clampToArena(p.state)) {
          anyHit = true;
        }
      }

      if (!anyHit) break;
    }

    // 3. Синхронизация состояния в схему
    for (const [sessionId, p] of list) {
      const schema = this.state.cars.get(sessionId);
      if (!schema) continue;
      schema.x = p.state.x;
      schema.z = p.state.z;
      schema.vx = p.state.vx;
      schema.vz = p.state.vz;
      schema.angle = p.state.angle;
      schema.lastTick = p.processedTick;
      schema.y = p.state.y;
      schema.vy = p.state.vy;
      schema.roll = p.state.roll;
    }
  }

  private clampToArena(car: CarState): boolean {
    const limit = ARENA_HALF_SIZE - CAR_RADIUS;
    let hit = false;

    if (car.x < -limit) {
      car.x = -limit;
      car.vx = Math.trunc((-car.vx * 500) / FP);
      hit = true;
    } else if (car.x > limit) {
      car.x = limit;
      car.vx = Math.trunc((-car.vx * 500) / FP);
      hit = true;
    }

    if (car.z < -limit) {
      car.z = -limit;
      car.vz = Math.trunc((-car.vz * 500) / FP);
      hit = true;
    } else if (car.z > limit) {
      car.z = limit;
      car.vz = Math.trunc((-car.vz * 500) / FP);
      hit = true;
    }

    return hit;
  }
}