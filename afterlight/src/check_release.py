"""Read back the exact delivered files. This is separate from renderer validation."""
from pathlib import Path
import csv
import hashlib
import json
import subprocess as sp
import sys
import zipfile
import os

os.chdir(Path(__file__).resolve().parents[1])
folder = Path("output")
def sha256(p):
    digest=hashlib.sha256()
    with p.open('rb') as file:
        for buf in iter(lambda: file.read(1<<20), b''):
            digest.update(buf)
    return digest.hexdigest()

def validate(p):
    j=json.loads(sp.check_output(["ffprobe","-loglevel","error","-show_streams","-show_format","-of","json",p]))
    v,a=j["streams"]
    assert (int(v["nb_frames"]),v["r_frame_rate"],v["width"],v["height"])==(960,"24/1",3840,1600)
    assert a["channels"]==2 and int(a["sample_rate"])==48000
    assert (v['color_space'],v['color_transfer'],v['color_primaries'])==('bt709','bt709','bt709')
    assert all(abs(float(item["duration"])-40.)<.0001 for item in (v,a,j['format']))
    assert all(abs(float(item['start_time']))<.0001 for item in (v,a))
    if p.suffix=='.mov':
        assert v['codec_tag_string']=='apch' and v['pix_fmt']=='yuv422p10le' and a['codec_name']=='pcm_s24le'
    else:
        assert v['codec_name']=='h264' and a['codec_name']=='aac' and v['pix_fmt']=='yuv420p'
    print(p, v['codec_name'], a['codec_name'], v['nb_frames'], j['format']['duration'])
    # Confirm that timestamps are monotonic in display order, also across the joins.
    pts=sp.check_output(["ffprobe","-v","error","-select_streams","v","-show_entries","packet=pts_time","-of","csv=p=0",p])
    times=sorted(float(line.split(b',')[0]) for line in pts.splitlines() if line)
    assert len(times)==960 and max(abs(t-i/24) for i,t in enumerate(times))<1e-5

with (folder/'samples.csv').open() as f:
    samples=list(csv.DictReader(f))
assert [int(row['start']) for row in samples]==list(range(0,960,24))
assert all(int(row['frames'])==24 for row in samples)
total=sum(int(r['frames'])*int(r['samples']) for r in samples)
print("Temporal samples:",total, "average per frame",total/960)
bundle=folder/'Afterlight-source.zip'
with zipfile.ZipFile(bundle,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
    for pattern in ['src/*.hpp','src/*.cpp','src/*.mm','src/*.metal','src/*.py','assets/*.png','assets/*.wav','assets/*.txt',
                    'Makefile','README.md','output/samples.csv']:
        for path in sorted(Path('.').glob(pattern)):
            info=zipfile.ZipInfo('Afterlight/'+path.as_posix())
            info.date_time=(2026,12,17,0,0,0)
            info.external_attr=0o100644 << 16
            z.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=5)
with zipfile.ZipFile(bundle) as z:
    assert z.testzip() is None
    print(len(z.namelist()),'files in archive')
if '--source-only' in sys.argv:
    sys.exit(0)
validate(folder/'Afterlight-ProRes.mov')
validate(folder/'Afterlight.mp4')
with (folder/'SHA256SUMS.txt').open('w') as f:
    for p in sorted(folder.glob('Afterlight*')):
        print(sha256(p),p.name,sep='  ',file=f)
