import type { Design } from "../scene";
import { createDisc } from "./disc";

const layout = { width: 1080, height: 1920, x: 540, y: 960 };

function create(image: ImageBitmap, design: Design) {
  const drawDisc = createDisc(image, design, layout);
  return (ctx: CanvasRenderingContext2D, turn: number) => {
    drawDisc(ctx, turn);
    // Draw overlays for this format here. One rotation goes from 0 to 1.
  };
}

export const reel = { ...layout, create };
