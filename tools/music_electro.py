# Elektronische Loops fuer ArtenQuest (6.26): kein Harfenklang, Synths + Beats, nahtlos loopbar.
import numpy as np, subprocess, sys
from scipy.signal import lfilter, butter, sosfilt
SR = 44100
rng = np.random.default_rng(7)

def note(n):  # MIDI -> Hz
    return 440.0 * 2 ** ((n - 69) / 12)

def env(n, a, d, s, r, hold):
    a, d, r = int(a*SR), int(d*SR), int(r*SR); h = max(0, int(hold*SR) - a - d)
    e = np.concatenate([np.linspace(0, 1, max(a,1)), np.linspace(1, s, max(d,1)), np.full(h, s), np.linspace(s, 0, max(r,1))])
    return e[:n] if len(e) >= n else np.pad(e, (0, n-len(e)))

def saw(f, n, ph=0.0):
    t = np.arange(n)/SR; x = (t*f + ph) % 1.0; return 2*x - 1
def sq(f, n, pw=0.5):
    t = np.arange(n)/SR; return np.where((t*f) % 1.0 < pw, 1.0, -1.0)
def tri(f, n):
    t = np.arange(n)/SR; return 2*np.abs(2*((t*f) % 1.0) - 1) - 1

def lp(x, fc, q=0.707):
    fc = min(max(fc, 40), SR/2.2); sos = butter(2, fc, 'low', fs=SR, output='sos'); return sosfilt(sos, x)
def hp(x, fc):
    sos = butter(2, fc, 'high', fs=SR, output='sos'); return sosfilt(sos, x)
def bp(x, lo, hi):
    sos = butter(2, [lo, hi], 'band', fs=SR, output='sos'); return sosfilt(sos, x)
def sweep_lp(x, f0, f1):
    # zeitvariables Tiefpass (blockweise)
    out = np.zeros_like(x); B = 256; zi = None
    for i in range(0, len(x), B):
        fc = f0 + (f1 - f0) * (i / max(1, len(x)))
        b, a = butter(1, min(max(fc, 50), SR/2.3), 'low', fs=SR)
        seg, zi = lfilter(b, a, x[i:i+B], zi=(zi if zi is not None else np.zeros(1)))
        out[i:i+B] = seg
    return out

# ---------- Instrumente ----------
def kick(len_s=0.45, punch=1.0):
    n = int(len_s*SR); t = np.arange(n)/SR
    f = 45 + 110*np.exp(-t*30); ph = 2*np.pi*np.cumsum(f)/SR
    x = np.sin(ph)*np.exp(-t*7) + punch*0.12*np.exp(-t*160)*rng.uniform(-1,1,n)
    return np.tanh(x*1.6)*0.9
def snare(len_s=0.25):
    n = int(len_s*SR); t = np.arange(n)/SR
    nz = bp(rng.uniform(-1,1,n), 1500, 9000)*np.exp(-t*18)
    tone = np.sin(2*np.pi*190*t)*np.exp(-t*30)*0.5
    return (nz*0.9 + tone)*0.7
def clap(len_s=0.25):
    n = int(len_s*SR); t = np.arange(n)/SR; x = bp(rng.uniform(-1,1,n), 900, 6000)
    e = np.exp(-t*25);
    for d in (0.0, 0.011, 0.022): e += np.where((t>d)&(t<d+0.006), 1.0, 0)*0.6
    return x*e*0.6
def hat(len_s=0.06, open_=False):
    n = int((0.25 if open_ else len_s)*SR); t = np.arange(n)/SR
    return hp(rng.uniform(-1,1,n), 7000)*np.exp(-t*(14 if open_ else 80))*0.22
def bass(f, dur, cut=700, kind='saw'):
    n = int(dur*SR); x = (saw(f, n)*0.6 + sq(f/2, n)*0.4) if kind=='saw' else sq(f, n, 0.3)
    e = env(n, 0.004, 0.08, 0.7, 0.04, dur*0.92)
    fc = cut*(0.5 + 1.5*np.exp(-np.arange(n)/SR*12))
    return sweep_lp(x*e, cut*2, cut*0.6)*0.8
