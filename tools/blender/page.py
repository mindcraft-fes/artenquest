import cairocffi as cairo, math, random
W,H=1024,1390
s=cairo.ImageSurface(cairo.FORMAT_RGB24,W,H); c=cairo.Context(s)
# Papier mit leichtem Verlauf und Flecken
g=cairo.RadialGradient(W/2,H/2,100,W/2,H/2,900); g.add_color_stop_rgb(0,0.97,0.93,0.82); g.add_color_stop_rgb(1,0.86,0.78,0.6)
c.set_source(g); c.paint()
random.seed(3)
for i in range(400):
    c.set_source_rgba(0.55,0.4,0.2,random.uniform(0.01,0.04)); c.arc(random.uniform(0,W),random.uniform(0,H),random.uniform(2,30),0,7); c.fill()
INK=(0.33,0.2,0.08); GOLD=(0.72,0.52,0.18)
def ink(a=1,w=3): c.set_source_rgba(*INK,a); c.set_line_width(w)
# Rahmen
for m,w,col in [(40,5,GOLD),(56,2,INK)]:
    c.set_source_rgb(*col); c.set_line_width(w); c.rectangle(m,m,W-2*m,H-2*m); c.stroke()
def flourish(x,y,sx,sy):
    c.save(); c.translate(x,y); c.scale(sx,sy); c.set_source_rgb(*GOLD); c.set_line_width(3)
    c.move_to(0,60); c.curve_to(0,20,20,0,60,0); c.stroke()
    c.move_to(10,90); c.curve_to(10,30,30,10,90,10); c.stroke()
    c.arc(22,22,8,0,7); c.fill(); c.restore()
for x,y,sx,sy in [(70,70,1,1),(W-70,70,-1,1),(70,H-70,1,-1),(W-70,H-70,-1,-1)]: flourish(x,y,sx,sy)
def leaf(x,y,L,ang,lobes=4,fill=None):
    c.save(); c.translate(x,y); c.rotate(ang)
    pts=[]
    for side in (1,-1):
        rng=range(0,41) if side==1 else range(40,-1,-1)
        for k in rng:
            t=k/40; w=math.sin(math.pi*t)**0.8*L*0.26*(1+0.45*abs(math.sin(t*math.pi*lobes)))
            pts.append((side*w,-t*L))
    c.move_to(*pts[0])
    for p in pts[1:]: c.line_to(*p)
    c.close_path()
    if fill: c.set_source_rgba(*fill); c.fill_preserve()
    ink(1,2.5); c.stroke()
    ink(0.8,2); c.move_to(0,10); c.line_to(0,-L*0.95); c.stroke()
    for k in range(1,5):
        yy=-L*k/5
        for sd in (1,-1): c.move_to(0,yy); c.line_to(sd*L*0.18,yy-L*0.1)
    ink(0.6,1.5); c.stroke(); c.restore()
def acorn(x,y,r):
    ink(1,2.5); c.save(); c.translate(x,y)
    c.set_source_rgba(0.75,0.55,0.3,0.5); c.move_to(-r,0); c.curve_to(-r,r*1.6,r,r*1.6,r,0); c.close_path(); c.fill_preserve(); ink(1,2.5); c.stroke()
    c.set_source_rgba(0.45,0.3,0.12,0.6); c.arc(0,0,r*1.1,math.pi,2*math.pi); c.close_path(); c.fill_preserve(); ink(1,2.5); c.stroke()
    for i in range(-2,3):
        c.move_to(i*r*0.4-r*0.2,-r*0.25); c.line_to(i*r*0.4+r*0.2,-r*0.75)
    ink(0.6,1.5); c.stroke(); c.move_to(0,-r*1.1); c.line_to(r*0.2,-r*1.5); ink(1,3); c.stroke(); c.restore()
def ladybug(x,y,r,ang):
    c.save(); c.translate(x,y); c.rotate(ang)
    c.set_source_rgba(0.75,0.18,0.1,0.75); c.arc(0,0,r,0,7); c.fill_preserve(); ink(1,2.5); c.stroke()
    c.set_source_rgba(*INK,1); c.arc(0,-r,r*0.5,math.pi,2*math.pi); c.fill()
    ink(1,2); c.move_to(0,-r); c.line_to(0,r); c.stroke()
    for px,py in [(-0.5,-0.2),(0.5,-0.2),(-0.45,0.45),(0.45,0.45),(-0.2,0.15),(0.2,0.15)]:
        c.arc(px*r,py*r,r*0.14,0,7); c.fill()
    for sd in (1,-1):
        for k in range(3): c.move_to(sd*r*0.8,-r*0.3+k*r*0.4); c.line_to(sd*r*1.3,-r*0.4+k*r*0.5)
    ink(1,2); c.stroke(); c.restore()
