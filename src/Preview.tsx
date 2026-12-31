import { useEffect, useRef, type RefObject } from "react";
import type { Scene } from "./scene";
import type { AudioRange } from "./time";

type Props = { scene: Scene; player: RefObject<HTMLAudioElement | null>; range: AudioRange };

export function Preview({ scene, player, range }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const offset = range.error ? 0 : range.start;
  useEffect(() => {
    const ctx = canvas.current!.getContext("2d", { alpha: false })!;
    let handle = 0;
    const start = performance.now();
    function draw() {
      const audio = player.current;
      const time = audio && (!audio.paused || audio.currentTime > offset)
        ? Math.max(0, audio.currentTime - offset) : (performance.now() - start) / 1000;
      scene.draw(ctx, time);
      handle = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(handle);
  }, [scene, player, offset]);
  return <canvas ref={canvas} width={scene.width} height={scene.height} aria-label="Animated video preview" />;
}
