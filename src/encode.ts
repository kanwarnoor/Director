import { fps, type Scene } from "./scene";

type Report = (progress: number, phase: string) => void;

async function encodeH264(scene: Scene, ctx: CanvasRenderingContext2D, report: Report) {
  const config: VideoEncoderConfig = {
    codec: "avc1.42E028", width: scene.width, height: scene.height, framerate: fps, bitrate: 12_000_000,
    hardwareAcceleration: "prefer-hardware", latencyMode: "realtime",
    avc: { format: "annexb" },
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) {
    throw new Error("Hardware H.264 unavailable");
  }
  const chunks: ArrayBuffer[] = [];
  let failure: DOMException | undefined;
  const encoder = new VideoEncoder({
    output(chunk) {
      const bytes = new ArrayBuffer(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push(bytes);
    },
    error(error) { failure = error; },
  });
  try {
    encoder.configure(config);
    for (let i = 0; i < scene.frames; i++) {
      if (failure) throw failure;
      scene.draw(ctx, i / fps);
      const frame = new VideoFrame(ctx.canvas, { timestamp: Math.round(i * 1e6 / fps) });
      try {
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize >= 6) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 100);
          encoder.ondequeue = () => { clearTimeout(timer); resolve(); };
        });
      }
      if (i % 6 === 0) report(2 + Math.floor(75 * i / scene.frames), "Animating on GPU");
    }
    await encoder.flush();
    if (chunks.length !== scene.frames) throw new Error("Encoder dropped frames");
    return new Blob(chunks);
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}

const loops = new WeakMap<Scene, { clip: Blob; format: string }>();

export async function encodeLoop(scene: Scene, report: Report) {
  const cached = loops.get(scene);
  if (cached) return cached;
  const result = await renderLoop(scene, report);
  loops.set(scene, result);
  return result;
}

async function renderLoop(scene: Scene, report: Report) {
  const canvas = document.createElement("canvas");
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  try {
    return { clip: await encodeH264(scene, ctx, report), format: "h264" };
  } catch (error) {
    console.warn("Using FFmpeg for the animation", error);
    // WebViews without hardware WebCodecs still use the same canvas frames.
    const frames: Blob[] = [];
    for (let i = 0; i < scene.frames; i++) {
      scene.draw(ctx, i / fps);
      frames.push(await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Frame capture failed")), "image/jpeg", 0.95)
      ));
      report(2 + Math.floor(68 * i / scene.frames), "Drawing animation");
    }
    return { clip: new Blob(frames), format: "mjpeg" };
  }
}

