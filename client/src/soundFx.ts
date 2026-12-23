const AUDIO_PATHS = {
  music: "/sounds/music/redline_fury.mp3",
  engine: "/sounds/engine.ogg",   // зацикленный звук мотора
  skid: "/sounds/skid.ogg",       // зацикленный визг шин
  impact: "/sounds/impact.ogg",   // удар о борт / машину
  landing: "/sounds/landing.ogg", // приземление после трамплина
};

export function createSoundFx() {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;

  let engineSrc: AudioBufferSourceNode | null = null;
  let engineGain: GainNode | null = null;
  let skidSrc: AudioBufferSourceNode | null = null;
  let skidGain: GainNode | null = null;

  let impactBuffer: AudioBuffer | null = null;
  let landingBuffer: AudioBuffer | null = null;

  let music: HTMLAudioElement | null = null;
  let muted = false;
  let unlocked = false;

  async function loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (!ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        console.warn(`[soundFx] Файл не найден: ${url}`);
        return null;
      }
      const arr = await res.arrayBuffer();
      return await ctx.decodeAudioData(arr);
    } catch (err) {
      console.warn(`[soundFx] Ошибка загрузки ${url}`, err);
      return null;
    }
  }

  function startLoop(
    buffer: AudioBuffer,
    initialGain: number
  ): { src: AudioBufferSourceNode; gain: GainNode } | null {
    if (!ctx || !master) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.value = initialGain;

    src.connect(gain);
    gain.connect(master);
    src.start();
    return { src, gain };
  }

  function playOneShot(buffer: AudioBuffer | null, volume: number, rate = 1) {
    if (!ctx || !master || !buffer || muted) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const gain = ctx.createGain();
    gain.gain.value = volume;

    src.connect(gain);
    gain.connect(master);
    src.start();
  }

  function ensureMusicPlaying() {
    if (!music) {
      music = new Audio(AUDIO_PATHS.music);
      music.loop = true;
      music.volume = 1;
    }
    music.muted = muted;
    if (music.paused) {
      //music.play().catch(() => {});
    }
  }

  function init() {
    ensureMusicPlaying();

    if (unlocked) {
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      return;
    }

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 3.0; // вместо 0.6

    master.connect(ctx.destination);
    unlocked = true;

    // Параллельно грузим все SFX-файлы
    void (async () => {
      const [engineBuf, skidBuf, impactBuf, landingBuf] = await Promise.all([
        loadBuffer(AUDIO_PATHS.engine),
        loadBuffer(AUDIO_PATHS.skid),
        loadBuffer(AUDIO_PATHS.impact),
        loadBuffer(AUDIO_PATHS.landing),
      ]);
            console.log("[soundFx] загружено:", {
        engine: !!engineBuf,
        skid: !!skidBuf,
        impact: !!impactBuf,
        landing: !!landingBuf,
      });
            impactBuffer = impactBuf;
      landingBuffer = landingBuf;

      if (engineBuf) {
        const loop = startLoop(engineBuf, 0.08);
        if (loop) {
          engineSrc = loop.src;
          engineGain = loop.gain;
        }
      }

      if (skidBuf) {
        const loop = startLoop(skidBuf, 0);
        if (loop) {
          skidSrc = loop.src;
          skidGain = loop.gain;
        }
      }
    })();
  }

  window.addEventListener("pointerdown", init, { passive: true });
  window.addEventListener("keydown", (e) => {
    init();
    if (e.code === "KeyM" && master && ctx) {
      muted = !muted;

       master.gain.setTargetAtTime(muted ? 0 : 1.0, ctx.currentTime, 0.03);
      if (music) music.muted = muted;
    }
  });

  return {
    updateEngineAndSkid(
      speed01: number,
      drift01: number,
      grounded: boolean,
      isDrifting: boolean
    ) {
      if (!ctx) return;
      const now = ctx.currentTime;
      const s = Math.max(0, Math.min(1.2, speed01));

      if (engineSrc && engineGain) {
        const airBoost = grounded ? 0 : 0.18;
        engineSrc.playbackRate.setTargetAtTime(0.75 + s * 0.9 + airBoost, now, 0.05);
        engineGain.gain.setTargetAtTime(0.1 + s * 0.25, now, 0.05);
      }

      if (skidSrc && skidGain) {
        const skidVol =
          grounded && isDrifting
            ? Math.max(0, Math.min(1, drift01)) * 0.35
            : 0;
        skidGain.gain.setTargetAtTime(skidVol, now, 0.04);
      }
    },

    playImpact(intensity = 0.6) {
      const power = Math.max(0.15, Math.min(1, intensity));
      // Небольшой разброс по тону, чтобы удары не звучали одинаково
      const rate = 0.9 + Math.random() * 0.2;
      playOneShot(impactBuffer, 0.65 * power, rate);
    },

    playLanding(intensity = 0.7) {
      const power = Math.max(0.2, Math.min(1, intensity));
      playOneShot(landingBuffer, 0.7 * power, 0.95);
    },
  };
}
