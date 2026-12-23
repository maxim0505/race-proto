import * as pc from "playcanvas";
import { FP, CAR_RADIUS, CAR_HALF_LEN } from "../../shared/fixedCarPhysics";

export interface KenneyWheel {
  node: pc.GraphNode;
  baseEuler: pc.Vec3;
  isFront: boolean;
}

export interface CarVisual {
  entity: pc.Entity;
  model: pc.Entity;
  prevTargetX: number;
  prevTargetZ: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  curYaw: number;
  latVel: number;
  curRoll: number;
  curSteerDeg: number;
  wheelSpinDeg: number;
  wheels: KenneyWheel[];
  vx: number;
  vz: number;
  targetY: number;
  vy: number;
  curPitch: number;

}

export function loadGlb(app: pc.Application, url: string): Promise<pc.Asset> {
  return new Promise((resolve, reject) => {
    const asset = new pc.Asset(url, "container", { url });
    asset.ready(() => {
      if (!asset.resource) {
        reject(new Error(`Файл ${url} загрузился, но это не валидный .glb`));
        return;
      }
      resolve(asset);
    });
    asset.on("error", (err) => reject(err));
    app.assets.add(asset);
    app.assets.load(asset);
  });
}

export function createCarVisual(
  app: pc.Application,
  asset: pc.Asset,
  isLocal: boolean,
  x: number,
  z: number,
  yaw: number
  
): { visual: CarVisual; colliderDebug: pc.Entity } {
  const entity = new pc.Entity();
  const model = (asset.resource as pc.ContainerResource).instantiateRenderEntity();

  model.setLocalEulerAngles(0, 0, 0);
  model.setLocalScale(1, 1, 1);
  entity.addChild(model);
  entity.setPosition(x, 0, z);
  entity.setEulerAngles(0, yaw, 0);
  app.root.addChild(entity);

  createBlobShadow(app, entity);
  const colliderDebug = createColliderDebug(entity, isLocal);

  const visual: CarVisual = {
    entity,
    model,
    prevTargetX: x,
    prevTargetZ: z,
    targetX: x,
    targetZ: z,
    targetYaw: yaw,
    curYaw: yaw,
    latVel: 0,
    curRoll: 0,
    curSteerDeg: 0,
    wheelSpinDeg: 0,
    wheels: collectKenneyWheels(model),
    vx: 0,
    vz: 0,
    targetY: 0,
    vy: 0,
    curPitch: 0,
  
    
  };

  return { visual, colliderDebug };
}

