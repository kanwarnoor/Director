import type { Design } from "../scene";

type Layout = { width: number; height: number; x: number; y: number };
function surface(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function cover(ctx: CanvasRenderingContext2D, image: ImageBitmap, zoom = 1) {
  const { width: w, height: h } = ctx.canvas;
  const scale = Math.max(w / image.width, h / image.height) * zoom;
  const x = image.width * scale, y = image.height * scale;
  ctx.drawImage(image, (w - x) / 2, (h - y) / 2, x, y);
}

// One timeline for playback and export. Cache expensive layers per design change.
export function createDisc(image: ImageBitmap, design: Design, layout: Layout) {
  const { width, height, x, y } = layout;
  const shortSide = Math.min(width, height);
  const background = surface(width, height);
  const bg = background.getContext("2d")!;
  const blur = design.blur * shortSide / 320;
  bg.fillStyle = "#ffccd4";
  bg.fillRect(0, 0, width, height);
  bg.filter = "blur(" + blur + "px)";
  cover(bg, image, Math.max(1.05, 1 + 5 * blur / shortSide));
  bg.filter = "none";
  bg.fillStyle = "rgba(9,7,16," + design.shade / 100 + ")";
  bg.fillRect(0, 0, width, height);

  const radius = Math.round(shortSide * design.size / 200);
  const hole = radius * 0.102;
  const disc = surface(radius * 2, radius * 2);
  const art = disc.getContext("2d")!;
  art.imageSmoothingQuality = "high";
  cover(art, image);
  const ring = new Path2D();
  ring.arc(0, 0, radius, 0, Math.PI * 2);
  ring.moveTo(hole, 0);
  ring.arc(0, 0, hole, 0, Math.PI * 2, true);
  if (design.shine) {
    bg.translate(x, y);
    bg.shadowColor = "#0009";
    bg.shadowBlur = 55;
    bg.shadowOffsetY = 26;
    bg.fillStyle = "#17151a";
    bg.fill(ring);
  }
  const light = art.createConicGradient(-0.6, 0, 0);
  for (const offset of [0, 0.5]) {
    light.addColorStop(offset, "#fff0");
    light.addColorStop(offset + 0.09, "#ffffff36");
    light.addColorStop(offset + 0.18, "#fff0");
    light.addColorStop(offset + 0.4, "#0001");
  }
  light.addColorStop(1, "#fff0");

  return function drawDisc(ctx: CanvasRenderingContext2D, turn: number) {
    ctx.drawImage(background, 0, 0);
    ctx.save();
    ctx.translate(x, y);
    ctx.clip(ring);
    ctx.save();
    ctx.rotate(2 * Math.PI * turn);
    ctx.drawImage(disc, -radius, -radius);
    ctx.restore();
    if (design.shine) {
      ctx.fillStyle = light;
      ctx.fill(ring);
      ctx.strokeStyle = "#ffffff80";
      ctx.lineWidth = 5;
      ctx.stroke(ring);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.17, 0, 2 * Math.PI);
      ctx.strokeStyle = "#ffffff40";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  };
}

