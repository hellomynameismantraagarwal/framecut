"""Probe source metadata and build one FFmpeg invocation per export."""
import json
import math
import os
import shutil
import subprocess
import tempfile
import time
from threading import Event, Thread
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class MediaError(ValueError):
    pass


def binary(name):
    override = os.getenv(name.upper() + "_BINARY")
    installed = shutil.which(override or name)
    bundled = ROOT / ".tools" / "node_modules" / f"@{name}-installer" / "win32-x64" / f"{name}.exe"
    if installed:
        return installed
    if not override and bundled.is_file():
        return str(bundled)
    raise MediaError(f"Install FFmpeg and FFprobe, add both to PATH, then restart the server. Missing {name}.")


def run(tool, args, timeout=300):
    try:
        process = subprocess.run([binary(tool), *map(str, args)], capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise MediaError("Processing timed out. Try a shorter clip or a smaller file.") from exc
    if process.returncode:
        import logging
        logging.getLogger(__name__).warning("%s: %s", tool, process.stderr[-1600:].decode(errors="replace"))
        raise MediaError("The media could not be decoded or encoded. Try an H.264 MP4 and check your FFmpeg codecs.")
    return process.stdout


def stream_process(args, on_line, timeout=300, idle_timeout=False):
    """Drain stdout as records arrive and retain a bounded error tail for diagnostics."""
    with tempfile.TemporaryFile() as errors, subprocess.Popen(
        list(map(str, args)), stdout=subprocess.PIPE, stderr=errors,
        text=True, encoding="utf-8", errors="replace",
    ) as process:
        finished = Event()
        timed_out = Event()
        deadline = time.monotonic() + timeout
        def watchdog():
            while not finished.wait(max(0, deadline - time.monotonic())):
                if time.monotonic() >= deadline:
                    timed_out.set()
                    process.kill()
                    return
        guard = Thread(target=watchdog, daemon=True)
        guard.start()
        try:
            for line in process.stdout:
                if idle_timeout:
                    deadline = time.monotonic() + timeout
                on_line(line.rstrip())
            code = process.wait()
            if timed_out.is_set() and idle_timeout:
                raise MediaError("The import stopped responding for five minutes. Check the connection and retry.")
            if timed_out.is_set():
                raise MediaError("Processing timed out. Try again with a shorter video.")
        finally:
            finished.set()
            guard.join()
            if process.poll() is None:
                process.kill()
        errors.seek(max(0, errors.tell() - 4000))
        return code, errors.read().decode(errors="replace")


def qualities(width, height):
    """Use the short edge for landscape and portrait tiers; encoders need even sizes."""
    short_edge = min(width, height)
    tiers = [short_edge, *(n for n in (2160,1440,1080,720,540,480,360,240,144) if n < short_edge)]
    options = []
    for tier in tiers:
        w = max(2, 2 * round(width * tier / short_edge / 2))
        h = max(2, 2 * round(height * tier / short_edge / 2))
        value = f"{w}x{h}"
        if not any(q["value"] == value for q in options):
            options.append(dict(value=value, width=w, height=h, original=not options))
    return options


def probe(path):
    info = json.loads(run("ffprobe", ["-v","error","-protocol_whitelist","file,pipe","-show_streams","-show_format","-of","json",path]))
    video = next((s for s in info["streams"] if s["codec_type"] == "video" and not s.get("disposition",{}).get("attached_pic")), None)
    if not video:
        raise MediaError("Choose a video file. This source has no video track.")
    try:
        duration = float(video.get("duration") or info["format"]["duration"])
        fps = float(Fraction(video.get("avg_frame_rate","0/1"))) or 24
    except (ValueError, KeyError, ZeroDivisionError):
        raise MediaError("This video has unreadable timing information. Re-save it as an MP4.")
    if not math.isfinite(duration) or duration <= 0:
        raise MediaError("The video needs a finite, positive duration.")
    width, height = video["width"], video["height"]
    rotation = next((entry["rotation"] for entry in video.get("side_data_list", []) if "rotation" in entry),
                    video.get("tags", {}).get("rotate", 0))
    if round(float(rotation)) % 180 == 90:
        width, height = height, width
    return dict(duration=duration, fps=fps, width=width, height=height, qualities=qualities(width, height),
                hasAudio=any(s["codec_type"]=="audio" for s in info["streams"]), codec=video["codec_name"])


FORMATS = {"video":{"mp4","webm"}, "audio":{"wav","mp3"}, "frame":{"png","jpeg"},
           "speed":{"mp4"}, "reverse":{"mp4"}}


def validate_options(req):
    if req.quality is not None and req.operation not in ("video", "reverse", "speed"):
        raise MediaError("Quality applies to video outputs only.")
    if req.format not in FORMATS.get(req.operation, set()):
        raise MediaError("Choose a supported output format for this operation.")
    if req.operation != "frame" and not 0 <= req.start < req.end:
        raise MediaError("In must be before Out, and both points must be within the source duration.")
    if req.operation == "frame" and req.at < 0:
        raise MediaError("The frame time must be zero or later.")
    if req.operation == "speed" and req.speed not in (2,4,8):
        raise MediaError("Choose a speed of 2×, 4×, or 8×.")


def validate(req, meta):
    validate_options(req)
    if req.quality is not None and req.quality not in {q["value"] for q in meta["qualities"]}:
        raise MediaError("Choose an available resolution for this source.")
    if req.operation == "frame":
        if not 0 <= req.at < meta["duration"]:
            raise MediaError("The frame time must be inside the video, before its end.")
        return
    if not 0 <= req.start < req.end <= meta["duration"] + 0.000001:
        raise MediaError("In must be before Out, and both points must be within the source duration.")
    if req.operation == "audio" and not meta["hasAudio"]:
        raise MediaError("This source has no audio track. Choose a video output or another source.")
    if req.operation == "reverse" and (req.end-req.start)*meta["width"]*meta["height"]*meta["fps"]*2 > 1000000000:
        raise MediaError("This range is too large to reverse in memory. Use a shorter selection.")


def render(src, dest, req, meta, report=None):
    validate(req, meta)
    if not src.is_file():
        raise MediaError("The source file is unavailable. Restore it and retry, or load the source again.")
    args = ["-hide_banner","-v","error","-nostdin","-y","-progress","pipe:1","-nostats","-protocol_whitelist","file,pipe"]
    if req.operation == "frame":
        at = min(req.at, max(0, meta["duration"] - 1/meta["fps"]))
        args += ["-ss",at,"-i",src,"-map","0:V:0","-frames:v","1"]
    else:
        args += ["-ss",req.start,"-t",req.end-req.start,"-i",src]
        if req.operation == "audio":
            args += ["-map","0:a:0","-vn","-c:a","pcm_s16le" if req.format=="wav" else "libmp3lame"]
        else:
            args += ["-map","0:V:0"]
            filters = [f"trim=duration={req.end-req.start}", "setpts=PTS-STARTPTS"]
            if req.operation == "reverse":
                filters += ["reverse","setpts=PTS-STARTPTS"]
            if req.operation == "speed":
                filters += [f"setpts=PTS/{req.speed}",f"fps={min(60,meta['fps']):.6f}"]
                args += ["-t",(req.end-req.start)/req.speed]
            quality = req.quality or meta["qualities"][0]["value"]
            filters += ["scale=" + quality.replace("x", ":")]
            args += ["-vf",",".join(filters),"-pix_fmt","yuv420p"]
            if (req.operation=="speed" and req.mute is not False) or (req.operation=="reverse" and req.mute):
                args += ["-an"]
            else:
                args += ["-map","0:a:0?","-c:a","libopus" if req.format=="webm" else "aac"]
                if req.operation=="reverse" and meta["hasAudio"]:
                    args += ["-af","areverse,asetpts=PTS-STARTPTS"]
                if req.operation=="speed" and meta["hasAudio"]:
                    args += ["-af",",".join(["atempo=2"] * int(math.log2(req.speed)))]
            if req.format=="webm":
                args += ["-c:v","libvpx-vp9","-deadline","realtime","-cpu-used","6","-b:v","0","-crf","33"]
            else:
                args += ["-c:v","libx264","-preset","veryfast","-crf","18","-movflags","+faststart"]
    duration = (req.end - req.start) / (req.speed if req.operation == "speed" else 1)
    started = time.monotonic()
    def update(line):
        # FFmpeg's out_time_us (out_time_ms in older builds) is measured in microseconds.
        field, _, value = line.partition("=")
        if report and field in ("out_time_us", "out_time_ms") and value.isdigit() and duration > 0 and req.operation != "frame":
            fraction = min(1, int(value) / 1_000_000 / duration)
            if fraction > 0:
                remaining = (time.monotonic() - started) * (1 - fraction) / fraction
                report("Encoding", min(99, int(fraction * 100)), math.ceil(remaining))
    code, detail = stream_process([binary("ffmpeg"), *args, dest], update)
    if code:
        import logging
        logging.getLogger(__name__).warning("Encoding failed: %s", detail[-800:])
        if "No space left on device" in detail:
            raise MediaError("The export disk is full. Free some disk space and retry.")
        if "Unknown encoder" in detail:
            raise MediaError("The selected encoder is missing from FFmpeg. Install a build with the required codec and retry.")
        raise MediaError("FFmpeg could not encode the selection. Check the source, encoders, and free disk space.")
    if not dest.is_file() or not dest.stat().st_size:
        raise MediaError("No frames were produced. Move the timestamp earlier or widen the selection.")

