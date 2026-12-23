# ArtenQuest – Musik für die Forscherreise: ruhiger Chill-Elektro-Loop mit Naturgeräuschen (nahtlos)
import numpy as np, scipy.signal as ss, subprocess, sys
SR=44100; BPM=80; BEAT=60/BPM; BARS=16; L=BARS*4*BEAT; N=int(round(L*SR))
rng=np.random.default_rng(7)
mix=np.zeros((2,N))
def mf(m): return 440*2**((m-69)/12)
def add(sig,t0,gain=1.0,pan=0.0):
    i0=int(round(t0*SR))%N; n=len(sig); l=np.sqrt(.5*(1-pan)); r=np.sqrt(.5*(1+pan))
    idx=(np.arange(n)+i0)%N
    np.add.at(mix[0],idx,sig*gain*l); np.add.at(mix[1],idx,sig*gain*r)
def env(n,a,d,sus=0.0,rel=None):
    t=np.arange(n)/SR; e=np.minimum(1,t/max(a,1e-4))
    if rel is None: return e*np.exp(-np.maximum(0,t-a)/d)*(1-sus)+e*sus
    return e
def lp(x,fc):
    b,a=ss.butter(2,fc/(SR/2)); return ss.lfilter(b,a,x)
def bp(x,lo,hi):
    b,a=ss.butter(2,[lo/(SR/2),hi/(SR/2)],'band'); return ss.lfilter(b,a,x)
def hp(x,fc):
    b,a=ss.butter(2,fc/(SR/2),'high'); return ss.lfilter(b,a,x)

# Akkorde (2 Takte je Akkord): Fmaj9 – Am7 – Dm9 – Cmaj7 | Bbmaj7 – Am7 – Gsus – Cmaj9
CH=[[53,57,60,64,67],[57,60,64,67],[50,53,57,60,64],[48,52,55,59],
    [46,50,53,57],[45,48,52,55],[43,48,50,55],[48,52,55,59,62]]
ROOT=[41,45,38,36,34,33,31,36]
bar=4*BEAT
# --- Fläche: weiche Sägezahn-Pads, langsam ein- und ausblendend
for k,ch in enumerate(CH):
    t0=k*2*bar; dur=2*bar+1.6; n=int(dur*SR); t=np.arange(n)/SR
    e=np.minimum(1,t/1.4)*np.minimum(1,np.maximum(0,(dur-t))/1.6)
    for j,m in enumerate(ch):
        f=mf(m); s=np.zeros(n)
        for det in (-0.06,0.0,0.07):
            ph=2*np.pi*f*2**(det/12)*t+rng.uniform(0,6.28)
            for h in range(1,9): s+=np.sin(h*ph)/h*(0.8**h)
        s=lp(s*e,1500)
        add(s,t0,0.018,pan=(j/(len(ch)-1)-.5)*0.8)
# --- Sub-Bass
for k in range(16):
    r=ROOT[k//2]
    for b,dur,v in ((0,1.7*BEAT,1),(2.5,1.2*BEAT,.7)):
        n=int(dur*SR); t=np.arange(n)/SR; e=np.minimum(1,t/.02)*np.exp(-t/(dur*.7))
        add(np.sin(2*np.pi*mf(r)*t)*e+0.35*np.sin(4*np.pi*mf(r)*t)*e,k*bar+b*BEAT,0.09*v)
# --- Beat (ab Takt 2, sanft): Kick, Rimshot, Shaker
def kick():
    n=int(.35*SR); t=np.arange(n)/SR; f=45+80*np.exp(-t/.03); return np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t/.12)
def rim():
    n=int(.12*SR); x=rng.standard_normal(n)*np.exp(-np.arange(n)/SR/.02); return bp(x,1500,3800)+0.4*np.sin(2*np.pi*1750*np.arange(n)/SR)*np.exp(-np.arange(n)/SR/.015)
def shk(v):
    n=int(.07*SR); x=rng.standard_normal(n)*np.exp(-np.arange(n)/SR/.018); return hp(x,6500)*v
K=kick()
for k in range(BARS):
    if k<2: continue
    for b in (0,2.5): add(K,k*bar+b*BEAT,0.17)
    if k>=4:
        for b in (1,3): add(rim(),k*bar+b*BEAT,0.07,pan=.15)
    for e8 in range(8):
        sw=0.06*BEAT if e8%2 else 0
        add(shk(.5 if e8%2 else .3),k*bar+e8*BEAT/2+sw,0.08,pan=-.3)
