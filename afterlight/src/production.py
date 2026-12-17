#!/usr/bin/env python3
"""Resume-safe scheduling, assembly and validation for the 960-frame shot.
Geometry, shading, shutter integration, optics and the film curve run in Afterlight.
"""
import argparse
import csv
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess as sp
import time

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
FPS, FRAMES = 24, 960
BLOCK = 24
LOG = Path("build/production")
DELIVERY = Path("output")
NAME = "Afterlight"
MASTER = DELIVERY / (NAME + "-ProRes.mov")
VIEW = DELIVERY / (NAME + ".mp4")
AUDIO = Path("assets/drive.wav")
BT709 = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
FF = ["ffmpeg", "-v", "error", "-xerror", "-nostdin", "-n"]
PR_METADATA = "prores_metadata=color_primaries=bt709:color_trc=bt709:colorspace=bt709"

def log(msg):
    s = time.strftime("%Y-%m-%dT%H:%M:%SZ ", time.gmtime()) + msg
    print(s, flush=True)
    with (LOG / "journal.txt").open("a") as out:
        print(s, file=out)

def streams(path):
    raw = sp.check_output(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path])
    return json.loads(raw)["streams"]

def validate(path, count, width, sound=False):
    tracks = streams(path)
    v = tracks[0]
    if (v["width"], v["height"], int(v["nb_frames"]), v["r_frame_rate"]) != (width, width*5//12, count, "24/1"):
        raise ValueError(f"Incorrect render dimensions or frame count for {path}")
    if abs(float(v["duration"]) - count/FPS) > .0001:
        raise ValueError(f"Incorrect video duration for {path}")
    if sound:
        a = tracks[1]
        if a["channels"] != 2 or int(a["sample_rate"]) != 48000 or abs(float(a["duration"])-40) > .0001:
            raise ValueError(f"Incorrect soundtrack format for {path}")
        if v["color_space"] != "bt709" or v["color_primaries"] != "bt709" or v["color_transfer"] != "bt709":
            raise ValueError(f"Incorrect colour metadata for {path}")
    return v

def publish(temp, output, width):
    validate(temp, FRAMES, width, True)
    if output.exists():
        raise FileExistsError(output)
    temp.rename(output)
    log(f"Published {output}, {output.stat().st_size/1e6:.1f} MB")

def encode(source, master, view, width):
    title = ["-metadata", "title=После дождя", "-metadata", "comment=Afterlight / C++ and Metal"]
    if not master.exists():
        temp = master.with_name(master.stem + "-incomplete.mov")
        sp.run(FF + source + ["-i", AUDIO, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-bsf:v", PR_METADATA,
                "-c:a", "pcm_s24le", "-movflags", "+write_colr"] + BT709 + title + [temp], check=True)
        publish(temp, master, width)
    validate(master, FRAMES, width, True)
    if not view.exists():
        temp = view.with_name(view.stem + "-incomplete.mp4")
        sp.run(FF + ["-i", master, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264", "-threads", "6",
                "-preset", "slow", "-crf", "14", "-profile:v", "high", "-pix_fmt", "yuv420p",
                "-vf", "scale=in_color_matrix=bt709:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int",
                "-g", "48", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart+write_colr"]
                + BT709 + title + [temp], check=True)
        publish(temp, view, width)
    validate(view, FRAMES, width, True)
    log("Decoding both masters for stream integrity")
    for filename in [master, view]:
        sp.run(["ffmpeg", "-v", "error", "-xerror", "-i", filename, "-map", "0", "-f", "null", "-"], check=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=int, default=3840)
    parser.add_argument("--samples", type=int, default=256)
    parser.add_argument("--finish-render-utc", type=int, default=0, help="Optional Unix timestamp to allocate samples over remaining frames")
    parser.add_argument("--plan", type=Path, help="Reuse a previous samples.csv")
    parser.add_argument("--test-encode", type=Path, help="Encode a completed 40-second preview")
    args = parser.parse_args()
    LOG.mkdir(parents=True, exist_ok=True)
    DELIVERY.mkdir(exist_ok=True)
    if args.test_encode:
        encode(["-i", args.test_encode], LOG/"proof.mov", LOG/"proof.mp4", args.width)
        return
    log(f"Starting {args.width} px job")
    plan = {}
    if args.plan:
        with args.plan.open() as f:
            for row in csv.DictReader(f):
                plan[int(row["start"])]=int(row["samples"])
    csvfile = LOG/"samples.csv"
    if not csvfile.exists():
        csvfile.write_text("start,frames,samples,seconds\n")
    with csvfile.open() as f:
        previous = {int(r["start"]):r for r in csv.DictReader(f)}
    elapsed_per_sample = []
    clips = []
    for frame in range(0, FRAMES, BLOCK):
        chunk = LOG/f"reel-{frame:04d}.mov"
        clips.append(chunk)
        if chunk.exists():
            validate(chunk, BLOCK, args.width)
            if frame in previous:
                row = previous[frame]
                elapsed_per_sample.append(float(row["seconds"])/(BLOCK*int(row["samples"])))
            continue
        if shutil.disk_usage(".").free < 10*1024**3:
            raise OSError("Low free storage, stopped at a verified checkpoint")
        samples = args.samples
        if args.finish_render_utc and elapsed_per_sample:
            # Adjust only between closed one-second takes. Keep sub-frame
            # integration dense even if the sustained clock speed changes.
            spf = (args.finish_render_utc-time.time()) / (FRAMES-frame)
            recent = elapsed_per_sample[-1]
            mean = statistics.median(elapsed_per_sample[-4:])
            sample_time = .57*recent+.43*mean
            samples = int(round(spf/sample_time/8))*8
            samples = max(80,min(496,samples))
        samples = plan.get(frame, samples)
        temp = LOG/f"working-{frame:04d}-{int(time.time())}.mov"
        start = time.monotonic()
        command = ["./build/afterlight", str(args.width), str(samples), str(frame), str(BLOCK), "1", str(temp), "180"]
        log(f"{frame:04d}–{frame+BLOCK-1:04d}   {samples} samples")
        with (LOG/"frames.log").open("a") as info:
            sp.run(command, stderr=info, check=True)
        validate(temp, BLOCK, args.width)
        temp.rename(chunk)
        seconds = time.monotonic()-start
        elapsed_per_sample.append(seconds/(samples*BLOCK))
        with csvfile.open("a") as f:
            csv.writer(f).writerow([frame,BLOCK,samples,round(seconds,3)])
        log(f"Verified {frame+BLOCK}/{FRAMES} frames, {seconds/BLOCK:.2f} s/frame")
    manifest = LOG/"take.ffconcat"
    manifest.write_text("ffconcat version 1.0\n"+"".join("file '"+c.name+"'\n" for c in clips))
    encode(["-f", "concat", "-safe", "1", "-i", manifest], MASTER, VIEW, args.width)
    shutil.copyfile(csvfile, DELIVERY/"samples.csv")
    log("Finished and verified")

if __name__ == "__main__":
    main()
