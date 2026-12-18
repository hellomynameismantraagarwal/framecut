"""Resolve a public YouTube video to a local input for the existing renderer."""
import logging
import json
import math
import re
import subprocess
import sys
from urllib.parse import parse_qs, urlsplit

from .media import MediaError, binary, qualities, stream_process


def video_id(source):
    if not source.startswith(("https://", "http://")):
        return None
    try:
        url = urlsplit(source)
        host = (url.hostname or "").removeprefix("www.")
        parts = url.path.strip("/").split("/")
        candidate = ""
        if not url.username and not url.password and url.port is None:
            if host == "youtu.be" and len(parts) == 1:
                candidate = parts[0]
            elif host in ("youtube.com", "m.youtube.com"):
                if parts == ["watch"]:
                    candidate = parse_qs(url.query).get("v", [""])[0]
                elif len(parts) == 2 and parts[0] in ("shorts", "embed"):
                    candidate = parts[1]
        if re.fullmatch(r"[a-zA-Z0-9_-]{11}", candidate):
            return candidate
    except ValueError:
        pass
    raise MediaError("Enter a valid YouTube watch, Shorts, or youtu.be URL.")


def import_failure(message):
    lower = message.lower()
    if "no module named yt_dlp" in lower:
        return "Install the server dependencies with python -m pip install -r requirements.txt."
    if "private" in lower or "sign in" in lower or "sign-in" in lower or "members-only" in lower:
        return "YouTube requires sign-in for this request. Try another public video."
    if "403" in lower or "429" in lower:
        code = "429" if "429" in lower else "403"
        return f"YouTube declined the media request (HTTP {code}). Try another URL or retry later."
    if any(term in lower for term in ("connection", "timed out", "resolve", "certificate", "getaddrinfo")):
        return "The server could not connect to YouTube. Check its internet connection and retry."
    if "unavailable" in lower or "not available" in lower or "removed" in lower:
        return "This YouTube video or its media streams are unavailable. Try another URL."
    return "YouTube did not provide a processable video. Try another URL or update yt-dlp on the server."


FORMAT = ("bv[vcodec^=avc1][filesize<=?480M]+ba[ext=m4a][filesize<=?32M]"
          "/b[filesize<=?512M]/bv[filesize<=?480M]+ba[filesize<=?32M]/bv[filesize<=?512M]")


def command():
    return [
        sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-playlist",
        "--no-cache-dir", "--no-colors",
        "--socket-timeout", "20", "--retries", "1", "--extractor-retries", "1",
        "--abort-on-unavailable-fragments", "--js-runtimes", "node",
        "--match-filter", "!is_live & live_status!=?is_upcoming",
        "--max-filesize", "512M", "--ffmpeg-location", binary("ffmpeg"),
    ]


def inspect(video):
    args = [*command(), "-f", FORMAT, "-J", "--", f"https://www.youtube.com/watch?v={video}"]
    try:
        result = subprocess.run(args, capture_output=True, text=True, encoding="utf-8",
                                errors="replace", timeout=90)
    except subprocess.TimeoutExpired as exc:
        raise MediaError("YouTube took too long to return video details. Retry loading quality options.") from exc
    if result.returncode:
        raise MediaError(import_failure(result.stderr))
    try:
        info = json.loads(result.stdout)
        width, height = int(info["width"]), int(info["height"])
        if min(width, height) <= 0 or info.get("is_live"):
            raise ValueError()
        if int(info.get("rotation") or 0) % 180 == 90:
            width, height = height, width
        return dict(width=width, height=height, qualities=qualities(width, height),
                    duration=info.get("duration"), format_id=info["format_id"])
    except (ValueError, KeyError, TypeError) as exc:
        raise MediaError("YouTube did not provide a playable video with known dimensions.") from exc


def download(video, folder, report, format_id=None):
    path = None
    def update(line):
        nonlocal path
        if line.startswith("FILE "):
            path = folder / line[5:]
        elif line.startswith("TRACK "):
            _, codec, count, total, estimate, rate, eta = line.split()
            size = total if total.isdigit() else estimate
            percent = remaining = None
            if count.isdigit() and size.isdigit() and int(size) > 0:
                percent = min(100, int(100 * int(count) / int(size)))
                if eta.isdigit():
                    remaining = int(eta)
                elif rate != "NA" and float(rate) > 0:
                    remaining = max(0, math.ceil((int(size)-int(count))/float(rate)))
            report("Downloading audio" if codec == "none" else "Downloading video", percent, remaining)
        elif line.startswith("JOIN "):
            report("Preparing media")
    args = [*command(), "-f", format_id or FORMAT, "--no-simulate", "--progress", "--newline",
            "--progress-template", "download:TRACK %(info.vcodec)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s",
            "--progress-template", "postprocess:JOIN %(progress.status)s",
            "--merge-output-format", "mkv", "-o", str(folder / "source.%(ext)s"),
            "--print", "after_move:FILE %(filepath)s", "--", f"https://www.youtube.com/watch?v={video}"]
    code, detail = stream_process(args, update, idle_timeout=True)
    if code:
        reason = import_failure(detail)
        logging.getLogger(__name__).warning("Import of %s failed: %s", video, reason)
        raise MediaError(reason)
    if path and path.parent == folder and path.is_file() and 0 < path.stat().st_size <= 512 * 1024**2:
        return path
    raise MediaError("No complete video was available within the import limit. Try another completed video under 512 MB.")
