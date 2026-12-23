export const FP = 1000;              // 1000 = 1.0 метр
export const ANGLE_STEPS = 4096;     // полный круг (360°) = 4096 целых шагов
export const CAR_RADIUS = 800;       // радиус круга-коллайдера: 0.80 м
export const CAR_HALF_LEN = 600;     // смещение носа/кормы от центра: 0.60 м

const ANGLE_MASK = ANGLE_STEPS - 1;
const QUARTER_TURN = ANGLE_STEPS / 4;

const SIN_TABLE = new Int32Array(ANGLE_STEPS);
for (let i = 0; i < ANGLE_STEPS; i++) {
  SIN_TABLE[i] = Math.round(Math.sin((i * Math.PI * 2) / ANGLE_STEPS) * FP);
}

const fpSin = (a: number): number => SIN_TABLE[a & ANGLE_MASK];
const fpCos = (a: number): number => SIN_TABLE[(a + QUARTER_TURN) & ANGLE_MASK];
const fpMul = (a: number, b: number): number => Math.trunc((a * b) / FP);

export interface CarState {
  x: number;
  z: number;
  y: number;   // высота над нулём (мм)
  vy: number;  // вертикальная скорость (мм/тик)
  vx: number;
  vz: number;
  angle: number;
  roll: number;
}

export interface CarInput {
  throttle: number;
  steer: number;
}

export interface WallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface Ramp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  dir: string;
}

const ACCEL_PER_TICK = 10;
const TURN_STEP = 38;
const FORWARD_DRAG = 985;
const LATERAL_GRIP = 970; // 840
const MAX_SPEED = 600;

const MAX_ROLL = 280;          // макс. крен в единицах FP (~0.28)
const ROLL_STIFFNESS = 180;    // скорость возврата/подтяжки (из 1000 за тик)
const LATERAL_ROLL_GAIN = 2;   // множитель заноса
const STEER_ROLL_GAIN = 90;    // лёгкий пред-наклон от руля

const GRAVITY = 8;           // мм/тик² (~28 м/с² — сочный аркадный прыжок)
const MAX_STEP_UP = 450;     // макс. подъём за 1 тик (всё круче — вертикальная стенка рампы)
const MAX_LAUNCH_VY = 260;   // потолок скорости взлёта с трамплина

export function stepCar(car: CarState, input: CarInput): void {
  const throttle = Math.max(-1, Math.min(1, input.throttle | 0));
  const steer = Math.max(-1, Math.min(1, input.steer | 0));

  let fx = fpSin(car.angle);
  let fz = fpCos(car.angle);

  const currentForwardVel = fpMul(car.vx, fx) + fpMul(car.vz, fz);
  const absSpeed = Math.abs(currentForwardVel);

  if (absSpeed > 5) {
    // 1) Разгон до 1/3 макс. скорости: плавный выход с 0 до FP
    const rampSpeed = Math.max(1, Math.trunc(MAX_SPEED / 3));
    let turnFactor = Math.min(FP, Math.trunc((absSpeed * FP) / rampSpeed));

    // 2) Лёгкое придушивание ближе к максимуму (до ~85% от FP)
    const highSpeedStart = Math.trunc(MAX_SPEED * 0.78);
    if (absSpeed > highSpeedStart && MAX_SPEED > highSpeedStart) {
      const over = absSpeed - highSpeedStart;
      const span = MAX_SPEED - highSpeedStart;
      const fade = Math.trunc((over * Math.trunc(FP * 0.15)) / span);
      turnFactor = Math.max(Math.trunc(FP * 0.85), turnFactor - fade);
    }

    // 3) ~75% от TURN_STEP через сдвиги
    const baseTurn = Math.max(1, (TURN_STEP >> 1) + (TURN_STEP >> 2));
    const actualTurn = Math.max(1, Math.trunc((baseTurn * turnFactor) / FP));

    const dirSign = currentForwardVel >= 0 ? 1 : -1;
    car.angle = (car.angle + steer * actualTurn * dirSign) & ANGLE_MASK;
    fx = fpSin(car.angle);
    fz = fpCos(car.angle);
  }

  const rx = fz;
  const rz = -fx;

  car.vx += Math.trunc((fx * throttle * ACCEL_PER_TICK) / FP);
  car.vz += Math.trunc((fz * throttle * ACCEL_PER_TICK) / FP);

  let forwardVel = fpMul(car.vx, fx) + fpMul(car.vz, fz);
  let lateralVel = fpMul(car.vx, rx) + fpMul(car.vz, rz);

  forwardVel = fpMul(forwardVel, FORWARD_DRAG);
  lateralVel = fpMul(lateralVel, LATERAL_GRIP);

  car.vx = fpMul(fx, forwardVel) + fpMul(rx, lateralVel);
  car.vz = fpMul(fz, forwardVel) + fpMul(rz, lateralVel);

  const newSpeedSq = car.vx * car.vx + car.vz * car.vz;
  if (newSpeedSq > MAX_SPEED * MAX_SPEED) {
    const speed = Math.trunc(Math.sqrt(newSpeedSq));
    car.vx = Math.trunc((car.vx * MAX_SPEED) / speed);
    car.vz = Math.trunc((car.vz * MAX_SPEED) / speed);
  }

  car.x += car.vx;
  car.z += car.vz;

  const slipRoll = -Math.trunc(lateralVel * LATERAL_ROLL_GAIN);
  const speedRatio = Math.min(FP, Math.trunc((Math.abs(forwardVel) * FP) / MAX_SPEED));
  const steerRoll = -Math.trunc((steer * STEER_ROLL_GAIN * speedRatio) / FP);

  let targetRoll = slipRoll + steerRoll;
  if (targetRoll > MAX_ROLL) targetRoll = MAX_ROLL;
  else if (targetRoll < -MAX_ROLL) targetRoll = -MAX_ROLL;

  car.roll += Math.trunc(((targetRoll - car.roll) * ROLL_STIFFNESS) / FP);
}

