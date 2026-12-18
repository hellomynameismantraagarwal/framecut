"""A single-user, loopback editing server. Each launch owns a temporary workspace."""
import json
import mimetypes
import os
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict

from . import youtube
from .media import ROOT, MediaError, binary, probe, render, run, validate, validate_options

DEMO = ROOT / "public/demo/alpine-drive.mp4"
sources = {}
jobs = {}
youtube_details = {}
import_locks = [Lock() for _ in range(32)]


@asynccontextmanager
async def lifespan(app):
    with TemporaryDirectory(prefix="framecut-") as folder, ThreadPoolExecutor(max_workers=2) as workers:
        app.state.temp = Path(folder)
        app.state.workers = workers
        yield
    jobs.clear()
    sources.clear()
    youtube_details.clear()


app = FastAPI(title="Framecut", lifespan=lifespan)


@app.exception_handler(MediaError)
async def media_error(_, exc):
    return JSONResponse({"detail":str(exc)}, status_code=400)


@app.middleware("http")
async def local_requests(request: Request, call_next):
    # A page from another origin cannot submit a local processing job.
    from urllib.parse import urlparse
    origin = request.headers.get("origin")
    if request.method == "POST" and origin and urlparse(origin).hostname not in ("localhost","127.0.0.1","::1",request.url.hostname):
        return JSONResponse({"detail":"Open Framecut directly to submit this request."},status_code=403)
    return await call_next(request)


def register(key, path, name, preview=None, strip=None, meta=None):
    meta = meta or probe(path)
    public = dict(id=key,name=name,**meta,url=f"/api/sources/{key}/media",
                  strip=strip or "",demo=key=="demo")
    sources[key] = (path, public, preview or path)
    return public


def get_source(key):
    if key=="demo" and key not in sources:
        if not DEMO.is_file():
            raise MediaError("Run python scripts/make_demo.py to generate the offline demo.")
        register(key,DEMO,"alpine-drive.mp4",strip="/demo/filmstrip.jpg")
    if key not in sources:
        raise HTTPException(404,"The source expired. Upload it again.")
    return sources[key]


@app.get("/api/health")
def health():
    binary("ffmpeg")
    binary("ffprobe")
    return {"ready":True}


@app.get("/api/demo")
def demo():
    return get_source("demo")[1]


@app.get("/api/youtube/{video_id}")
def authorized_source(video_id: str):
    if not re.fullmatch(r"[\w-]{11}",video_id,re.ASCII):
        raise MediaError("Invalid YouTube video ID.")
    mapping = Path(os.getenv("FRAMECUT_MEDIA_MAP", ROOT/"media-map.json"))
    if not mapping.is_file():
        return {"source":None}
    try:
        value = json.loads(mapping.read_text(encoding="utf-8-sig")).get(video_id)
        if not value:
            return {"source":None}
        path = (mapping.parent / value).resolve()
    except (ValueError, TypeError, AttributeError):
        raise MediaError("The server's media-map.json needs a video ID to local file mapping.")
    if not path.is_file():
        return {"source": None}
    key = "yt-" + video_id
    return {"source":sources[key][1] if key in sources else register(key,path,path.name)}


@app.get("/api/qualities")
def source_qualities(source: str):
    video = youtube.video_id(source)
    if video:
        key = "yt-" + video
        with import_locks[hash(video) % len(import_locks)]:
            if key in sources or authorized_source(video)["source"]:
                meta = sources[key][1]
            else:
                if video not in youtube_details:
                    youtube_details[video] = youtube.inspect(video)
                meta = youtube_details[video]
    else:
        meta = get_source(source)[1]
    return {key: meta[key] for key in ("qualities", "width", "height", "duration")}


def youtube_source(video, report):
    key = "yt-" + video
    # Exports of the same URL share one completed input but have independent outputs.
    with import_locks[hash(video) % len(import_locks)]:
        if key in sources or authorized_source(video)["source"]:
            return sources[key]
        folder = app.state.temp / key
        folder.mkdir()
        try:
            path = youtube.download(video, folder, report, youtube_details.get(video, {}).get("format_id"))
            register(key, path, f"youtube-{video}{path.suffix}")
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        return sources[key]


