// ArtenQuest – 3D-Figuren (three.js, lokal unter lib/three)
// mount(host, opt) setzt eine animierte Figur auf eine kleine Bühne.
// opt: {model, anim, once, onTap:true, drag:true, scale, camY, camZ}
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as skClone} from 'three/addons/utils/SkeletonUtils.js';

const cache = {};
function load(url){
  if(!cache[url]) cache[url] = new Promise((ok,bad)=>new GLTFLoader().load(url, gl=>{
    // Figur bleibt auf der Stelle: Hüft-Verschiebung nach vorn/seitlich entfernen
    gl.animations.forEach(cl=>cl.tracks.forEach(t=>{
      if(/Hips\.position$/.test(t.name)){const v=t.values,x0=v[0],z0=v[2];for(let i=0;i<v.length;i+=3){v[i]=x0;v[i+2]=z0}}
    }));
    ok(gl);
  }, undefined, bad));
  return cache[url];
}

export function supported(){
  try{const c=document.createElement('canvas');return !!(window.WebGLRenderingContext&&(c.getContext('webgl2')||c.getContext('webgl')))}catch(e){return false}
}

const TAPS = ['laugh_02','angry_02','afraid'];

export async function mount(host, opt={}){
  const o = Object.assign({model:'3d/wanderer.glb', anim:'swagger', once:null, onTap:true, drag:true, camY:1.05, camZ:3.4, ring:'#ffd766'}, opt);
  const gl = await load(o.model);
  if(!host.isConnected) return null;
  const cv = document.createElement('canvas'); cv.className='f3d';
  host.appendChild(cv);
  const R = new THREE.WebGLRenderer({canvas:cv, antialias:true, alpha:true, powerPreference:'low-power'});
  R.setPixelRatio(Math.min(devicePixelRatio||1, 2));
  R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  const S = new THREE.Scene();
  const C = new THREE.PerspectiveCamera(30, 1, .05, 50);
  // Licht: Himmel/Boden, warme Sonne mit Schatten, kühles Kantenlicht, Fülllicht von vorn
  S.add(new THREE.HemisphereLight(0xe4ecff, 0x40301c, 1.5));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.7); sun.position.set(1.4,3,2.2); sun.castShadow = true;
  sun.shadow.mapSize.set(1024,1024); sun.shadow.radius = 5; Object.assign(sun.shadow.camera,{left:-.8,right:.8,top:1.4,bottom:-.4,near:.5,far:8}); S.add(sun);
  const rim = new THREE.DirectionalLight(0xa8b8ff, 1.9); rim.position.set(-2.2,2.2,-2); S.add(rim);
  const fill = new THREE.DirectionalLight(0xffffff, .55); fill.position.set(0,1,3); S.add(fill);
  // Bühne: Schatten auf unsichtbarem Boden, leuchtender Ring, weicher Lichtkegel
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.9,48), new THREE.ShadowMaterial({opacity:.45}));
  shadow.rotation.x = -Math.PI/2; shadow.receiveShadow = true; S.add(shadow);
  const ringMat = new THREE.MeshBasicMaterial({color:o.ring, transparent:true, opacity:.9});
  const ring = new THREE.Mesh(new THREE.RingGeometry(.46,.5,72), ringMat); ring.rotation.x=-Math.PI/2; ring.position.y=.003; S.add(ring);
  const glowTex = (()=>{const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');const g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,215,102,.55)');g.addColorStop(.55,'rgba(180,140,255,.18)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,128,128);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t})();
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.5), new THREE.MeshBasicMaterial({map:glowTex, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending}));
  glow.rotation.x=-Math.PI/2; glow.position.y=.002; S.add(glow);
  // Funken, die langsam aufsteigen
  const N=26, pg=new THREE.BufferGeometry(), pos=new Float32Array(N*3), sp=[];
  for(let i=0;i<N;i++){const a=Math.random()*6.28,r=.25+Math.random()*.4;pos[i*3]=Math.cos(a)*r;pos[i*3+1]=Math.random()*1.3;pos[i*3+2]=Math.sin(a)*r;sp.push(.08+Math.random()*.12)}
  pg.setAttribute('position', new THREE.BufferAttribute(pos,3));
  const parts = new THREE.Points(pg, new THREE.PointsMaterial({color:0xffe08a, size:.025, transparent:true, opacity:.8, depthWrite:false, blending:THREE.AdditiveBlending}));
  S.add(parts);
  // Figur
  const fig = skClone(gl.scene);
  fig.traverse(m=>{if(m.isMesh){m.castShadow=true;m.frustumCulled=false}});
  const b = new THREE.Box3().setFromObject(fig), h = b.max.y-b.min.y; fig.scale.setScalar(1/h);
  const b2 = new THREE.Box3().setFromObject(fig); fig.position.set(-(b2.min.x+b2.max.x)/2, -b2.min.y, -(b2.min.z+b2.max.z)/2);
  const pivot = new THREE.Group(); pivot.add(fig); S.add(pivot);
  const mixer = new THREE.AnimationMixer(fig), acts = {};
  gl.animations.forEach(cl=>acts[cl.name]=mixer.clipAction(cl));
  let cur=null, base=o.anim;
  function play(n, once){
    const a=acts[n]; if(!a) return;
    a.reset(); a.setLoop(once?THREE.LoopOnce:THREE.LoopRepeat, once?1:Infinity); a.clampWhenFinished=!!once; a.setEffectiveWeight(1).play();
    if(cur&&cur!==a) cur.crossFadeTo(a,.35,false); cur=a;
  }
  mixer.addEventListener('finished', e=>{ if(e.action===cur && !o.stayEnd) play(base) });
  play(o.once||base, !!o.once);
  // Drehen mit dem Finger (nur waagrecht, Seite scrollt weiter)
  let rotY = -.35, vel = 0, drag = null, moved = 0;
  cv.style.touchAction = 'pan-y';
  if(o.drag){
    cv.addEventListener('pointerdown', e=>{drag={x:e.clientX,r:rotY};moved=0;cv.setPointerCapture(e.pointerId)});
    cv.addEventListener('pointermove', e=>{if(!drag)return;const d=e.clientX-drag.x;moved=Math.max(moved,Math.abs(d));const n=drag.r+d*.012;vel=n-rotY;rotY=n});
    const up = e=>{ if(!drag) return; drag=null;
      if(moved<6 && o.onTap){ play(TAPS[(Math.random()*TAPS.length)|0], true); host.dispatchEvent(new CustomEvent('f3dtap',{bubbles:true})) } };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  // Größe
  function size(){ const w=host.clientWidth||200, hh=host.clientHeight||200; R.setSize(w,hh,false);
    C.aspect=w/hh; const tall=w/hh<.85; C.position.set(0, o.camY, tall?o.camZ*1.18:o.camZ); C.lookAt(0,.52,0); C.updateProjectionMatrix() }
  const ro = new ResizeObserver(size); ro.observe(host); size();
  // Nur zeichnen, wenn sichtbar
  let vis = true; const io = new IntersectionObserver(es=>{vis=es[0].isIntersecting}); io.observe(host);
  const clk = new THREE.Clock(); let t=0, dead=false;
  const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  R.setAnimationLoop(()=>{
    const dt=Math.min(clk.getDelta(),.05); if(!vis||document.hidden) return; t+=dt;
    mixer.update(rm?dt*.6:dt);
    if(!drag){ vel*=.92; rotY+=vel; rotY+=(-.35-rotY)*0.006 }
    pivot.rotation.y=rotY;
    ringMat.opacity=.65+.25*Math.sin(t*2.2);
    const p=pg.attributes.position.array; for(let i=0;i<N;i++){p[i*3+1]+=sp[i]*dt; if(p[i*3+1]>1.4)p[i*3+1]=0} pg.attributes.position.needsUpdate=true;
    R.render(S,C);
  });
  host.classList.add('has3d');
  return {
    play:(n,once)=>play(n,once), setBase:n=>{base=n;play(n)},
    dispose(){ if(dead) return; dead=true; R.setAnimationLoop(null); ro.disconnect(); io.disconnect(); mixer.stopAllAction();
      S.traverse(x=>{ if(x.geometry&&x!==fig) x.geometry.dispose?.() }); R.dispose(); R.forceContextLoss?.(); cv.remove(); host.classList.remove('has3d') }
  };
}