function resolveCircleWall(
  car: CarState,
  cxCircle: number,
  czCircle: number,
  radius: number,
  wall: WallSegment,
  bounce = 450
): boolean {
  const abx = wall.bx - wall.ax;
  const abz = wall.bz - wall.az;
  const abLenSq = abx * abx + abz * abz;
  if (abLenSq === 0) return false;

  const apx = cxCircle - wall.ax;
  const apz = czCircle - wall.az;
  const dot = apx * abx + apz * abz;

  let cx: number;
  let cz: number;
  if (dot <= 0) {
    cx = wall.ax;
    cz = wall.az;
  } else if (dot >= abLenSq) {
    cx = wall.bx;
    cz = wall.bz;
  } else {
    const projNum = dot / abLenSq;
    cx = wall.ax + Math.trunc(abx * projNum);
    cz = wall.az + Math.trunc(abz * projNum);
  }

  const dx = cxCircle - cx;
  const dz = czCircle - cz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return false;

  let nx: number;
  let nz: number;
  let overlap: number;

  if (distSq === 0) {
    const len = Math.sqrt(abLenSq);
    nx = Math.trunc((-abz / len) * FP);
    nz = Math.trunc((abx / len) * FP);
    overlap = radius;
  } else {
    const dist = Math.trunc(Math.sqrt(distSq));
    nx = Math.trunc((dx * FP) / dist);
    nz = Math.trunc((dz * FP) / dist);
    overlap = radius - dist;
  }

  car.x += fpMul(nx, overlap);
  car.z += fpMul(nz, overlap);

  const vn = fpMul(car.vx, nx) + fpMul(car.vz, nz);
  if (vn < 0) {
    const push = Math.trunc((-vn * (FP + bounce)) / FP);
    car.vx += fpMul(nx, push);
    car.vz += fpMul(nz, push);
  }
  return true;
}

export function resolveWallCollision(
  car: CarState,
  wall: WallSegment,
  bounce = 450
): boolean {
  return resolveCircleWall(car, car.x, car.z, CAR_RADIUS, wall, bounce);
}

export function resolveCarWallsDual(
  car: CarState,
  walls: readonly WallSegment[],
  bounce = 450
): boolean {
  const fx = fpSin(car.angle);
  const fz = fpCos(car.angle);
  const ox = fpMul(fx, CAR_HALF_LEN);
  const oz = fpMul(fz, CAR_HALF_LEN);

  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    let iterHit = false;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (resolveCircleWall(car, car.x + ox, car.z + oz, CAR_RADIUS, w, bounce)) {
        iterHit = true;
      }
      if (resolveCircleWall(car, car.x - ox, car.z - oz, CAR_RADIUS, w, bounce)) {
        iterHit = true;
      }
    }
    if (iterHit) hit = true;
    else break;
  }
  return hit;
}

export const resolveCarSegmentsDual = resolveCarWallsDual;