def pluck(f, dur, bright=3000):
    n = int(max(dur, 0.35)*SR); x = saw(f, n)*0.5 + sq(f*2, n, 0.25)*0.25
    e = env(n, 0.002, 0.18, 0.0, 0.05, 0.25)
    return sweep_lp(x*e, bright, 300)*0.6
def pad(freqs, dur, cut=1800):
    n = int(dur*SR); x = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.11):
            x += saw(f*2**(det/12), n, rng.uniform())*0.18
    e = env(n, 0.35, 0.3, 0.8, 0.6, dur)
    return lp(x*e, cut)*0.5
def lead(f, dur, vib=True, pw=0.5):
    n = int(dur*SR); t = np.arange(n)/SR
    fm = f*(1 + (0.006*np.sin(2*np.pi*5.5*t)*np.clip((t-0.12)*6, 0, 1) if vib else 0))
    ph = np.cumsum(fm)/SR; x = np.where(ph % 1 < pw, 1.0, -1.0)*0.5 + (2*(ph % 1)-1)*0.3
    e = env(n, 0.01, 0.1, 0.75, 0.06, dur*0.95)
    return lp(x*e, 3800)*0.45
def chip(f, dur):
    n = int(dur*SR); x = sq(f, n, 0.25); e = env(n, 0.002, 0.05, 0.6, 0.03, dur*0.85); return x*e*0.22
def riser(dur):
    n = int(dur*SR); t = np.arange(n)/SR; nz = rng.uniform(-1,1,n)
    out = np.zeros(n); B = 512
    for i in range(0, n, B):
        fc = 400 + 7000*(i/n)**2; out[i:i+B] = bp(nz[i:i+B], fc*0.7, min(fc*1.3, 20000))
    return out*(t/dur)**2*0.35

# ---------- Mix-Helfer ----------
class Track:
    def __init__(s, bpm, bars):
        s.bpm = bpm; s.beat = 60/bpm; s.bars = bars; s.len = int(bars*4*s.beat*SR)
        s.bus = {k: np.zeros((s.len, 2)) for k in ('drums','bass','music','fx')}
        s.kicks = []
    def put(s, bus, x, at_beat, pan=0.0, gain=1.0):
        i = int(at_beat*s.beat*SR); x = x*gain
        L = np.cos((pan+1)*np.pi/4); R = np.sin((pan+1)*np.pi/4)
        for k in range(len(x)):
            break
        j = i % s.len; n = len(x)
        # Ueberlauf an den Anfang wickeln -> nahtloser Loop
        while n > 0:
            m = min(n, s.len - j); seg = x[len(x)-n:len(x)-n+m]
            s.bus[bus][j:j+m, 0] += seg*L*1.414; s.bus[bus][j:j+m, 1] += seg*R*1.414
            n -= m; j = 0
    def kick(s, b, **k):
        s.kicks.append(b); s.put('drums', kick(**k), b)
    def render(s, name, duck=0.55, master=0.9, rev=0.18):
        # Sidechain-Pumpen von Bass/Musik
        dk = np.ones(s.len); t = np.arange(int(0.25*SR))/SR; shape = 1 - duck*np.exp(-t*14)
        for b in s.kicks:
            i = int(b*s.beat*SR) % s.len; m = min(len(shape), s.len - i); dk[i:i+m] = np.minimum(dk[i:i+m], shape[:m])
        mus = (s.bus['bass'] + s.bus['music'])*dk[:, None]
        # Hall/Delay auf Musik + FX (zyklisch)
        wet = s.bus['music']*1.0 + s.bus['fx']
        d1 = int(s.beat*0.75*SR); d2 = int(s.beat*0.5*SR)
        echo = np.zeros_like(wet); acc = wet.copy()
        for k in range(1, 5):
            echo[:, 0] += np.roll(acc[:, 1], d1*k)*(0.38**k); echo[:, 1] += np.roll(acc[:, 0], d2*k + d1*(k-1))*(0.38**k)
        for ch in (0, 1): echo[:, ch] = lp(echo[:, ch], 4000)
        mix = s.bus['drums'] + mus + s.bus['fx'] + echo*rev
        mix = hp(mix.T, 25).T
        peak = np.max(np.abs(mix)) + 1e-9
        mix = np.tanh(mix/peak*1.25)*master
        wav = f'/home/claude/music/{name}.wav'
        import wave
        with wave.open(wav, 'wb') as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix*32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg','-y','-loglevel','error','-i',wav,'-b:a','128k','-ac','2',f'/home/claude/aq-repo/music/{name}.mp3'], check=True)
        print(name, round(s.len/SR, 4), 's')
        return s.len/SR

