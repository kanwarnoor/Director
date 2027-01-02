use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{
    Emitter,
    ipc::{InvokeBody, Request, Response},
};

static NEXT_RENDER_ID: AtomicU64 = AtomicU64::new(0);

#[derive(Default, Clone, Copy)]
struct AudioRange {
    start: f64,
    end: Option<f64>,
}

impl AudioRange {
    fn duration(self, track: f64) -> Result<f64, String> {
        let end = self.end.unwrap_or(track);
        if !self.start.is_finite()
            || !end.is_finite()
            || self.start < 0.0
            || self.start >= track
            || end <= self.start
            || end > track + 0.0005
        {
            return Err(format!(
                "Choose a valid audio range within the {track:.3} second track."
            ));
        }
        Ok(end.min(track) - self.start)
    }
}

#[tauri::command]
async fn render_video(window: tauri::Window, request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary animation and audio data.".into());
    };
    let clip_size = request
        .headers()
        .get("x-clip-size")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<usize>().ok())
        .filter(|&size| size > 0 && size < bytes.len())
        .ok_or("Choose both an image and an audio file.")?;
    let format = match request
        .headers()
        .get("x-format")
        .and_then(|v| v.to_str().ok())
    {
        Some("h264") => "h264",
        Some("mjpeg") => "mjpeg",
        _ => return Err("Unsupported animation format.".into()),
    };
    let timestamp = |name: &str| {
        request
            .headers()
            .get(name)
            .map(|header| {
                header
                    .to_str()
                    .ok()
                    .and_then(|v| v.parse::<f64>().ok())
                    .ok_or("Invalid audio timestamp.")
            })
            .transpose()
    };
    let range = AudioRange {
        start: timestamp("x-audio-start")?.unwrap_or_default(),
        end: timestamp("x-audio-end")?,
    };
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (clip, audio) = bytes.split_at(clip_size);
        render_video_blocking(clip, format, audio, range, |progress, phase| {
            let _ = window.emit(
                "render-progress",
                serde_json::json!({ "progress": progress, "phase": phase }),
            );
        })
        .map(Response::new)
    })
    .await
    .map_err(|error| format!("Render task failed: {error}"))?
}

fn command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "macos")]
    {
        // Finder launches can omit Homebrew. Keep the user's PATH first.
        let mut path = std::env::var_os("PATH").unwrap_or_else(|| "/usr/bin:/bin".into());
        path.push(":/opt/homebrew/bin:/usr/local/bin");
        cmd.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.args(["-v", "error"]);
    cmd
}

