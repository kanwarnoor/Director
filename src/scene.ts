import { reel } from "./designs/reel";
import { youtube } from "./designs/youtube";

export const formats = {
  reel: { ...reel, label: "Reel", ratio: "9:16" },
  youtube: { ...youtube, label: "YouTube", ratio: "16:9" },
};
export type Format = keyof typeof formats;
export const fps = 30;
export const defaults = { seconds: 10, size: 60, blur: 4, shade: 12, shine: true };
export type Design = typeof defaults;

// Both the live preview and the encoder call this same draw function.
export function createScene(image: ImageBitmap, design: Design, format: Format) {
  const { width, height, create } = formats[format];
  const paint = create(image, design);
  return {
    width, height, frames: design.seconds * fps,
    draw(ctx: CanvasRenderingContext2D, time: number) {
      ctx.save();
      paint(ctx, (time % design.seconds) / design.seconds);
      ctx.restore();
    },
  };
}

export type Scene = ReturnType<typeof createScene>;
