"""Regenerate the bundled 24-second, 24 fps camera move and original synth track."""
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.media import ROOT, run

folder = ROOT / "public/demo"
run("ffmpeg", ["-y","-i",folder/"alpine-drive.jpg","-f","lavfi","-i",
    "aevalsrc=0.065*sin(2*PI*110*t)+0.04*sin(2*PI*(220+18*sin(t))*t)+0.03*sin(2*PI*330*t)*cos(2*PI*t):s=44100:d=24",
    "-vf","scale=2600:-1,zoompan=z='1.12+0.12*sin(on/100)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=576:s=1280x720:fps=24,crop=1280:568,setsar=1",
    "-t","24","-c:v","libx264","-preset","veryfast","-crf","23","-pix_fmt","yuv420p","-c:a","aac",
    "-movflags","+faststart",folder/"alpine-drive.mp4"])
run("ffmpeg", ["-y","-i",folder/"alpine-drive.mp4","-vf","fps=1/2,scale=150:67,tile=12x1","-frames:v","1",folder/"filmstrip.jpg"])

