import * as pc from "playcanvas";

interface Puff {
  entity: pc.Entity;
  mat: pc.StandardMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  vx: number;
  vy: number;
  vz: number;
  active: boolean;
}

const POOL_SIZE = 70;

export function createSmokeFx(app: pc.Application) {
  const puffs: Puff[] = [];

  for (let i = 0; i < POOL_SIZE; i++) {
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(0.95, 0.95, 0.93);
    mat.emissive = new pc.Color(0.35, 0.35, 0.33);
    mat.opacity = 0;
    mat.blendType = pc.BLEND_NORMAL;
    mat.depthWrite = false;
    mat.update();

    const entity = new pc.Entity("smoke-puff");
    entity.addComponent("render", { type: "sphere", material: mat });
    entity.enabled = false;
    app.root.addChild(entity);

    puffs.push({
      entity,
      mat,
      age: 0,
      life: 0.1,
      startScale: 0.25,
      endScale: 0.95,
      vx: 0,
      vy: 0,
      vz: 0,
      active: false,
    });
  }

  let cursor = 0;
  let spawnTimer = 0;

  function emit(
    x: number,
    y: number,
    z: number,
    startScale = 0.28,
    endScale = 1.05,
    life = 0.48
  ) {
    const p = puffs[cursor];
    cursor = (cursor + 1) % POOL_SIZE;

    p.active = true;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.vx = (Math.random() - 0.5) * 0.8;
    p.vy = 0.9 + Math.random() * 0.6;
    p.vz = (Math.random() - 0.5) * 0.8;

    p.entity.setPosition(x, y, z);
    p.entity.setLocalScale(startScale, startScale, startScale);
    p.mat.opacity = 0.65;
    p.mat.update();
    p.entity.enabled = true;
  }

  return {
    // Вызывается в update() для каждой машины
    emitWheelSmoke(
      dt: number,
      x: number,
      y: number,
      z: number,
      yawDeg: number,
      intensity: number // 0..1
    ) {
      if (intensity <= 0.05) return;
      spawnTimer -= dt;
      if (spawnTimer > 0) return;

      // Чем сильнее занос, тем чаще появляются клубы дыма
      spawnTimer = 0.055 - Math.min(0.03, intensity * 0.03);

      const rad = (yawDeg * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fz = Math.cos(rad);
      const rx = fz;
      const rz = -fx;

      const rearZ = -0.9;
      const halfTrack = 0.62;
      const leftX = x + fx * rearZ - rx * halfTrack;
      const leftZ = z + fz * rearZ - rz * halfTrack;
      const rightX = x + fx * rearZ + rx * halfTrack;
      const rightZ = z + fz * rearZ + rz * halfTrack;

      const scaleBoost = 0.85 + intensity * 0.45;
      emit(leftX, y + 0.15, leftZ, 0.25 * scaleBoost, 0.95 * scaleBoost);
      emit(rightX, y + 0.15, rightZ, 0.25 * scaleBoost, 0.95 * scaleBoost);
    },

    // Хлопок пыли при приземлении после трамплина
    emitLandingBurst(x: number, y: number, z: number) {
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        emit(
          x + Math.cos(ang) * 0.6,
          y + 0.12,
          z + Math.sin(ang) * 0.6,
          0.35,
          1.2,
          0.55
        );
      }
    },

    // Обновление анимации всех клубов дыма (вызывать 1 раз за кадр)
    update(dt: number) {
      for (const p of puffs) {
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          p.entity.enabled = false;
          continue;
        }
        const t = p.age / p.life;
        // Плавный рост и затухание
        const s = p.startScale + (p.endScale - p.startScale) * (1 - (1 - t) * (1 - t));
        p.entity.setLocalScale(s, s, s);
        const pos = p.entity.getPosition();
        p.entity.setPosition(pos.x + p.vx * dt, pos.y + p.vy * dt, pos.z + p.vz * dt);

        p.mat.opacity = 0.65 * (1 - t);
        p.mat.update();
      }
    },
  };
}