def feather(x,y,L,ang):
    c.save(); c.translate(x,y); c.rotate(ang)
    c.set_source_rgba(0.6,0.65,0.7,0.35)
    c.move_to(0,0); c.curve_to(-L*0.22,-L*0.3,-L*0.18,-L*0.8,0,-L); c.curve_to(L*0.2,-L*0.8,L*0.22,-L*0.3,0,0); c.fill_preserve(); ink(1,2.5); c.stroke()
    ink(1,2.5); c.move_to(0,L*0.15); c.line_to(0,-L); c.stroke()
    for k in range(1,14):
        yy=-L*k/14
        for sd in (1,-1): c.move_to(0,yy); c.line_to(sd*L*0.16*math.sin(math.pi*k/14),yy-L*0.05)
    ink(0.5,1.2); c.stroke(); c.restore()
def mushroom(x,y,r):
    c.save(); c.translate(x,y)
    c.set_source_rgba(0.93,0.88,0.75,1); c.move_to(-r*0.3,0); c.line_to(-r*0.22,-r*1.1); c.line_to(r*0.22,-r*1.1); c.line_to(r*0.3,0); c.close_path(); c.fill_preserve(); ink(1,2.5); c.stroke()
    c.set_source_rgba(0.75,0.2,0.1,0.75); c.move_to(-r,-r*1.05); c.curve_to(-r,-r*2.2,r,-r*2.2,r,-r*1.05); c.close_path(); c.fill_preserve(); ink(1,2.5); c.stroke()
    c.set_source_rgb(0.97,0.94,0.85)
    for px,py in [(-0.5,-1.4),(0.1,-1.7),(0.55,-1.3),(-0.1,-1.25)]: c.arc(px*r,py*r,r*0.12,0,7); c.fill()
    c.restore()
def butterfly(x,y,r):
    c.save(); c.translate(x,y)
    for sd in (1,-1):
        c.set_source_rgba(0.85,0.45,0.15,0.6)
        c.move_to(0,0); c.curve_to(sd*r*0.6,-r*1.2,sd*r*1.4,-r*0.9,sd*r*1.1,-r*0.1); c.close_path(); c.fill_preserve(); ink(1,2.2); c.stroke()
        c.set_source_rgba(0.6,0.25,0.1,0.6)
        c.move_to(0,0); c.curve_to(sd*r*0.9,r*0.1,sd*r*0.9,r*0.8,sd*r*0.3,r*0.7); c.close_path(); c.fill_preserve(); ink(1,2.2); c.stroke()
        c.set_source_rgba(0.2,0.25,0.5,0.8); c.arc(sd*r*0.75,-r*0.6,r*0.15,0,7); c.fill()
        ink(1,1.8); c.move_to(0,-r*0.3); c.curve_to(sd*r*0.1,-r*0.8,sd*r*0.3,-r*1.0,sd*r*0.4,-r*1.1); c.stroke()
    ink(1,5); c.move_to(0,-r*0.35); c.line_to(0,r*0.5); c.stroke(); c.restore()
leaf(190,330,220,-0.5,fill=(0.45,0.55,0.25,0.35)); leaf(250,350,170,0.25,fill=(0.5,0.6,0.25,0.3)); acorn(150,360,34)
butterfly(W-200,240,70)
feather(W-170,H-170,260,0.55)
mushroom(200,H-150,70); ladybug(330,H-210,30,0.4)
# Ornament unten Mitte
c.set_source_rgb(*GOLD); c.set_line_width(3)
cy=H*0.74
c.move_to(W/2-200,cy); c.line_to(W/2-40,cy); c.move_to(W/2+40,cy); c.line_to(W/2+200,cy); c.stroke()
c.save(); c.translate(W/2,cy); c.rotate(math.pi/4); c.rectangle(-14,-14,28,28); c.fill(); c.restore()
# kleine Fundzeile
c.select_font_face('serif',cairo.FONT_SLANT_ITALIC,cairo.FONT_WEIGHT_NORMAL); c.set_font_size(30); c.set_source_rgba(*INK,0.8)
t='Entdecken · Sammeln · Staunen'; e=c.text_extents(t); c.move_to(W/2-e[4]/2,cy+70); c.show_text(t)
s.write_to_png('/home/claude/bl/seite.png')