fn probe(audio: &Path) -> Result<(f64, bool), String> {
    let output = command("ffprobe")
        .args([
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=codec_name,duration:format=duration",
            "-of",
            "json",
        ])
        .arg(audio)
        .output()
        .map_err(|e| format!("Could not start ffprobe: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "Could not read audio: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    let info: serde_json::Value =
        serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    let stream = &info["streams"][0];
    let codec = stream["codec_name"]
        .as_str()
        .ok_or("No audio track found.")?;
    let duration = [&stream["duration"], &info["format"]["duration"]]
        .into_iter()
        .filter_map(|value| value.as_str()?.parse::<f64>().ok())
        .find(|time| time.is_finite() && *time > 0.0)
        .ok_or("Could not determine audio duration.")?;
    Ok((duration, codec == "aac"))
}

// WebCodecs supplies an independent Annex B loop. Give it a constant timebase
// before repeating it. Only the JPEG fallback needs a video encoder here.
fn prepare_loop(directory: &Path, format: &str, gpu: bool) -> Result<(), String> {
    let mut cmd = command("ffmpeg");
    cmd.current_dir(directory).args([
        "-nostdin",
        "-y",
        "-f",
        format,
        "-r",
        "30",
        "-i",
        "animation",
        "-an",
    ]);
    if format == "h264" {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args(["-pix_fmt", "yuv420p", "-bf", "0", "-g", "60"]);
        if gpu {
            cmd.args([
                "-c:v",
                "h264_nvenc",
                "-preset",
                "p2",
                "-rc",
                "constqp",
                "-qp",
                "19",
            ]);
        } else {
            cmd.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "19"]);
        }
    }
    let output = cmd
        .arg("clip.mp4")
        .output()
        .map_err(|e| format!("Could not start ffmpeg: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(())
}
fn mux(
    directory: &Path,
    start: f64,
    duration: f64,
    audio_codec: &str,
    report: &impl Fn(u8, &str),
) -> Result<(), String> {
    let phase = match audio_codec {
        "copy" => "Combining video and audio",
        "aac_mf" => "Encoding audio on Windows",
        _ => "Encoding audio",
    };
    report(82, phase);
    let mut cmd = command("ffmpeg");
    cmd.current_dir(directory).args([
        "-nostdin",
        "-y",
        "-stats_period",
        "0.2",
        "-progress",
        "pipe:1",
        "-nostats",
        "-stream_loop",
        "-1",
        "-i",
        "clip.mp4",
    ]);
    // Seek only the audio input. The animation always begins at frame zero.
    if start > 0.0 {
        cmd.arg("-ss").arg(format!("{start:.6}"));
    }
    cmd.args(["-i", "source-audio", "-map", "0:v:0", "-map", "1:a:0", "-t"])
        .arg(format!("{duration:.6}"))
        .args(["-c:v", "copy", "-c:a", audio_codec]);
    if audio_codec != "copy" {
        cmd.args(["-b:a", "192k"]);
    }
    #[cfg(target_os = "macos")]
    if audio_codec == "aac" {
        // FFmpeg 9.1's default AAC coder can stall on trims starting in silence.
        cmd.args(["-aac_coder", "fast"]);
    }
    let mut child = cmd
        .args(["-movflags", "+faststart", "reel.mp4"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start ffmpeg: {e}"))?;
    // Drain diagnostics concurrently so a full error pipe cannot block progress.
    let mut stderr = child.stderr.take().unwrap();
    let errors = std::thread::spawn(move || {
        let mut message = String::new();
        let _ = stderr.read_to_string(&mut message);
        message
    });
    let mut last = 82;
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        if let Some(us) = line
            .strip_prefix("out_time_us=")
            .and_then(|v| v.parse::<u64>().ok())
        {
            let percent = 82 + (14.0 * us as f64 / (duration * 1e6)).min(14.0) as u8;
            if percent > last {
                report(percent, phase);
                last = percent;
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let message = errors.join().unwrap_or_default();
    if !status.success() {
        return Err(format!(
            "FFmpeg could not finish the MP4: {}",
            message.trim()
        ));
    }
    Ok(())
}

fn render_video_blocking(
    animation: &[u8],
    format: &str,
    audio: &[u8],
    range: AudioRange,
    report: impl Fn(u8, &str),
) -> Result<Vec<u8>, String> {
    let id = NEXT_RENDER_ID.fetch_add(1, Ordering::Relaxed);
    let directory =
        std::env::temp_dir().join(format!("director-render-{}-{id}", std::process::id()));
    fs::create_dir(&directory).map_err(|e| format!("Could not create render folder: {e}"))?;
    let animation_path = directory.join("animation");
    let audio_path = directory.join("source-audio");

    let result = (|| {
        report(78, "Reading audio");
        fs::write(&animation_path, animation)
            .map_err(|e| format!("Could not save animation: {e}"))?;
        fs::write(&audio_path, audio).map_err(|e| format!("Could not save audio: {e}"))?;
        let (track_duration, copy_audio) = probe(&audio_path)?;
        let duration = range.duration(track_duration)?;
        if format == "h264" {
            prepare_loop(&directory, format, false)?;
        } else {
            report(79, "Encoding with NVIDIA NVENC");
            if let Err(gpu_error) = prepare_loop(&directory, format, true) {
                report(80, "Using CPU fallback");
                prepare_loop(&directory, format, false)
                    .map_err(|e| format!("NVENC failed: {gpu_error} CPU failed: {e}"))?;
            }
        }
        // Decode trimmed audio to cut between AAC packet boundaries.
        let audio_codec = if range.start > 0.0 || range.end.is_some() {
            "aac"
        } else if copy_audio {
            "copy"
        } else if cfg!(windows) {
            "aac_mf"
        } else {
            "aac"
        };
        if let Err(error) = mux(&directory, range.start, duration, audio_codec, &report) {
            if audio_codec == "aac" {
                return Err(error);
            }
            mux(&directory, range.start, duration, "aac", &report)?;
        }
        report(97, "Preparing download");
        fs::read(directory.join("reel.mp4"))
            .map_err(|e| format!("Could not read rendered video: {e}"))
    })();
    let _ = fs::remove_dir_all(directory);
    result
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![greet, render_video])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests;
