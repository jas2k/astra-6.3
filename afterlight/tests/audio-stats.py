import numpy as np
import sys
import wave
path = sys.argv[1] if len(sys.argv)>1 else 'assets/drive.wav'
with wave.open(path,'rb') as f:
    print(f.getparams())
    assert (f.getnframes(), f.getframerate(), f.getnchannels(), f.getsampwidth()) == (1920000,48000,2,3)
    v = np.frombuffer(f.readframes(1920000),dtype=np.uint8).reshape((-1,3)).astype(np.int32)
    y = (v[:,0]<<8 | v[:,1]<<16 | v[:,2]<<24).astype(float).reshape(-1,2)/2.**31
rms = lambda x: np.mean(x*x,axis=0)**.5
db = lambda x: 20*np.log10(x)
print('DC',y.mean(0),'peak',db(abs(y).max(0)),'RMS',db(rms(y)))
print('overall correlation',np.corrcoef(y.T)[0,1])
print(' L   R  dBFS per second')
print(np.around(db((np.mean(y.reshape((-1,48000,2))**2,axis=1))**.5),1))
winlen = 24000
window = np.hanning(winlen)
bins = np.fft.rfft(y.reshape((-1,winlen,2))*window[None,:,None],axis=1)*np.sqrt(2/(winlen*(window**2).sum()))
hz = np.fft.rfftfreq(winlen,1/48000.)
for low in [8,16,32,64,128,256,512,1024,2048,4096,8192,16384]:
    z=bins[:,(hz>=low)&(hz<2*low)]
    e=(abs(z)**2).sum(axis=1).mean(axis=0)**.5
    corr=(z[:,:,0]*np.conj(z[:,:,1])).real.sum(axis=1).mean()/np.prod(e)
    print(f'{low:>5}  L{db(e[0]):6.1f}  R{db(e[1]):6.1f}  corr {corr:.3f}')
