# Framecut

A local video clipping workspace built with React, TypeScript, FastAPI, and FFmpeg. The bundled **Alpine Drive** demo is a 24-second, 24 fps camera move with an original synthesized audio track. After installation, the demo, editor, and exports work offline.

## Start the app

Use Python 3.12, Node.js 22 or later with npm, and FFmpeg plus FFprobe on PATH. Install a full FFmpeg build with H.264, VP9, AAC, Opus, and MP3 encoding support. Run the commands from this project directory.

**Windows · PowerShell**

```powershell
# If needed, install FFmpeg, then open a new terminal.
winget install --id Gyan.FFmpeg -e

py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

**Ubuntu**

```bash
sudo apt update
sudo apt install ffmpeg python3-venv
# Check that a recent Node.js and npm are available.
node --version
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npm run build
.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

Open [Framecut on localhost](http://127.0.0.1:8000). FastAPI serves the built frontend and the processing API from one port. On the prepared Windows workstation, the virtual environment, build, and project-local FFmpeg tools are already installed. The final Windows command starts a new session. Stop the server with Ctrl+C.

For frontend development, keep FastAPI running and use `npm run dev` in another terminal. Vite forwards `/api` to port 8000. Restart FastAPI after building the frontend for the first time.

## A three-minute live demo

1. Open the editor. The demo starts with **In 00:03.000** and **Out 00:10.000**. Click **Preview selection** and watch playback stop at Out.
2. Drag a blue handle, then type the original time to restore the seven-second selection. Click the filmstrip to seek. Each timestamp field has a button that sets it from the playhead. The **I** and **O** keys do the same while focus is outside a control.
3. Choose **Video clip**, **MP4**, and a resolution under **Quality**. Click **Export video clip**. The export panel shows progress, then **Download** and **Preview**. Open **Preview → Reverse this clip** to use the exported file as the next input.
4. Choose **Time-lapse → 4×**. The estimate is **1.750 seconds**. Audio starts muted. Clear the checkbox to include sped-up audio.
5. Export an **MP3** or **WAV** from the same range. For a still, choose **Screenshot → Typed timestamp**, enter **00:06.500**, and export a PNG or JPEG.
6. Change In to **00:12.000** while Out is **00:10.000**. The editor explains the reversed range and disables the clip export. Restore In to continue. **Exports** opens completed results from this browser session.

## YouTube and local files

Paste a watch, Shorts, or youtu.be URL into the link field and press Enter. The official YouTube player supplies preview, seeking, and playhead position. Type **In** and **Out** or drag the timeline handles. Select a quality and click **Export video clip** to download an MP4. The panel keeps the download and preview actions available. [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)

For the college demo, use Blender Foundation’s *Big Buck Bunny*. Enter **01:05** and **01:12** for a seven-second clip. The film is available under the Creative Commons Attribution license. [Video for the demo](https://www.youtube.com/watch?v=YE7VzlLtp-4) · [Project credits and license](https://peach.blender.org/about/)

If the embedded player stalls or reports an error, **Preview imported range** plays those same timestamps in a local preview. Close it and click **Export video clip** to download. You can also export directly from the typed timestamps.

On export, FastAPI validates the URL, then runs yt-dlp for the canonical YouTube video ID. It imports a public media stream into the server’s temporary workspace, merges separate video and audio tracks when needed, and uses FFprobe to validate the requested range against the actual media. FFmpeg processes that source for video, audio, frame, time-lapse, or reverse output. Later exports of the same URL reuse the completed import for this server session. An optional existing `media-map.json` entry can still provide a matching original.

Use videos you have permission to process. Import requires a network connection from the server, the Python dependencies in `requirements.txt`, and Node.js 22+ on PATH. Private videos, ongoing livestreams, or streams declined by YouTube can produce an import error. **Try another URL** focuses the URL field. To update the importer in the project environment, run `python -m pip install --upgrade "yt-dlp[default]"`. [yt-dlp runtime setup](https://github.com/yt-dlp/yt-dlp/wiki/EJS)

**Upload video** remains an independent local editing option on the starting screen. To return there from a YouTube source, use **Load offline demo** next to the source name.

## How the editor works

- **Timeline.** React stores both timestamp strings and parses them into seconds. Handles, keyboard nudges, typed edits, and playhead buttons update those same fields. Invalid text stays visible for correction. The preview player seeks to In and pauses at Out. Local playback uses the HTML video clock. Embedded playback uses YouTube's clock and supports keyframe-based seeking.
- **Quality.** The server reads the selected YouTube stream's dimensions or probes the uploaded file. It offers the imported resolution and smaller sizes, accounting for display rotation. FFmpeg scales video clips, time-lapses, and reversed clips to the validated dimensions and preserves the display aspect ratio. Audio and screenshot exports use their own settings.
- **Export progress.** Each request to `POST /api/exports` creates a job and temporary output directory. The editor polls the job for its current stage. Download percentages use transferred bytes and known or estimated transfer sizes. Encoding uses FFmpeg’s output timestamp divided by the expected clip duration, including speed changes. Time estimates refer to the current stage. **Retry export** resubmits the failed request with its original source, timestamps, and settings.
- **Media processing.** FFprobe supplies duration, frame rate, dimensions, and stream metadata. Video clips seek and re-encode the range as H.264/AAC or VP9/Opus. Audio exports select the audio stream and encode MP3 or PCM WAV. Screenshots seek to the requested time and encode one frame. Time-lapse divides frame timestamps by the speed factor and resamples to the output frame rate. Reverse buffers the selected frames, applies `reverse`, and uses `areverse` when audio is enabled. A completed video can become the input for a later job.
- **Lifetime.** Uploads and outputs are private to this local server session. Normal shutdown removes its temporary directory. Download anything you want to keep. The browser's export list lasts until refresh. Keep the server bound to loopback for this single-user demo.

## Verify and troubleshoot

With the server running, use `.\.venv\Scripts\python.exe scripts\verify.py` on Windows or `.venv/bin/python scripts/verify.py` on Ubuntu. The verifier submits real jobs, probes durations, decodes audio samples, compares screenshot pixels against neighboring source frames, and compares the first reversed frame with the final frame in the selection. It also checks a reverse of a previous export and a rejected range.

- **Missing tools.** Run `ffmpeg -version` and `ffprobe -version`. If needed, set `FFMPEG_BINARY` and `FFPROBE_BINARY` to their executable paths before starting FastAPI. The prepared Windows workspace also supports binaries under `.tools/node_modules`.
- **Unsupported file.** Try an H.264 MP4 with AAC audio. The upload limit is 512 MB. A silent source still supports video and screenshot operations. The editor explains why audio extraction is unavailable.
- **Failed export.** Read the error in the workspace. Check free space, installed encoders, and server logs. Reverse buffers decoded frames, so a large selection may require a shorter range. FFmpeg encoding has a five-minute timeout. A YouTube import can continue while data is arriving and times out after five minutes of inactivity.
- **Regenerate the demo.** Run `python scripts/make_demo.py` using the virtual environment, then rebuild the frontend. The script animates the bundled photograph and synthesizes the audio with FFmpeg.

The demo still is in [public/demo/alpine-drive.jpg](public/demo/alpine-drive.jpg). It was created with the built-in image generator. The generation prompt is recorded in [public/demo/artwork.txt](public/demo/artwork.txt).