@app.post("/api/sources")
def upload(file: UploadFile = File(...)):
    key = uuid4().hex
    folder = app.state.temp / key
    folder.mkdir()
    try:
        name = Path(file.filename or "video").name
        path = folder / ("original"+Path(name).suffix[:12])
        size = 0
        with path.open("wb") as target:
            while block := file.file.read(1024*1024):
                size += len(block)
                if size > 512*1024*1024:
                    raise MediaError("Choose a video under 512 MB.")
                target.write(block)
        meta = probe(path)
        preview = path
        if path.suffix.lower() not in (".mp4",".webm",".m4v") or meta["codec"] not in ("h264","vp8","vp9","av1"):
            preview = folder/"preview.mp4"
            run("ffmpeg",["-v","error","-protocol_whitelist","file,pipe","-i",path,"-map","0:V:0","-map","0:a:0?",
                "-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p","-c:a","aac",preview])
        run("ffmpeg",["-v","error","-i",preview,"-vf",f"fps=12/{meta['duration']}:start_time=0,scale=150:84,tile=12x1","-frames:v","1",folder/"strip.jpg"])
        return register(key,path,name,preview, f"/api/sources/{key}/strip" if (folder/"strip.jpg").exists() else "",meta)
    except Exception:
        shutil.rmtree(folder,ignore_errors=True)
        raise


@app.get("/api/sources/{key}/strip")
def filmstrip(key: str):
    return FileResponse(get_source(key)[0].parent/"strip.jpg")


@app.get("/api/sources/{key}/media")
def media(key: str):
    return FileResponse(get_source(key)[2])


class Export(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    source: str
    operation: str = "video"
    format: str = "mp4"
    start: float = 0
    end: float = 0
    at: float = 0
    speed: int = 4
    mute: bool | None = None
    quality: str | None = None


@app.post("/api/exports",status_code=202)
def export(req: Export):
    binary("ffmpeg")
    validate_options(req)
    video = youtube.video_id(req.source)
    local = None if video else get_source(req.source)
    if local:
        validate(req, local[1])
    key = uuid4().hex
    folder = app.state.temp / key
    folder.mkdir()
    stem = f"youtube-{video}" if video else Path(local[1]["name"]).stem
    filename = f"{stem}-{req.operation}.{req.format}"
    dest = folder / filename
    jobs[key] = dict(id=key,status="queued",operation=req.operation,name=filename,
                     progress=dict(stage="Queued", percent=None, eta=None))
    def report(stage, percent=None, eta=None):
        jobs[key]["progress"] = dict(stage=stage, percent=percent, eta=eta)
    def work():
        try:
            if video:
                jobs[key]["status"] = "importing"
                report("Connecting to YouTube")
                path, meta, _ = youtube_source(video, report)
            else:
                path, meta, _ = local
            jobs[key]["status"] = "processing"
            report("Capturing frame" if req.operation=="frame" else "Encoding")
            render(path,dest,req,meta,report)
            report("Finalizing")
            result = None
            if req.operation in ("video","speed","reverse"):
                result = register(key,dest,filename)
            jobs[key].update(status="ready",url=f"/api/exports/{key}/file",source=result,
                             progress=dict(stage="Ready", percent=100, eta=0))
        except Exception as exc:
            jobs[key].update(status="failed",error=str(exc) if isinstance(exc,MediaError) else "Export failed. Check free disk space and retry.")
    app.state.workers.submit(work)
    return {"id":key}


@app.get("/api/exports/{key}")
def status(key: str):
    if key not in jobs:
        raise HTTPException(404,"Export expired. Run it again.")
    return jobs[key].copy()


@app.get("/api/exports/{key}/file")
def output(key: str, download: bool=False):
    job = status(key)
    if job["status"]!="ready":
        raise HTTPException(409,"Wait for the export to finish.")
    return FileResponse(app.state.temp/key/job["name"],filename=job["name"] if download else None,
                        media_type=mimetypes.guess_type(job["name"])[0])


if (ROOT/"dist/index.html").is_file():
    app.mount("/",StaticFiles(directory=ROOT/"dist",html=True),name="studio")
else:
    app.mount("/demo",StaticFiles(directory=ROOT/"public/demo"),name="demo")