// ===== Fliegende Tiere ohne Skelett (seit 6.31, zuerst die Hornisse) =====
// Flügel: Vertex-Attribut _WING (Gewicht, Seite +1/-1), Schlag um die Körperachse (Modell-Y).
// Reaktion auf Klassen der Duell-Karte: lunge = Angriff, hit = Treffer, faint = K.o.
const BUGS = {
  '3d/hornisse.glb': { hinge: { 1: [0.05, 0.08], [-1]: [-0.06, 0.08] }, amp: 0.62, hz: 17, bias: 0, yaw: 2.0, camY: .75, size: 1.15 },
  '3d/tagpfauenauge.glb': { hinge: { 1: [0.03, 0.162], [-1]: [-0.03, 0.162] }, amp: 0.7, hz: 3.2, bias: 0.2, yaw: 0.75, camY: 2.1, size: 1.3, glide: 1 }
};
export async function mountBug(host, opt = {}){
  const o = Object.assign({ model:'3d/hornisse.glb', face:'r', mon:null }, opt);
  const cfg = BUGS[o.model] || BUGS['3d/hornisse.glb'];
  const gl = await load(o.model);
  if(!host.isConnected) return null;
  const cv = document.createElement('canvas'); cv.className='f3d'; host.appendChild(cv);
  const R = new THREE.WebGLRenderer({canvas:cv, antialias:true, alpha:true, powerPreference:'low-power'});
  R.setPixelRatio(Math.min(devicePixelRatio||1, 2)); R.outputColorSpace=THREE.SRGBColorSpace; R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=1.2;
  R.shadowMap.enabled=true; R.shadowMap.type=THREE.PCFSoftShadowMap;
  const S = new THREE.Scene(), C = new THREE.PerspectiveCamera(32,1,.05,50);
  S.add(new THREE.HemisphereLight(0xfff4e0,0x3a2a18,1.7));
  const sun = new THREE.DirectionalLight(0xfff0d0,2.6); sun.position.set(1.2,3,2); sun.castShadow=true; sun.shadow.mapSize.set(512,512); sun.shadow.radius=6;
  Object.assign(sun.shadow.camera,{left:-1,right:1,top:1,bottom:-1,near:.5,far:8}); S.add(sun);
  const rim = new THREE.DirectionalLight(o.face==='r'?0x7fd8ff:0xff8a96,2.2); rim.position.set(-1.5,1.5,-2); S.add(rim);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.6,40), new THREE.ShadowMaterial({opacity:.35})); shadow.rotation.x=-Math.PI/2; shadow.receiveShadow=true; S.add(shadow);
  // Modell klonen (eigene Geometrie, damit die Flügel je Karte unabhängig schlagen)
  const fig = gl.scene.clone(true); let mesh=null;
  fig.traverse(m=>{ if(m.isMesh){ m.geometry=m.geometry.clone(); m.castShadow=true; m.frustumCulled=false; mesh=m; if(m.material){m.material=m.material.clone();m.material.side=THREE.DoubleSide} } });
  const geo = mesh.geometry, P = geo.attributes.position, N = geo.attributes.normal, WA = geo.attributes._wing;
  const base = P.array.slice(), nbase = N ? N.array.slice() : null, idx=[];
  if(WA) for(let i=0;i<WA.count;i++) if(WA.array[i*2]>0) idx.push(i);
  // Ausrichtung: Kopf nach vorn (Blickrichtung), Rücken nach oben, leicht zur Kamera gedreht
  const body = new THREE.Group(); body.add(fig);
  fig.rotation.x = -Math.PI/2;
  const bb = new THREE.Box3().setFromObject(body), size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
  fig.position.sub(ctr);
  const sc = (cfg.size||1.15)/Math.max(size.x,size.y,size.z); body.scale.setScalar(sc);
  const yaw = new THREE.Group(); yaw.add(body); yaw.rotation.y = o.face==='r' ? -cfg.yaw : cfg.yaw;
  const root = new THREE.Group(); root.add(yaw); root.position.y=.55; S.add(root);
  C.position.set(0,cfg.camY||.75,2.35); C.lookAt(0,.5,0);
  // Zustände
  let mode='idle', mt=0, t=0, wingOn=1, dead=false;
  const dir = o.face==='r' ? 1 : -1;
  function act(m){ if(mode==='ko') return; mode=m; mt=0 }
  // Klassen der Duell-Karte beobachten
  let mo=null; function watch(el){ mo&&mo.disconnect(); if(!el) return; mo=new MutationObserver(()=>{
      if(el.classList.contains('faint')) act('ko'); else if(el.classList.contains('lunge')) act('atk'); else if(el.classList.contains('hit')) act('hit') });
    mo.observe(el,{attributes:true,attributeFilter:['class']}) }
  watch(o.mon);
  function flap(a){ if(!idx.length) return; const p=P.array, n=N&&N.array, w=WA.array;
    for(const i of idx){ const wt=w[i*2]*wingOn, sd=w[i*2+1], h=cfg.hinge[sd]; const ang=-sd*a*wt, c=Math.cos(ang), s=Math.sin(ang);
      const x=base[i*3]-h[0], z=base[i*3+2]-h[1]; p[i*3]=h[0]+x*c+z*s; p[i*3+2]=h[1]-x*s+z*c;
      if(n){ const nx=nbase[i*3], nz=nbase[i*3+2]; n[i*3]=nx*c+nz*s; n[i*3+2]=-nx*s+nz*c } }
    P.needsUpdate=true; if(N) N.needsUpdate=true }
  function size_(){ const w=host.clientWidth||160, h=host.clientHeight||160; R.setSize(w,h,false); C.aspect=w/h; C.updateProjectionMatrix() }
  const ro=new ResizeObserver(size_); ro.observe(host); size_();
  const clk=new THREE.Clock(), ease=x=>x<.5?2*x*x:1-Math.pow(-2*x+2,2)/2;
  R.setAnimationLoop(()=>{
    if(!host.isConnected){ api.dispose(); return }
    const dt=Math.min(clk.getDelta(),.05); if(document.hidden) return; t+=dt; mt+=dt;
    let x=0, y=Math.sin(t*2.4)*.05, z=0, rz=Math.sin(t*1.7)*.06, rx=Math.sin(t*2.4+1)*.05, ry=0;
    if(mode==='atk'){ const k=Math.min(mt/.6,1), f=k<.35?ease(k/.35):1-ease((k-.35)/.65); x=dir*f*.34; y-=f*.1; rz+=-dir*f*.35; if(k>=1) mode='idle' }
    else if(mode==='hit'){ const k=Math.min(mt/.55,1); x=-dir*Math.sin(k*Math.PI)*.25; rz+=Math.sin(k*40)*.25*(1-k); ry=Math.sin(k*30)*.3*(1-k); if(k>=1) mode='idle' }
    else if(mode==='ko'){ const k=Math.min(mt/1.2,1); wingOn=Math.max(0,1-k*1.6); y=.05-ease(k)*.5; rz+=dir*ease(k)*2.6; rx+=ease(k)*.6 }
    root.position.set(x,.55+y,z); root.rotation.set(rx,ry,rz);
    shadow.scale.setScalar(1-(root.position.y-.55)*.6); shadow.position.x=x;
    const ph=t*cfg.hz*Math.PI*2*(mode==='atk'?1.6:1); let fa=Math.sin(ph); if(cfg.glide) fa=Math.sign(fa)*Math.pow(Math.abs(fa),.7);
    flap(((cfg.bias||0)+fa*cfg.amp)*(mode==='ko'?wingOn:1));
    R.render(S,C);
  });
  host.classList.add('has3d');
  const api={ play:act, watch,
    dispose(){ if(dead) return; dead=true; R.setAnimationLoop(null); ro.disconnect(); mo&&mo.disconnect(); geo.dispose(); R.dispose(); R.forceContextLoss?.(); cv.remove() } };
  return api;
}
