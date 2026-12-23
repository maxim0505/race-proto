import * as pc from "playcanvas";
import track from "../../shared/track.json";
import { FP } from "../../shared/fixedCarPhysics";

export interface SceneOptions {
  canvasId?: string;
  showDebugGeometry?: boolean;
}

export function createScene(options: SceneOptions | string = "app") {
  const { canvasId = "app", showDebugGeometry = true } =
    typeof options === "string" ? { canvasId: options } : options;

  const canvas = document.getElementById(canvasId) as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error(`Canvas element "#${canvasId}" not found`);
  }

  const app = new pc.Application(canvas, {
    keyboard: new pc.Keyboard(window),
  });
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  const onResize = () => app.resizeCanvas();
  window.addEventListener("resize", onResize);
  app.start();

  // Свет
  const light = new pc.Entity("light");
  light.addComponent("light", { type: "directional", intensity: 1.4 });
  light.setEulerAngles(55, 35, 0);
  app.root.addChild(light);

  app.scene.ambientLight = new pc.Color(0.55, 0.58, 0.65);

  if (showDebugGeometry) {
    // Стены по shared/track.json
    const wallMat = new pc.StandardMaterial();
    wallMat.diffuse = new pc.Color(0.85, 0.35, 0.25);
    wallMat.update();

    for (const w of track.walls) {
      const ax = w.ax / FP;
      const az = w.az / FP;
      const bx = w.bx / FP;
      const bz = w.bz / FP;

      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len === 0) continue;

      const angleDeg = (Math.atan2(dx, dz) * 180) / Math.PI;

      const wallEntity = new pc.Entity("wall");
      wallEntity.addComponent("render", { type: "box", material: wallMat });
      wallEntity.setPosition((ax + bx) / 2, 0.75, (az + bz) / 2);
      wallEntity.setEulerAngles(0, angleDeg, 0);
      wallEntity.setLocalScale(0.6, 1.5, len);
      app.root.addChild(wallEntity);
    }

    // Рампы по shared/track.json
    const rampMat = new pc.StandardMaterial();
    rampMat.diffuse = new pc.Color(0.95, 0.72, 0.2);
    rampMat.update();

    for (const r of track.ramps) {
      const minX = r.minX / FP;
      const maxX = r.maxX / FP;
      const minZ = r.minZ / FP;
      const maxZ = r.maxZ / FP;
      const y0 = r.yStart / FP;
      const y1 = r.yEnd / FP;

      const width = maxX - minX;
      const depth = maxZ - minZ;
      const rise = y1 - y0;

      const rampEntity = new pc.Entity("ramp");
      rampEntity.addComponent("render", { type: "box", material: rampMat });
      rampEntity.setPosition((minX + maxX) / 2, (y0 + y1) / 2 - 0.1, (minZ + maxZ) / 2);

      if (r.dir === "z+") {
        const slopeLen = Math.hypot(depth, rise);
        const tiltDeg = (Math.atan2(rise, depth) * 180) / Math.PI;
        rampEntity.setLocalScale(width, 0.2, slopeLen);
        rampEntity.setEulerAngles(-tiltDeg, 0, 0);
      } else if (r.dir === "z-") {
        const slopeLen = Math.hypot(depth, rise);
        const tiltDeg = (Math.atan2(rise, depth) * 180) / Math.PI;
        rampEntity.setLocalScale(width, 0.2, slopeLen);
        rampEntity.setEulerAngles(tiltDeg, 0, 0);
      } else if (r.dir === "x+") {
        const slopeLen = Math.hypot(width, rise);
        const tiltDeg = (Math.atan2(rise, width) * 180) / Math.PI;
        rampEntity.setLocalScale(slopeLen, 0.2, depth);
        rampEntity.setEulerAngles(0, 0, tiltDeg);
      } else {
        const slopeLen = Math.hypot(width, rise);
        const tiltDeg = (Math.atan2(rise, width) * 180) / Math.PI;
        rampEntity.setLocalScale(slopeLen, 0.2, depth);
        rampEntity.setEulerAngles(0, 0, -tiltDeg);
      }

      app.root.addChild(rampEntity);
    }
  }

  // Камера с видом сверху под углом (Rock n' Roll Racing)
  const camera = new pc.Entity("camera");
  camera.addComponent("camera", {
    clearColor: new pc.Color(0.1, 0.12, 0.16),
  });
  camera.setPosition(0, 24, 18);
  camera.setEulerAngles(-53, 0, 0);
  app.root.addChild(camera);

  return {
    app,
    camera,
    dispose: () => window.removeEventListener("resize", onResize),
  };
}