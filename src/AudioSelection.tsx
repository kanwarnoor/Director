import { useEffect, type RefObject } from "react";
import { clock, fullTrack, type AudioRange, type Timestamps } from "./time";

type Props = {
  file: File;
  player: RefObject<HTMLAudioElement | null>;
  range: AudioRange;
  values: Timestamps;
  onChange: (values: Timestamps) => void;
  duration?: number;
  onDuration: (seconds: number) => void;
};

export function AudioSelection({ file, player, range, values, onChange, duration, onDuration }: Props) {
  const { start, end, error, length } = range;
  useEffect(() => {
    const audio = player.current!;
    const url = URL.createObjectURL(file);
    audio.src = url;
    return () => {
      audio.pause();
      URL.revokeObjectURL(url);
    };
  }, [file, player]);

  useEffect(() => {
    const audio = player.current!;
    audio.pause();
    if (error || !duration) return;
    audio.currentTime = start;
    let timer: number | undefined;
    function scheduleStop() {
      window.clearTimeout(timer);
      if (audio.paused || end === undefined) return;
      const remaining = end - audio.currentTime;
      if (remaining <= 0) {
        audio.pause();
        audio.currentTime = start;
      } else {
        timer = window.setTimeout(scheduleStop, Math.min(1000, remaining * 1000 / audio.playbackRate));
      }
    }
    function play() {
      if (audio.currentTime < start || audio.currentTime >= (end ?? audio.duration)) audio.currentTime = start;
      scheduleStop();
    }
    audio.addEventListener("play", play);
    audio.addEventListener("seeked", play);
    audio.addEventListener("ratechange", scheduleStop);
    return () => {
      window.clearTimeout(timer);
      audio.removeEventListener("play", play);
      audio.removeEventListener("seeked", play);
      audio.removeEventListener("ratechange", scheduleStop);
    };
  }, [player, duration, start, end, error]);

  return <>
    <audio controls ref={player} preload="metadata" onLoadedMetadata={e => {
      const value = e.currentTarget.duration;
      if (Number.isFinite(value) && value > 0) onDuration(value);
    }} />
    <div className="row">
      <h2>Audio range</h2>
      <button type="button" className="reset" onClick={() => onChange(fullTrack)}>Full track</button>
    </div>
    <div className="timestamps">
      {(["start", "end"] as const).map(key =>
        <label key={key}>{key === "start" ? "Start" : "End"}
          <input type="text" value={values[key]} aria-invalid={!!error}
            placeholder={key === "start" ? "0:00" : duration ? clock(duration) : "Track end"}
            onChange={e => onChange({ ...values, [key]: e.target.value })} />
        </label>
      )}
    </div>
    {error ? <p role="alert">{error}</p> :
      <p className="hint">MM:SS or seconds {length !== undefined && <output>Duration {clock(length)}</output>}</p>}
  </>;
}