def chord(root, kind='m'):
    return [root, root + (3 if kind == 'm' else 4), root + 7]

# ===================== ERKUNDEN: lockerer Synth-Pop, 112 BPM =====================
def erkunden():
    T = Track(112, 16)
    prog = [(57,'m'),(53,''),(48,''),(55,'')]  # Am F C G
    for bar in range(16):
        r, k = prog[bar % 4]; b0 = bar*4
        T.put('music', pad([note(x) for x in chord(r+12, k)], 4*T.beat, 1400 if bar < 8 else 2200), b0, gain=0.55)
        for i in range(8):  # Bass Achtel
            T.put('bass', bass(note(r-12 + (12 if i in (3,7) else 0)), T.beat/2*0.9, 600), b0 + i/2, gain=0.8)
        arp = [0, 7, 12, 3 if k=='m' else 4, 7, 12, 15 if k=='m' else 16, 12]
        if bar >= 4:
            for i in range(16):
                T.put('music', pluck(note(r+24+arp[i % 8]), T.beat/4, 2600), b0 + i/4, pan=(-0.4 if i % 2 else 0.4), gain=0.5)
        for bt in range(4): T.kick(b0+bt, punch=0.6)
        if bar >= 2:
            for bt in (1, 3): T.put('drums', clap(), b0+bt, gain=0.55)
        for i in range(8): T.put('drums', hat(open_=(i % 2 == 1)), b0 + i/2, pan=0.2, gain=0.5 if i % 2 else 0.3)
        if bar >= 8:  # Melodie
            mel = {0:[(0,76,1),(1,74,.5),(1.5,72,.5),(2,69,1.5)],1:[(0,72,1),(1,74,1),(2,72,.5),(2.5,69,1.5)],2:[(0,67,1),(1,72,1),(2,76,1),(3,74,1)],3:[(0,74,1.5),(1.5,72,.5),(2,71,2)]}[bar % 4]
            for (o, n_, d) in mel: T.put('music', lead(note(n_), d*T.beat*0.95), b0+o, gain=0.42)
    return T.render('erkunden', duck=0.45, rev=0.22)

# ===================== ARTENDEX: entspannter Lo-Fi-Elektro, 96 BPM =====================
def artendex():
    T = Track(96, 16)
    prog = [(50,'m'),(55,''),(48,''),(57,'m')]  # Dm G C Am
    for bar in range(16):
        r, k = prog[bar % 4]; b0 = bar*4
        T.put('music', pad([note(x) for x in chord(r+12, k)] + [note(r+22)], 4*T.beat, 1100), b0, gain=0.6)
        T.put('bass', bass(note(r-12), T.beat*1.8, 380), b0, gain=0.9); T.put('bass', bass(note(r-12), T.beat*1.6, 380), b0+2.5, gain=0.7)
        T.kick(b0, punch=0.3); T.kick(b0+2.5, punch=0.3)
        T.put('drums', snare(), b0+1, gain=0.35); T.put('drums', snare(), b0+3, gain=0.35)
        for i in range(8): T.put('drums', hat(), b0 + i/2 + (0.08 if i % 2 else 0), pan=-0.2, gain=0.35)
        bell = [0, 7, 3 if k=='m' else 4, 10, 7, 12]
        for i, o in enumerate([0, 0.75, 1.5, 2, 2.75, 3.5]):
            if bar >= 2: T.put('music', pluck(note(r+24+bell[i]), 0.5, 1800)*0.8 + tri(note(r+36+bell[i]), int(0.5*SR))*env(int(0.5*SR),0.002,0.3,0,0.1,0.3)*0.15, b0+o, pan=0.3*(-1)**i, gain=0.55)
    return T.render('artendex', duck=0.3, rev=0.3)