# --- E-Piano (FM), pentatonisch, mit Echo
SCALE=[60,62,64,67,69,72,74,76,79]
def ep(f,dur):
    n=int(dur*SR); t=np.arange(n)/SR; I=2.2*np.exp(-t/.25)
    s=np.sin(2*np.pi*f*t+I*np.sin(2*np.pi*f*t))*np.exp(-t/.9)*np.minimum(1,t/.004)
    s+=0.15*np.sin(2*np.pi*4*f*t)*np.exp(-t/.08); return s
pat=[(0,0),(1.5,2),(2,4),(3,3),(3.5,1)]
for k in range(BARS):
    ch=CH[k//2]; seq=pat if k%4!=3 else [(0,0),(2,2)]
    for i,(b,dg) in enumerate(seq):
        cand=[m for m in SCALE if any((m-c)%12==0 for c in ch)] or SCALE
        m=cand[(dg+k)%len(cand)]
        if k%8>=4: m+=12 if rng.random()<.3 else 0
        s=ep(mf(m),1.6); tt=k*bar+b*BEAT; pan=rng.uniform(-.4,.4)
        for e,(dl,g) in enumerate(((0,1),(.75*BEAT,.35),(1.5*BEAT,.15))): add(s,tt+dl,0.06*g,pan=pan*(-1)**e)
# --- Natur: Wind (nahtloses Rauschen mit langsamer Welle)
w=rng.standard_normal(N+SR); w=lp(w,500)[SR:]; tt=np.arange(N)/SR
wenv=0.6+0.4*np.sin(2*np.pi*3*tt/L)+0.2*np.sin(2*np.pi*7*tt/L+1)
mix[0]+=w*wenv*0.035; mix[1]+=np.roll(w,4000)*wenv*0.035
# Blätterrauschen
lv=hp(rng.standard_normal(N),2500)*(0.5+0.5*np.sin(2*np.pi*5*tt/L+2))**3
mix[0]+=lv*0.006; mix[1]+=np.roll(lv,9000)*0.006
# Vögel
def chirp(f0,f1,dur,vib=0):
    n=int(dur*SR); t=np.arange(n)/SR; f=np.linspace(f0,f1,n)+vib*np.sin(2*np.pi*35*t)
    return np.sin(2*np.pi*np.cumsum(f)/SR)*np.sin(np.pi*t/dur)**2
def amsel(t0,pan):
    tt=t0
    for _ in range(rng.integers(3,7)):
        a=rng.uniform(1800,3200); s=chirp(a,a*rng.uniform(.8,1.3),rng.uniform(.06,.16),vib=rng.uniform(0,120)); add(s,tt,0.03,pan); tt+=len(s)/SR+rng.uniform(.03,.1)
def meise(t0,pan):
    for i in range(rng.integers(3,6)):
        add(chirp(5200,5000,.09),t0+i*.32,0.016,pan); add(chirp(3600,3400,.11),t0+i*.32+.13,0.016,pan)
def triller(t0,pan):
    for i in range(rng.integers(8,16)): add(chirp(4200+200*np.sin(i),3800,.035),t0+i*.05,0.013,pan)
t=1.0
while t<L-1:
    rng.choice([amsel,meise,triller])(t,rng.uniform(-.8,.8)); t+=rng.uniform(2.5,6)
# Grillen (leise, in Gruppen)
for g in range(int(L/2.2)):
    t0=g*2.2+rng.uniform(0,1); pan=rng.uniform(-.9,.9)
    for p in range(rng.integers(3,6)):
        n=int(.045*SR); tp=np.arange(n)/SR; s=np.sin(2*np.pi*4700*tp)*np.sin(np.pi*tp/.045)*(0.5+0.5*np.sin(2*np.pi*90*tp))
        add(s,t0+p*.075,0.004,pan)
# --- Master: sanfter Hall (Kammfilter, zirkulär), Normalisierung
rv=np.zeros_like(mix)
for d,g in ((0.031,.32),(0.047,.27),(0.071,.22),(0.113,.16)):
    rv+=np.roll(mix,int(d*SR),axis=1)*g
mix=mix+lp(rv,3500)*0.6
mix=np.tanh(mix*1.4)/1.4
rms=np.sqrt(np.mean(mix**2)); target=10**(-16/20)
mix*=target/rms; mix=np.clip(mix,-.97,.97)
pcm=(mix.T*32767).astype(np.int16).tobytes()
p=subprocess.run(['ffmpeg','-y','-v','error','-f','s16le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','128k',sys.argv[1]],input=pcm)
print('Länge',round(L,4),'s',p.returncode)
