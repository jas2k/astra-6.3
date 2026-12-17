"""Verify high-resolution output against the independently approved low-res take."""
import numpy as np
from pathlib import Path
import subprocess as sp
import time,os,json,sys
def scan(infile):
    raw=sp.check_output(["ffmpeg","-v","error","-nostdin","-xerror","-threads","2","-i",infile,"-vf","scale=288:120:flags=area,format=gray","-an","-f","rawvideo","-"])
    return np.frombuffer(raw,np.uint8).reshape((-1,120,288))
ref=scan("output/Preview-1440.mp4")
assert len(ref)==960
top=Path("build/production")
logfile=top/"checks.jsonl"
checked=[]
previous=None
for i in range(0,960,24):
    p=top/f"reel-{i:04d}.mov"
    while not p.is_file():
        if "--watch" not in sys.argv: break
        if time.time()-(top/"frames.log").stat().st_mtime>900: raise TimeoutError("Inactive renderer")
        time.sleep(27)
    if not p.is_file(): break
    a=scan(p).astype(np.int16)
    assert a.shape==(24,120,288),a.shape
    errors=np.abs(a-ref[i:i+24])
    tiles=errors.reshape(24,10,12,16,18).mean(axis=(2,4))
    difference=np.abs(np.diff(a,axis=0)).mean(axis=(1,2))
    cut=float(np.abs(a[0]-previous).mean()) if previous is not None else -1
    previous=a[-1]
    stats={"frame":i,"mae":round(float(errors.mean()),3),"max_avg_frame":round(float(errors.mean(axis=(1,2)).max()),3),"max_avg_tile":round(float(tiles.max()),3),"motion_min":round(float(difference.min()),3),"motion_max":round(float(difference.max()),3),"cut":round(cut,3)}
    problem=stats["max_avg_frame"]>8 or stats["max_avg_tile"]>52 or stats["motion_min"]<2.0 or cut>24 or (i>0 and cut<2)
    if problem: print("inspect",stats,flush=True)
    stats["inspect"]=problem
    checked.append(stats)
    with logfile.open("w") as out:
        for record in checked: print(json.dumps(record),file=out)
    if i%120==96: print(f"{i+24}/960 checked",flush=True)
print("Checked",len(checked)*24,"frames",sum(r["inspect"] for r in checked),"flagged takes")