# ===================== LEVELN: motivierender Chip-Elektro, 120 BPM =====================
def leveln():
    T = Track(120, 16)
    prog = [(60,''),(55,''),(57,'m'),(53,'')]  # C G Am F
    hook = [(0,72,.5),(0.5,76,.5),(1,79,.5),(1.5,84,.5),(2,83,.75),(2.75,79,.25),(3,76,1)]
    for bar in range(16):
        r, k = prog[bar % 4]; b0 = bar*4
        T.put('music', pad([note(x) for x in chord(r, k)], 4*T.beat, 2000), b0, gain=0.4)
        for i in range(8): T.put('bass', bass(note(r-24 + (7 if i % 4 == 3 else 0)), T.beat/2*0.8, 900, 'sq'), b0+i/2, gain=0.7)
        for bt in range(4): T.kick(b0+bt, punch=0.8)
        for bt in (1, 3): T.put('drums', snare(), b0+bt, gain=0.55)
        for i in range(16): T.put('drums', hat(), b0+i/4, pan=0.25, gain=0.25 if i % 2 else 0.4)
        ar = chord(r, k) + [r+12]
        for i in range(16): T.put('music', chip(note(ar[i % 4]+12), T.beat/4), b0+i/4, pan=-0.3, gain=0.8)
        if bar % 8 >= 4:
            for (o, n_, d) in hook: T.put('music', chip(note(n_ + (0 if bar % 4 < 2 else -2 if r == 57 else 0)), d*T.beat)*1.8, b0+o, gain=0.9)
        if bar % 8 == 7: T.put('fx', riser(4*T.beat), b0, gain=0.8)
    return T.render('leveln', duck=0.4, rev=0.15)

# ===================== DUELL: treibender EDM, 140 BPM =====================
def duell():
    T = Track(140, 16)
    prog = [(45,'m'),(45,'m'),(41,''),(43,'')]  # Am Am F G (Bass tief)
    lead_hook = [(0,69,.5),(0.5,72,.5),(1,76,.75),(1.75,74,.25),(2,72,.5),(2.5,69,.5),(3,67,.5),(3.5,69,.5)]
    for bar in range(16):
        r, k = prog[bar % 4]; b0 = bar*4; drop = bar >= 8; build = bar in (6, 7)
        # Bass: rollende 16tel, im Drop mit Filter-Wobble
        for i in range(16):
            if i % 4 == 0 and not drop and bar < 4: continue
            cut = (500 + 1400*abs(np.sin(i*np.pi/4))) if drop else 700
            T.put('bass', bass(note(r-12 + (12 if (i % 8) in (6,) else 0)), T.beat/4*0.85, cut), b0+i/4, gain=0.75 if drop else 0.6)
        if not build or bar == 6:
            for bt in range(4): T.kick(b0+bt, punch=1.0)
        else:
            for bt in range(8): T.kick(b0+bt/2, punch=0.7)  # Snare-Roll-Gefuehl vor dem Drop
        if bar >= 2:
            for bt in (1, 3): T.put('drums', clap()*1.2 + snare()*0.6, b0+bt, gain=0.6)
        for i in range(16): T.put('drums', hat(), b0+i/4, pan=0.3*(-1)**i, gain=0.3 if i % 2 else 0.45)
        if drop: T.put('drums', hat(open_=True), b0+3.5, gain=0.4)
        T.put('music', pad([note(x) for x in chord(r+24, k)], 4*T.beat, 2600 if drop else 1500), b0, gain=0.35)
        if bar >= 4:
            for i in range(16):
                ar = [0, 12, 7, 12, 3 if k=='m' else 4, 12, 7, 15 if k=='m' else 16]
                T.put('music', pluck(note(r+24+ar[i % 8]), T.beat/4, 3500), b0+i/4, pan=0.35*(-1)**i, gain=0.38)
        if drop:
            sh = 0 if k == 'm' else (-4 if r == 41 else -2)
            for (o, n_, d) in lead_hook: T.put('music', lead(note(n_+sh), d*T.beat*0.95, pw=0.35), b0+o, gain=0.55)
        if bar == 7: T.put('fx', riser(4*T.beat), b0, gain=1.0)
        if bar == 15: T.put('fx', riser(4*T.beat)*0.6, b0, gain=0.8)
    return T.render('duell', duck=0.6, rev=0.15)

if __name__ == '__main__':
    out = {}
    for fn in (erkunden, artendex, leveln, duell):
        out[fn.__name__] = fn()
    print(out)