export function animateCarVisual(
  c: CarVisual,
  dt: number,
  stepX: number,
  stepZ: number,
  prevYaw: number,
  isLocal: boolean,
  lastSteer: number,
  targetPitch: number
): void {

  const MAX_STEER_DEG = 26;
  const WHEEL_RADIUS = 0.35;

  const steerLerp = 1 - Math.exp(-18 * dt);

 const moveDist = Math.hypot(stepX, stepZ);
  const speedEst = dt > 0 ? moveDist / dt : 0;
  const moveFactor = pc.math.clamp(speedEst / 5, 0, 1);
  const MAX_ROLL_DEG = 22;
  const rollLerp = 1 - Math.exp(-16 * dt);
  const pitchLerp = 1 - Math.exp(-14 * dt);
  const steerBias = isLocal ? lastSteer * 12 * moveFactor : 0;
  const latSpeedMps = c.latVel * 60;

  // Знак "+", чтобы крен от заноса усиливал крен от руля (а не гасил его)
  const slipRoll = pc.math.clamp(latSpeedMps * 1.2 * moveFactor, -MAX_ROLL_DEG, MAX_ROLL_DEG);
  const rawTargetRoll = pc.math.clamp(slipRoll + steerBias, -MAX_ROLL_DEG, MAX_ROLL_DEG);


  
 

  // Крен: от поворота руля (steerBias) + от заноса (slipRoll)

  

  
  if (!Number.isFinite(c.curRoll)) c.curRoll = 0;
  if (!Number.isFinite(c.curPitch)) c.curPitch = 0;

  const safeTargetRoll = Number.isFinite(rawTargetRoll) ? rawTargetRoll : 0;
  const safeTargetPitch = Number.isFinite(targetPitch) ? targetPitch : 0;

  c.curRoll += (safeTargetRoll - c.curRoll) * rollLerp;
  c.curPitch += (safeTargetPitch - c.curPitch) * pitchLerp;

  if (Math.abs(c.curRoll) < 0.01) c.curRoll = 0;
  if (Math.abs(c.curPitch) < 0.01) c.curPitch = 0;

  if (!isLocal) {
    c.latVel *= Math.exp(-8 * dt);
  }
  if (moveFactor < 0.03) c.latVel = 0;
if (isLocal && Math.random() < 0.05) {
  console.log("CAR", {curposX: c.targetX,curposY: c.targetY });
}

  c.model.setLocalEulerAngles(c.curPitch, 0, c.curRoll);

  const yawRad = c.curYaw * pc.math.DEG_TO_RAD;
  const fwdX = -Math.sin(yawRad);
  const fwdZ = -Math.cos(yawRad);
  const signedMove = stepX * fwdX + stepZ * fwdZ;
  const cleanMove = Math.abs(signedMove) < 0.0005 ? 0 : signedMove;

  c.wheelSpinDeg += (cleanMove / WHEEL_RADIUS) * -pc.math.RAD_TO_DEG;

  const REVERSE_STEER_SIGN = -1;
  const yawDelta = c.curYaw - prevYaw;
  const desiredSteerDeg =
    (isLocal
      ? lastSteer * MAX_STEER_DEG * (cleanMove < -0.001 ? REVERSE_STEER_SIGN : -1)
      : pc.math.clamp(yawDelta * 2.5, -MAX_STEER_DEG, MAX_STEER_DEG)) * -1;

  c.curSteerDeg += (desiredSteerDeg - c.curSteerDeg) * steerLerp;

  for (const w of c.wheels) {
    const steerAngle = w.isFront ? c.curSteerDeg : 0;
    w.node.setLocalEulerAngles(
      w.baseEuler.x + c.wheelSpinDeg,
      w.baseEuler.y + steerAngle,
      w.baseEuler.z
    );
  }
}


function createBlobShadow(app: pc.Application, carEntity: pc.Entity) {
  const shadow = new pc.Entity("car-shadow");
  shadow.addComponent("render", { type: "plane" });

  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(
    size / 2, size / 2, size * 0.08,
    size / 2, size / 2, size * 0.48
  );
  grad.addColorStop(0, "rgba(0, 0, 0, 0.24)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new pc.Texture(app.graphicsDevice, {
    width: size,
    height: size,
    format: pc.PIXELFORMAT_RGBA8,
    mipmaps: false,
  });
  tex.setSource(canvas);
  tex.upload();

  const mat = new pc.StandardMaterial();
  mat.diffuse = new pc.Color(0, 0, 0);
  mat.opacityMap = tex;
  mat.opacityMapChannel = "a";
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.update();

  shadow.render!.material = mat;
  shadow.setLocalScale(2.4, 1, 4.2);
  shadow.setLocalPosition(0.0, 0.03, 0.0);

  carEntity.addChild(shadow);
  return shadow;
}

function collectKenneyWheels(model: pc.Entity): KenneyWheel[] {
  const wheels: KenneyWheel[] = [];
  model.forEach((node) => {
    const n = node.name.toLowerCase();
    if (!n.includes("wheel")) return;
    wheels.push({
      node,
      baseEuler: node.getLocalEulerAngles().clone(),
      isFront: n.includes("front"),
    });
  });
  return wheels;
}

function createColliderDebug(parent: pc.Entity, isLocal: boolean): pc.Entity {
  const group = new pc.Entity("collider-debug");
  const diameter = (CAR_RADIUS * 2) / FP;
  const halfLen = CAR_HALF_LEN / FP;

  const mat = new pc.StandardMaterial();
  mat.diffuse = isLocal ? new pc.Color(0.2, 1.0, 0.3) : new pc.Color(1.0, 0.85, 0.2);
  mat.emissive = mat.diffuse.clone();
  mat.emissiveIntensity = 0.6;
  mat.opacity = 0.35;
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.update();

  for (const zOffset of [halfLen, -halfLen]) {
    const circle = new pc.Entity("collider-circle");
    circle.addComponent("render", { type: "cylinder", material: mat });
    circle.setLocalScale(diameter, 0.08, diameter);
    circle.setLocalPosition(0, 0.08, zOffset);
    group.addChild(circle);
  }

  parent.addChild(group);
  return group;
}
