import type { Design } from "../scene";
import { createDisc } from "./disc";

const layout = { width: 1920, height: 1080, x: 960, y: 540 };

function create(image: ImageBitmap, design: Design) {
  const drawDisc = createDisc(image, design, layout);
  return (ctx: CanvasRenderingContext2D, turn: number) => {
    drawDisc(ctx, turn);
    // Draw overlays for this format here. One rotation goes from 0 to 1.
  };
}

export const youtube = { ...layout, create };
