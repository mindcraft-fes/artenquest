import cairocffi as cairo, math, random, numpy as np
from PIL import Image
R='/home/claude/aq-repo/'
# ---- Schatzkarte: Welt 1 unten, Welt 2 oben, Pfad + Burgen ----
w1=Image.open(R+'map/w1.webp').convert('RGB'); w2=Image.open(R+'map/w2.webp').convert('RGB')
W,H=600,1800; m=Image.new('RGB',(W,H)); m.paste(w2.resize((W,900)),(0,0)); m.paste(w1.resize((W,900)),(0,900))
# Pergament-Ton + Rand
a=np.array(m).astype(np.float32); par=np.array([236,214,168],np.float32)
a=a*0.78+par*0.22
yy,xx=np.mgrid[0:H,0:W]; d=np.minimum(np.minimum(xx,W-1-xx),np.minimum(yy,H-1-yy)); vig=np.clip(d/60,0,1)[...,None]
a=a*(0.55+0.45*vig)+np.array([120,80,40])*(1-vig)*0.45
m=Image.fromarray(np.clip(a,0,255).astype(np.uint8))
m.save('/tmp/_map.png')
s=cairo.ImageSurface.create_from_png('/tmp/_map.png'); c=cairo.Context(s)
pts=[(300,1700),(180,1540),(400,1380),(220,1200),(420,1030),(250,850),(430,680),(240,500),(400,330),(300,150)]
c.set_line_width(10); c.set_source_rgba(0.35,0.2,0.08,0.85); c.set_dash([22,16])
c.move_to(*pts[0])
for i in range(1,len(pts)):
    x0,y0=pts[i-1]; x1,y1=pts[i]; c.curve_to(x0,(y0+y1)/2,x1,(y0+y1)/2,x1,y1)
c.stroke(); c.set_dash([])
# Stationen
for i,(x,y) in enumerate(pts):
    c.set_source_rgba(0.98,0.85,0.4,1); c.arc(x,y,17,0,7); c.fill_preserve(); c.set_source_rgba(0.35,0.2,0.08,1); c.set_line_width(4); c.stroke()
burg=Image.open(R+'map/burg-offen.webp').convert('RGBA').resize((140,138))
s.write_to_png('/tmp/_map2.png'); mm=Image.open('/tmp/_map2.png').convert('RGBA')
for (x,y) in [pts[3],pts[8]]: mm.alpha_composite(burg,(x-70,y-125))
# Kompassrose
cr=Image.new('RGBA',(W,H)); s2=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H); c2=cairo.Context(s2)
cx,cy=500,1600
for k in range(8):
    a_=k*math.pi/4; L=70 if k%2==0 else 40
    c2.move_to(cx,cy); c2.line_to(cx+math.cos(a_+0.18)*18,cy+math.sin(a_+0.18)*18); c2.line_to(cx+math.cos(a_)*L,cy+math.sin(a_)*L); c2.close_path()
    c2.set_source_rgba(0.45,0.25,0.08,0.9 if k%2==0 else 0.6); c2.fill()
c2.arc(cx,cy,10,0,7); c2.set_source_rgba(0.95,0.8,0.35,1); c2.fill()
s2.write_to_png('/tmp/_cr.png'); mm.alpha_composite(Image.open('/tmp/_cr.png'))
mm.convert('RGB').save('/home/claude/bl/o/karte.jpg',quality=88)
# ---- Forscherpass Innenseiten (links Foto, rechts Stempelfelder) ----
PW,PH=700,960
def page(fn,draw):
    s=cairo.ImageSurface(cairo.FORMAT_RGB24,PW,PH); c=cairo.Context(s)
    g=cairo.RadialGradient(PW/2,PH/2,80,PW/2,PH/2,700); g.add_color_stop_rgb(0,0.96,0.92,0.8); g.add_color_stop_rgb(1,0.82,0.72,0.54); c.set_source(g); c.paint()
    random.seed(fn)
    for i in range(160): c.set_source_rgba(0.5,0.35,0.15,random.uniform(0.01,0.035)); c.arc(random.uniform(0,PW),random.uniform(0,PH),random.uniform(3,26),0,7); c.fill()
    # Guilloche-Muster leicht
    c.set_source_rgba(0.3,0.5,0.3,0.12); c.set_line_width(1.2)
    for k in range(24):
        c.new_path()
        for t in range(0,361,4):
            r=PW*0.3+18*math.sin(math.radians(t*6+k*15)); x=PW/2+math.cos(math.radians(t))*r; y=PH/2+math.sin(math.radians(t))*r*1.3
            c.line_to(x,y)
        c.stroke()
    c.set_source_rgb(0.62,0.45,0.15); c.set_line_width(4); c.rectangle(26,26,PW-52,PH-52); c.stroke()
    draw(c); s.write_to_png('/tmp/_p.png'); Image.open('/tmp/_p.png').convert('RGB').save(fn,quality=88)
