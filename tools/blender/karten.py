import cairocffi as cairo, math, random, io
from PIL import Image
R='/home/claude/aq-repo/'
SP=[('Stieleiche','evo/quercus-robur-3.webp','P'),('Kohlmeise','evo/parus-major-3.webp','V'),('Marienkäfer','evo/coccinella-septempunctata-3.webp','I'),
('Erdkröte','evo/bufo-bufo-3.webp','A'),('Pusteblume','evo/taraxacum-officinale-3.webp','P'),('Mosaikjungfer','evo/aeshna-cyanea-2.webp','I'),
('Honigbiene','evo/apis-mellifera-2.webp','I'),('Igel','evo/erinaceus-europaeus-2.webp','M'),('Fliegenpilz','evo/amanita-muscaria-2.webp','F'),
('Gänseblümchen','evo/bellis-perennis-2.webp','P'),('Bergahorn','evo/acer-pseudoplatanus-2.webp','P'),('Brennnessel','evo/urtica-dioica-2.webp','P'),
('Amsel','st/starter-amsel-4.webp','V'),('Grasfrosch','st/starter-grasfrosch-4.webp','A'),('Tagpfauenauge','st/starter-tagpfauenauge-4.webp','I')]
COL={'P':((0.35,0.62,0.25),(0.12,0.35,0.1)),'V':((0.35,0.6,0.85),(0.1,0.25,0.5)),'I':((0.95,0.6,0.2),(0.6,0.25,0.05)),
'A':((0.3,0.7,0.65),(0.08,0.35,0.32)),'M':((0.7,0.5,0.35),(0.35,0.2,0.1)),'F':((0.85,0.3,0.25),(0.45,0.08,0.06))}
W,H=1024,1390
def rr(c,x,y,w,h,r):
    c.new_sub_path(); c.arc(x+w-r,y+r,r,-math.pi/2,0); c.arc(x+w-r,y+h-r,r,0,math.pi/2); c.arc(x+r,y+h-r,r,math.pi/2,math.pi); c.arc(x+r,y+r,r,math.pi,1.5*math.pi); c.close_path()
def img_surface(path,size):
    im=Image.open(R+path).convert('RGBA').resize((size,size),Image.LANCZOS)
    r,g,b,a=im.split(); im=Image.merge('RGBA',(b,g,r,a))  # cairo BGRA
    # premultiply
    import numpy as np
    arr=np.array(im).astype(np.float32); arr[...,:3]*=arr[...,3:4]/255; arr=arr.astype(np.uint8)
    buf=bytearray(arr.tobytes()); return cairo.ImageSurface.create_for_data(buf,cairo.FORMAT_ARGB32,size,size,size*4),buf
def page(cards,seed,fn):
    random.seed(seed)
    s=cairo.ImageSurface(cairo.FORMAT_RGB24,W,H); c=cairo.Context(s)
    g=cairo.RadialGradient(W/2,H/2,100,W/2,H/2,950); g.add_color_stop_rgb(0,0.95,0.9,0.78); g.add_color_stop_rgb(1,0.8,0.7,0.52); c.set_source(g); c.paint()
    for i in range(350):
        c.set_source_rgba(0.5,0.35,0.15,random.uniform(0.01,0.04)); c.arc(random.uniform(0,W),random.uniform(0,H),random.uniform(2,30),0,7); c.fill()
    c.set_source_rgb(0.62,0.45,0.15); c.set_line_width(4); c.rectangle(34,34,W-68,H-68); c.stroke()
    cw,ch=420,600; xs=[62,W-62-cw]; ys=[70,H-70-ch]
    # 2x2 Karten (groesser)
    k=0
    for yi in range(2):
        for xi in range(2):
            x=xs[xi]+random.uniform(-6,6); y=ys[yi]+random.uniform(-6,6); ang=random.uniform(-0.025,0.025)
            c.save(); c.translate(x+cw/2,y+ch/2); c.rotate(ang); c.translate(-cw/2,-ch/2)
            # Fotoecken / Schatten
            c.set_source_rgba(0,0,0,0.25); rr(c,8,10,cw,ch,26); c.fill()
            item=cards[k]; k+=1
            if item is None:
                c.set_source_rgba(0.45,0.35,0.2,0.18); rr(c,0,0,cw,ch,26); c.fill()
                c.set_source_rgba(0.45,0.35,0.2,0.6); c.set_line_width(4); c.set_dash([16,12]); rr(c,6,6,cw-12,ch-12,22); c.stroke(); c.set_dash([])
                c.select_font_face('serif',0,1); c.set_font_size(200); e=c.text_extents('?'); c.move_to(cw/2-e[4]/2-e[0],ch/2+e[3]/2); c.set_source_rgba(0.45,0.35,0.2,0.45); c.show_text('?')
                c.restore(); continue
            name,path,grp=item; light,dark=COL[grp]
            gr=cairo.LinearGradient(0,0,0,ch); gr.add_color_stop_rgb(0,*light); gr.add_color_stop_rgb(1,*dark)
            rr(c,0,0,cw,ch,26); c.set_source(gr); c.fill()
            # Goldrand
            c.set_source_rgb(0.95,0.75,0.3); c.set_line_width(12); rr(c,6,6,cw-12,ch-12,22); c.stroke()
            c.set_source_rgb(0.55,0.38,0.1); c.set_line_width(3); rr(c,14,14,cw-28,ch-28,16); c.stroke()
            # Bildfenster
            rg=cairo.RadialGradient(cw/2,230,20,cw/2,230,220); rg.add_color_stop_rgba(0,1,1,0.9,0.9); rg.add_color_stop_rgba(1,1,1,1,0.15)
            rr(c,34,40,cw-68,380,18); c.set_source(rg); c.fill()
            im,buf=img_surface(path,340); c.set_source_surface(im,cw/2-170,55); c.paint()
            # Namensbanner
            c.set_source_rgba(0.12,0.08,0.03,0.75); rr(c,30,440,cw-60,90,14); c.fill()
            c.select_font_face('Georgia',0,1); fs=46
            while True:
                c.set_font_size(fs); e=c.text_extents(name)
                if e[4]<cw-90 or fs<24: break
                fs-=2
            c.set_source_rgb(1,0.9,0.6); c.move_to(cw/2-e[4]/2-e[0],485+e[3]/2-4); c.show_text(name)
            # Sterne
            n=random.randint(1,3)
            for i in range(n):
                cx=cw/2+(i-(n-1)/2)*40; cy=562
                c.move_to(cx,cy-16)
                for j in range(1,10): a=-math.pi/2+j*math.pi/5; rr_=16 if j%2==0 else 7; c.line_to(cx+rr_*math.cos(a),cy+rr_*math.sin(a))
                c.close_path(); c.set_source_rgb(1,0.85,0.3); c.fill_preserve(); c.set_source_rgb(0.5,0.3,0.05); c.set_line_width(2); c.stroke()
            c.restore()
    s.write_to_png('/tmp/_p.png'); Image.open('/tmp/_p.png').convert('RGB').save(fn,quality=86)
P=SP
page([P[0],P[1],P[2],P[3]],1,'/home/claude/bl/k/karten1.jpg')
page([P[4],P[5],P[6],P[7]],2,'/home/claude/bl/k/karten2.jpg')
page([P[8],P[9],P[10],P[11]],3,'/home/claude/bl/k/karten3.jpg')
page([P[12],P[13],P[14],None],4,'/home/claude/bl/k/karten4.jpg')
page([P[7],None,P[1],None],5,'/home/claude/bl/k/karten5.jpg')
print('ok')
