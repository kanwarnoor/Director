export type Timestamps = { start: string; end: string };
export const fullTrack: Timestamps = { start: "", end: "" };

function seconds(text: string) {
  const value = text.trim();
  if (!value) return undefined;
  if (!/^\d+(?::[0-5]?\d){0,2}(?:\.\d{1,3})?$/.test(value)) return NaN;
  return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

export function audioRange(input: Timestamps, duration?: number) {
  const start = seconds(input.start) ?? 0;
  const end = seconds(input.end);
  let error = "";
  if (!Number.isFinite(start) || (end !== undefined && !Number.isFinite(end))) {
    error = "Enter seconds, MM:SS or HH:MM:SS, with up to three decimal places.";
  } else if (end !== undefined && end <= start) {
    error = "End must be later than start.";
  } else if (duration !== undefined && (start >= duration || (end ?? 0) > duration + 0.0005)) {
    error = "Keep both timestamps within the track.";
  }
  const until = end ?? duration;
  return { start, end, error, length: until === undefined || error ? undefined : until - start };
}

export type AudioRange = ReturnType<typeof audioRange>;

export function clock(seconds: number) {
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60000);
  const remainder = (ms % 60000 / 1000).toFixed(3).padStart(6, "0").replace(/\.?0+$/, "");
  return minutes + ":" + remainder;
}
