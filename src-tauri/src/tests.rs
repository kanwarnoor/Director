use super::*;

#[test]
fn validates_timestamps() {
    let length = |start, end| AudioRange { start, end }.duration(60.0);
    assert_eq!(length(0.0, None).unwrap(), 60.0);
    assert_eq!(length(15.25, None).unwrap(), 44.75);
    assert_eq!(length(0.0, Some(4.5)).unwrap(), 4.5);
    assert!(length(-1.0, None).is_err());
    assert!(length(60.0, None).is_err());
    assert!(length(5.0, Some(5.0)).is_err());
    assert!(length(5.0, Some(61.0)).is_err());
    assert!(length(f64::NAN, None).is_err());
}

#[test]
#[ignore = "requires ffmpeg and ffprobe on PATH"]
fn render_animation_with_audio() {
    let dir = std::env::temp_dir().join(format!("director-test-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let generate = |args: &[&str]| {
        assert!(
            command("ffmpeg")
                .current_dir(&dir)
                .args(["-f", "lavfi", "-i"])
                .args(args)
                .status()
                .unwrap()
                .success()
        );
    };
    generate(&[
        "testsrc2=size=1080x1920:rate=30",
        "-frames:v",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-bf",
        "0",
        "turn.h264",
    ]);
    let animation = fs::read(dir.join("turn.h264")).unwrap();
    for (name, duration, codec) in [
        ("sound.m4a", 180.0, "aac"),
        ("sound.wav", 3.45, "pcm_s16le"),
        ("long.wav", 180.0, "pcm_s16le"),
    ] {
        generate(&[&format!("sine=duration={duration}"), "-c:a", codec, name]);
        let audio = fs::read(dir.join(name)).unwrap();
        let start = std::time::Instant::now();
        let video = render_video_blocking(
            &animation,
            "h264",
            &audio,
            AudioRange::default(),
            |pct, phase| eprintln!("{pct}% {phase}"),
        )
        .unwrap();
        eprintln!("{name} rendered in {:?}", start.elapsed());
        let path = dir.join("result.mp4");
        fs::write(&path, video).unwrap();
        let (length, aac) = probe(&path).unwrap();
        assert!(aac && (length - duration).abs() < 0.05);
        let output = command("ffprobe")
            .args([
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height,nb_frames,r_frame_rate,codec_name",
                "-of",
                "json",
            ])
            .arg(&path)
            .output()
            .unwrap();
        let data: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        let stream = &data["streams"][0];
        assert_eq!(stream["width"], 1080);
        assert_eq!(stream["height"], 1920);
        assert_eq!(stream["codec_name"], "h264");
        assert_eq!(stream["r_frame_rate"], "30/1");
        assert_eq!(stream["nb_frames"], (duration * 30.0).ceil().to_string());
        let decoded = command("ffmpeg")
            .arg("-i")
            .arg(&path)
            .args([
                "-an",
                "-vf",
                "select='eq(n,0)+eq(n,15)+eq(n,30)',scale=64:96",
                "-frames:v",
                "3",
                "-fps_mode",
                "passthrough",
                "-pix_fmt",
                "gray",
                "-f",
                "rawvideo",
                "-",
            ])
            .output()
            .unwrap();
        assert!(decoded.status.success());
        let frames: Vec<_> = decoded.stdout.chunks(64 * 96).collect();
        assert_eq!(frames.len(), 3);
        assert_ne!(frames[0], frames[1], "animation froze");
        assert_eq!(frames[0], frames[2], "loop did not restart on time");
    }
    // A silent first second catches a trim that only changes the length.
    generate(&[
        "sine=duration=4",
        "-af",
        "adelay=1000",
        "-c:a",
        "aac",
        "delayed.m4a",
    ]);
    generate(&[
        "testsrc2=size=1920x1080:rate=30",
        "-frames:v",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-bf",
        "0",
        "wide.h264",
    ]);
    let wide = fs::read(dir.join("wide.h264")).unwrap();
    let delayed = fs::read(dir.join("delayed.m4a")).unwrap();
    for (animation, width, height) in [(&wide, 1920, 1080), (&animation, 1080, 1920)] {
        for range in [
            AudioRange::default(),
            AudioRange {
                start: 1.25,
                end: Some(3.75),
            },
            AudioRange {
                start: 1.5,
                end: None,
            },
            AudioRange {
                start: 0.0,
                end: Some(2.5),
            },
        ] {
            let video =
                render_video_blocking(animation, "h264", &delayed, range, |_, _| {}).unwrap();
            let path = dir.join("selection.mp4");
            fs::write(&path, video).unwrap();
            let expected = range.duration(5.0).unwrap();
            assert!((probe(&path).unwrap().0 - expected).abs() < 0.025);
            let info = command("ffprobe")
                .args([
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "stream=width,height,nb_frames",
                    "-of",
                    "json",
                ])
                .arg(&path)
                .output()
                .unwrap();
            let data: serde_json::Value = serde_json::from_slice(&info.stdout).unwrap();
            let video = &data["streams"][0];
            assert_eq!(video["width"], width);
            assert_eq!(video["height"], height);
            assert_eq!(video["nb_frames"], (expected * 30.0).ceil().to_string());
            let pcm = command("ffmpeg")
                .arg("-i")
                .arg(&path)
                .args(["-vn", "-t", "0.25", "-f", "s16le", "-"])
                .output()
                .unwrap();
            assert!(!pcm.stdout.is_empty());
            let audible = pcm
                .stdout
                .as_chunks::<2>()
                .0
                .iter()
                .any(|b| i16::from_le_bytes(*b).unsigned_abs() > 500);
            assert_eq!(audible, range.start > 1.0);
        }
    }
    generate(&[
        "testsrc2=size=1080x1920:rate=30",
        "-frames:v",
        "10",
        "-f",
        "mjpeg",
        "animation",
    ]);
    prepare_loop(&dir, "mjpeg", false).unwrap();
    fs::remove_dir_all(dir).unwrap();
}