function resolveTwoCircles(
  a: CarState,
  ax: number,
  az: number,
  ra: number,
  b: CarState,
  bx: number,
  bz: number,
  rb: number,
  pushScale = 1000,
  impulseScale = 650,
  maxImpulse = 180
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const minDist = ra + rb;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) return false;

  let nx: number;
  let nz: number;
  let overlap: number;

  if (distSq === 0) {
    nx = FP;
    nz = 0;
    overlap = minDist;
  } else {
    const dist = Math.sqrt(distSq);
    nx = Math.trunc((dx / dist) * FP);
    nz = Math.trunc((dz / dist) * FP);
    overlap = Math.trunc(minDist - dist);
  }

  const push = Math.trunc((overlap * pushScale) / (2 * FP));
  const pushX = fpMul(nx, push);
  const pushZ = fpMul(nz, push);

  a.x -= pushX;
  a.z -= pushZ;
  b.x += pushX;
  b.z += pushZ;

  const relVx = b.vx - a.vx;
  const relVz = b.vz - a.vz;
  const vn = fpMul(relVx, nx) + fpMul(relVz, nz);
  if (vn < 0) {
    const impulse = Math.min(Math.trunc((-vn * impulseScale) / FP), maxImpulse);
    const ix = fpMul(nx, impulse);
    const iz = fpMul(nz, impulse);
    a.vx -= ix;
    a.vz -= iz;
    b.vx += ix;
    b.vz += iz;
  }
  return true;
}

export function resolveCarCollision(a: CarState, b: CarState): boolean {
  return resolveTwoCircles(a, a.x, a.z, CAR_RADIUS, b, b.x, b.z, CAR_RADIUS, FP, 650, 180);
}

export function resolveCarCollisionDual(a: CarState, b: CarState): boolean {
  const aOx = fpMul(fpSin(a.angle), CAR_HALF_LEN);
  const aOz = fpMul(fpCos(a.angle), CAR_HALF_LEN);
  const bOx = fpMul(fpSin(b.angle), CAR_HALF_LEN);
  const bOz = fpMul(fpCos(b.angle), CAR_HALF_LEN);

  const centersA = [
    { x: a.x + aOx, z: a.z + aOz },
    { x: a.x - aOx, z: a.z - aOz },
  ];
  const centersB = [
    { x: b.x + bOx, z: b.z + bOz },
    { x: b.x - bOx, z: b.z - bOz },
  ];

  let hit = false;
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      if (
        resolveTwoCircles(
          a,
          centersA[i].x,
          centersA[i].z,
          CAR_RADIUS,
          b,
          centersB[j].x,
          centersB[j].z,
          CAR_RADIUS,
          350,
          240,
          90
        )
      ) {
        hit = true;
      }
    }
  }
  return hit;
}

export function getTrackHeight(x: number, z: number, ramps: readonly Ramp[]): number {
  let best = 0;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;

    let t = 0;
    if (r.dir === "z+" && r.maxZ !== r.minZ) {
      t = Math.trunc(((z - r.minZ) * FP) / (r.maxZ - r.minZ));
    } else if (r.dir === "z-" && r.maxZ !== r.minZ) {
      t = Math.trunc(((r.maxZ - z) * FP) / (r.maxZ - r.minZ));
    } else if (r.dir === "x+" && r.maxX !== r.minX) {
      t = Math.trunc(((x - r.minX) * FP) / (r.maxX - r.minX));
    } else if (r.dir === "x-" && r.maxX !== r.minX) {
      t = Math.trunc(((r.maxX - x) * FP) / (r.maxX - r.minX));
    }
    t = Math.max(0, Math.min(FP, t));
    const h = r.yStart + Math.trunc(((r.yEnd - r.yStart) * t) / FP);
    if (h > best) best = h;
  }
  return best;
}

export function stepCarVertical(car: CarState, ramps: readonly Ramp[]): void {
  const prevX = car.x - car.vx;
  const prevZ = car.z - car.vz;
  const prevGround = getTrackHeight(prevX, prevZ, ramps);
  const ground = getTrackHeight(car.x, car.z, ramps);

  if (ground - car.y > MAX_STEP_UP) {
    car.x = prevX;
    car.z = prevZ;
    car.vx = -Math.trunc(car.vx / 2);
    car.vz = -Math.trunc(car.vz / 2);
    if (car.vy > 0) car.vy = 0;
    return;
  }

  const wasGrounded = car.y <= prevGround + 5;

    if (wasGrounded && ground >= prevGround) {
    const slopeVy = ground - prevGround;
    const horizontalSpeed = Math.hypot(car.vx, car.vz);

    // Low speed reduces the ramp launch impulse; maximum effect is reached near max car speed.
    const speedFactor = Math.max(0, Math.min(1, horizontalSpeed / MAX_SPEED));
    const launchVy = Math.trunc(slopeVy * speedFactor);

    car.vy = Math.min(launchVy, MAX_LAUNCH_VY);
    car.y = ground;
  } else {
    car.vy -= GRAVITY;
    car.y += car.vy;

    if (car.y <= ground) {
      car.y = ground;
      car.vy = 0;
    }
  }
}