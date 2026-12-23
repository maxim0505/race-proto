import * as pc from "playcanvas";

export interface DebugHud {
  update: (dt: number) => void;
  registerCollider: (entity: pc.Entity) => void;
}


export function createDebugHud(): DebugHud {
  const el = document.createElement("div");
  el.style.cssText = [
    "position:fixed",
    "top:10px",
    "left:10px",
    "padding:4px 8px",
    "border-radius:4px",
    "background:rgba(0,0,0,0.65)",
    "color:#7CFC00",
    "font:12px/1.2 monospace",
    "z-index:9999",
    "pointer-events:none",
    "user-select:none",
  ].join(";");
  el.textContent = "FPS: --";
  document.body.appendChild(el);

  let showFps = true;
  let showColliders = false;
  const colliderDebugs: pc.Entity[] = [];

  window.addEventListener("keydown", (e) => {
    if (e.code === "F3") {
      showFps = !showFps;
      el.style.display = showFps ? "block" : "none";
    }
    if (e.code === "F4") {
      showColliders = !showColliders;
      for (const d of colliderDebugs) d.enabled = showColliders;
    }
  });

  let frames = 0;
  let elapsed = 0;
  let minMs = Infinity;
  let maxMs = 0;

  return {
    update(dt: number) {
      const frameMs = dt * 1000;
      if (frameMs < minMs) minMs = frameMs;
      if (frameMs > maxMs) maxMs = frameMs;

      frames++;
      elapsed += dt;
      if (elapsed >= 0.5) {
        const fps = Math.round(frames / elapsed);
        const avgMs = (elapsed * 1000) / frames;
        el.textContent = `FPS: ${fps} (${avgMs.toFixed(1)} ms | ${minMs.toFixed(1)}..${maxMs.toFixed(1)})`;

        if (fps >= 55) el.style.color = "#7CFC00";
        else if (fps >= 30) el.style.color = "#FFD54F";
        else el.style.color = "#FF5252";

        frames = 0;
        elapsed = 0;
        minMs = Infinity;
        maxMs = 0;
      }
    },
    registerCollider(entity: pc.Entity) {
      entity.enabled = showColliders;
      colliderDebugs.push(entity);
    },
  };
}
