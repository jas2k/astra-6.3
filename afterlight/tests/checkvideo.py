"""Measure frame-to-frame exposure changes and verify presentation order."""
import numpy as np
from subprocess import Popen,PIPE,check_output
from json import loads
import sys
path=sys.argv[1]
data=loads(check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height,codec_name,pix_fmt,nb_frames,duration,r_frame_rate,codec_tag_string','-of','json',path]))
print(data['streams'][0])
p=Popen(['ffmpeg','-v','error','-xerror','-i',path,'-vf','scale=480:200:flags=area,format=gray','-an','-f','rawvideo','-'],stdout=PIPE)
g=np.frombuffer(p.stdout.read(),np.uint8).reshape((-1,200,480))
assert p.wait()==0
luma=g.mean(axis=(1,2))
d=np.abs(np.diff(g.astype(np.int16),axis=0)).mean(axis=(1,2))
print('decoded',len(g),'range luma',luma.min().round(1),luma.max().round(1),'averaged motion: min/mean/max',d.min().round(2),d.mean().round(2),d.max().round(2))
for a,b in [('delta luma',np.abs(np.diff(luma))),('motion',d)]:
 top=np.argsort(b)[::-1][:12]
 print(a,' '.join('%d=%.1f'%(f,b[f]) for f in top))
for i in range(0,len(g),120):
  print(f'{i//24:2d}s {luma[i:i+120].mean():.1f} (mean exposure), average motion {d[i:i+120].mean():.1f}, lowest: {d[i:i+120].min():.1f}')
