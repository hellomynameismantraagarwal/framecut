"""Exercise the running API with the bundled demo. Uses standard-library Python and FFmpeg."""
import array
import json
import math
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.media import ROOT, run

BASE = sys.argv[1].rstrip("/") if len(sys.argv)>1 else "http://127.0.0.1:8000"
DEMO = ROOT/"public/demo/alpine-drive.mp4"


def request(path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(BASE+path, data=data, headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=90) as response:
        return json.load(response)


def frame(file, at=0):
    seek = ["-ss", at] if at else []
    return run("ffmpeg",["-v","error",*seek,"-i",file,"-frames:v","1","-vf","format=rgb24,scale=320:180","-pix_fmt","rgb24","-f","rawvideo","pipe:1"])


def rms(a,b):
    assert a and len(a)==len(b)
    return math.sqrt(sum((x-y)**2 for x,y in zip(a,b))/len(a))


def inspect(path):
    return json.loads(run("ffprobe",["-v","error","-show_streams","-show_format","-of","json",path]))


with TemporaryDirectory() as tmp:
    def export(op, fmt, **extra):
        options = dict(source="demo",operation=op,format=fmt,start=3,end=10,at=6.5,speed=4)
        options.update(extra)
        ident = request("/api/exports",options)["id"]
        for _ in range(900):
            job = request("/api/exports/"+ident)
            if job["status"]=="ready":
                path = Path(tmp)/(ident+"."+fmt)
                urllib.request.urlretrieve(BASE+job["url"],path)
                return path,job
            if job["status"]=="failed":
                raise AssertionError(job["error"])
            time.sleep(.2)
        raise AssertionError("Timed out waiting for export")

    for fmt in ("mp4","webm"):
        clip,job = export("video",fmt)
        info = inspect(clip)
        duration = float(info["format"]["duration"])
        assert abs(duration-7) < .07, duration
        print(f"{fmt}: {duration:.3f}s")
        if fmt=="mp4":
            clip_id = job["source"]["id"]
    for speed in (2,4,8):
        clip,_ = export("speed","mp4",speed=speed)
        info = inspect(clip)
        duration = float(info["format"]["duration"])
        assert abs(duration-7/speed)<=1/24+.002 and all(s["codec_type"]!="audio" for s in info["streams"])
        print(f"{speed}x: {duration:.3f}s, muted")
        if speed==4:
            sample = frame(clip,1)
            assert rms(sample,frame(DEMO,7)) < rms(sample,frame(DEMO,4))
    clip,_ = export("speed","mp4",speed=4,mute=False)
    assert any(s["codec_type"]=="audio" for s in inspect(clip)["streams"])
    print("4x audio enabled: audio stream retained")
    for fmt in ("wav","mp3"):
        clip,_ = export("audio",fmt)
        pcm = array.array("h")
        pcm.frombytes(run("ffmpeg",["-v","error","-i",clip,"-ac","1","-ar","8000","-f","s16le","pipe:1"]))
        level = math.sqrt(sum(v*v for v in pcm)/len(pcm))
        assert len(pcm)>=int(6.9*8000) and level>100
        print(f"{fmt}: decoded {len(pcm)/8000:.3f}s of audio, RMS {level:.1f}")
    for fmt in ("png","jpeg"):
        clip,_ = export("frame",fmt)
        sample = frame(clip)
        # Compare with nearby decoded frames to measure temporal alignment.
        scores = {i:rms(sample,frame(DEMO,6.5+i/24-.00001)) for i in range(-3,4)}
        nearest = min(scores,key=scores.get)
        assert abs(nearest)<=1,(fmt,scores)
        print(f"{fmt}: nearest frame offset {nearest:+d} at 6.500s")
    for source in ("demo",clip_id):
        clip,_ = export("reverse","mp4",source=source,start=3 if source=="demo" else 0,end=10 if source=="demo" else 7)
        sample = frame(clip)
        near = rms(sample,frame(DEMO,10-1/24-.00001))
        far = rms(sample,frame(DEMO,3))
        assert near<far/2,(near,far)
        # Compare surrounding end frames to distinguish the exact boundary.
        scores = {i:rms(sample,frame(DEMO,10-i/24-.00001)) for i in range(1,5)}
        assert min(scores,key=scores.get)==1,scores
        print(f"Reverse ({'range' if source=='demo' else 'previous clip'}): first frame matches source frame 239; RMS {near:.2f}")
    try:
        request("/api/exports",dict(source="demo",operation="video",format="mp4",start=10,end=3))
    except urllib.error.HTTPError as err:
        detail=json.load(err)["detail"]
        assert err.code==400 and "before" in detail
        print("Invalid range rejected:",detail)
    else:
        raise AssertionError("Server accepted a reversed range")

