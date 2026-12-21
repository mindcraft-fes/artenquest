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