def left(c):
    c.set_source_rgba(0.2,0.15,0.08,0.85); c.select_font_face('Georgia',0,1); c.set_font_size(46)
    t='FORSCHERPASS'; e=c.text_extents(t); c.move_to(PW/2-e[4]/2,120); c.show_text(t)
    # Fotofeld
    c.set_source_rgba(1,1,1,0.55); c.rectangle(PW/2-170,190,340,400); c.fill()
    c.set_source_rgb(0.62,0.45,0.15); c.set_line_width(8); c.rectangle(PW/2-170,190,340,400); c.stroke()
    c.set_source_rgba(0.4,0.3,0.2,0.35); c.arc(PW/2,330,70,0,7); c.fill(); c.move_to(PW/2-130,560); c.curve_to(PW/2-120,430,PW/2+120,430,PW/2+130,560); c.close_path(); c.fill()
    c.set_source_rgba(0.3,0.2,0.1,0.6); c.set_line_width(3)
    for i,lab in enumerate(['Name','Klasse','Level']):
        y=680+i*80; c.move_to(90,y); c.line_to(PW-90,y); c.stroke(); c.set_font_size(26); c.select_font_face('Georgia',1,0); c.move_to(92,y-12); c.show_text(lab)
def right(c):
    c.set_source_rgba(0.2,0.15,0.08,0.85); c.select_font_face('Georgia',0,1); c.set_font_size(40)
    t='Stempel'; e=c.text_extents(t); c.move_to(PW/2-e[4]/2,110); c.show_text(t)
    c.set_source_rgba(0.4,0.3,0.2,0.3); c.set_line_width(3); c.set_dash([10,8])
    for (x,y) in [(200,300),(500,300),(200,620),(500,620),(350,820)]:
        c.arc(x,y,105 if y<800 else 80,0,7); c.stroke()
    c.set_dash([])
page('/home/claude/bl/o/pass-links.jpg',left); page('/home/claude/bl/o/pass-rechts.jpg',right)
# ---- Stempelmotive (weiss auf transparent, fuer Alpha-Stempel) ----
def stamp(fn,motif):
    S_=512; s=cairo.ImageSurface(cairo.FORMAT_ARGB32,S_,S_); c=cairo.Context(s); c.set_source_rgba(1,1,1,1)
    c.set_line_width(22); c.arc(S_/2,S_/2,220,0,7); c.stroke(); c.set_line_width(8); c.arc(S_/2,S_/2,180,0,7); c.stroke()
    motif(c,S_/2,S_/2); s.write_to_png(fn)
def leaf(c,x,y):
    c.save(); c.translate(x,y); c.rotate(-0.5); c.move_to(0,130)
    c.curve_to(110,60,110,-80,0,-140); c.curve_to(-110,-80,-110,60,0,130); c.fill()
    c.set_source_rgba(0,0,0,0); c.set_operator(cairo.OPERATOR_CLEAR); c.set_line_width(10); c.move_to(0,125); c.line_to(0,-120); c.stroke()
    for k in range(1,5): c.move_to(0,110-k*50); c.line_to(55,70-k*50); c.move_to(0,110-k*50); c.line_to(-55,70-k*50)
    c.set_line_width(7); c.stroke(); c.restore()
def track(c,x,y):
    c.save(); c.translate(x,y+30); c.set_line_width(26); c.set_line_cap(cairo.LINE_CAP_ROUND)
    for a in (-0.5,0,0.5): c.move_to(0,0); c.line_to(math.sin(a)*120,-math.cos(a)*120)
    c.move_to(0,0); c.line_to(0,90); c.stroke(); c.restore()
def bug(c,x,y):
    c.save(); c.translate(x,y+10); c.scale(1,1.25); c.arc(0,0,100,0,7); c.fill(); c.restore()
    c.arc(x,y-115,50,0,7); c.fill()
    c.set_operator(cairo.OPERATOR_CLEAR); c.set_line_width(10); c.move_to(x,y-80); c.line_to(x,y+130); c.stroke()
    for (dx,dy) in [(-50,-20),(50,-20),(-55,60),(55,60)]: c.arc(x+dx,y+dy,20,0,7); c.fill()
    c.set_operator(cairo.OPERATOR_OVER); c.set_line_width(12)
    for sd in (1,-1):
        for k in range(3): c.move_to(x+sd*95,y-20+k*55); c.line_to(x+sd*150,y-40+k*65)
    c.stroke()
stamp('/home/claude/bl/o/stempel-blatt.png',leaf); stamp('/home/claude/bl/o/stempel-spur.png',track); stamp('/home/claude/bl/o/stempel-kaefer.png',bug)
print('ok')
