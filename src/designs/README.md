# Editing Director designs

Run `npm run tauri dev` from the project root. Choose artwork and a format, then edit a design file. The canvas preview and exported MP4 use the same drawing code.

| File | What to change |
| --- | --- |
| [reel.ts](./reel.ts) | Portrait layout, disc position and Reel overlays |
| [youtube.ts](./youtube.ts) | Landscape layout, disc position and YouTube overlays |
| [disc.ts](./disc.ts) | Shared artwork crop, blur, center hole, lighting and rotation |
| [../scene.ts](../scene.ts) | Default controls, format list and animation timeline |

## Example edit

In `youtube.ts`, change `x` to `640` to move the disc left. Add the following lines immediately after `drawDisc(ctx, turn);` to draw a gently moving title on the right.

```ts
ctx.fillStyle = "#ffffff";
ctx.font = "bold 72px Segoe UI";
ctx.textAlign = "center";
const lift = 12 * Math.sin(turn * 2 * Math.PI);
ctx.fillText("Now playing", 1420, 540 + lift, 820);
```

Canvas coordinates are output pixels measured from the top left. The variable `turn` runs from zero toward one during a rotation. Keep the first and last poses visually continuous because the encoder repeats one rotation for the selected audio duration. Use `turn` for motion so preview and export agree at any frame rate. Prepare static layers once inside `create`, before the returned drawing function.

The application controls and preview border live in React and CSS. Draw anything that belongs in the MP4 inside the design functions.
