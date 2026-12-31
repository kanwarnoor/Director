import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createScene, defaults, formats, fps, type Format } from "./scene";
import { encodeLoop } from "./encode";
import { Preview } from "./Preview";
import { AudioSelection } from "./AudioSelection";
import { audioRange, fullTrack } from "./time";
const sliders = [
  ["seconds", "Rotation", 3, 20, " s"],
  ["size", "Disc size", 35, 92, "%"],
  ["blur", "Background blur", 0, 20, " px"],
  ["shade", "Dimming", 0, 80, "%"],
] as const;

export default function Home() {
  const [image, setImage] = useState<File>();
  const [bitmap, setBitmap] = useState<ImageBitmap>();
  const [audio, setAudio] = useState<File>();
  const [design, setDesign] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ progress: 0, phase: "" });
  const [error, setError] = useState("");
  const player = useRef<HTMLAudioElement>(null);
  const [mode, setMode] = useState<Format>("reel");
  const [timestamps, setTimestamps] = useState(fullTrack);
  const [duration, setDuration] = useState<number>();
  const range = audioRange(timestamps, duration);
  const { width, height } = formats[mode];
  const scene = useMemo(() => bitmap && createScene(bitmap, design, mode), [bitmap, design, mode]);

  useEffect(() => {
    if (!image) return;
    let disposed = false;
    let resource: ImageBitmap | undefined;
    createImageBitmap(image).then(value => {
      if (disposed) return value.close();
      resource = value;
      setBitmap(value);
    }).catch(() => { if (!disposed) setError("Could not open this artwork. Try a PNG or JPEG."); });
    return () => { disposed = true; resource?.close(); };
  }, [image]);

  function report(progress: number, phase: string) {
    setStatus({ progress, phase });
  }

  async function renderVideo() {
    if (!scene || !audio || !!range.error || busy) return;
    setBusy(true);
    report(1, "Preparing animation");
    setError("");
    let unlisten: UnlistenFn | undefined;
    try {
      unlisten = await listen<typeof status>("render-progress", ({ payload }) => setStatus(payload));
      const { clip, format } = await encodeLoop(scene, report);
      const media = await new Blob([clip, audio]).arrayBuffer();
      const video = await invoke<ArrayBuffer>("render_video", media, {
        headers: {
          "x-clip-size": String(clip.size), "x-format": format,
          "x-audio-start": String(range.start),
          ...(range.end === undefined ? {} : { "x-audio-end": String(range.end) }),
        },
      });
      const url = URL.createObjectURL(new Blob([video], { type: "video/mp4" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = mode + ".mp4";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      report(100, "Download started");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      report(0, "");
    } finally {
      unlisten?.();
      setBusy(false);
    }
  }

  return (
    <main>
      <header><h1><img src="/director.svg" alt="" width="36" height="36" />Director</h1><span>{width} × {height}　 /　 {fps} FPS</span></header>
      <div className="studio">
        <div className={"stage " + mode} style={{ aspectRatio: width + "/" + height }}>
          {scene ? <Preview scene={scene} player={player} range={range} /> :
            <div className="placeholder"><div className="record" /><p>Add artwork to preview</p></div>}
        </div>
        <section>
          <fieldset disabled={busy} onChange={() => { setError(""); report(0, ""); }}>
            <legend>Video format</legend>
            <div className="formats">
              {(Object.keys(formats) as Format[]).map(key =>
                <label key={key}>
                  <input type="radio" name="format" checked={mode === key} onChange={() => setMode(key)} />
                  {formats[key].label} <span>{formats[key].ratio}</span>
                </label>
              )}
            </div>
            <label className="picker">
              <input type="file" accept="image/*" onChange={e => {
                const file = e.target.files?.[0];
                if (file) { setBitmap(undefined); setImage(file); }
              }} />
              <b>Artwork</b><span>{image?.name ?? "Choose image"}</span><strong>＋</strong>
            </label>
            <label className="picker">
              <input type="file" accept="audio/*" onChange={e => {
                const file = e.target.files?.[0];
                if (file) { setAudio(file); setTimestamps(fullTrack); setDuration(undefined); }
              }} />
              <b>Track</b><span>{audio?.name ?? "Choose audio"}</span><strong>＋</strong>
            </label>
            {audio && <AudioSelection file={audio} player={player} range={range} values={timestamps}
              duration={duration} onDuration={setDuration} onChange={values => {
                setTimestamps(values); report(0, ""); setError("");
              }} />}
            <div className="row"><h2>Disc styling</h2>
              <button className="reset" onClick={() => {setDesign(defaults); report(0, "");}}>Reset</button>
            </div>
            {sliders.map(([key, title, min, max, unit]) =>
              <label className="slider" key={key}>
                {title}
                <input type="range" min={min} max={max} value={design[key]}
                  onChange={e => setDesign({ ...design, [key]: e.target.valueAsNumber })} />
                <output>{design[key]}{unit}</output>
              </label>
            )}
            <label className="row finish">Reflective finish
              <input type="checkbox" checked={design.shine}
                onChange={e => setDesign({ ...design, shine: e.target.checked })} />
            </label>
          </fieldset>
          <button className="export" disabled={!scene || !audio || !!range.error || busy} onClick={renderVideo}>
            {busy ? status.phase + " · " + status.progress + "%" : "Export MP4　↓"}
          </button>
          {busy && <progress aria-label="Render progress" value={status.progress} max={100} />}
          {!busy && status.phase && <p role="status">{status.phase}</p>}
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    </main>
  );
}

