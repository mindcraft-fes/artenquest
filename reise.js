// ArtenQuest – Forscherreise (Prototyp „Wiese“)
// Spielwelt mit 3D-Wanderer, hohem Gras, Begegnungen (Lernen oder Duell), Ranger und Naturschutzstation.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as skClone} from 'three/addons/utils/SkeletonUtils.js';
import {SPD} from './reise-daten.js';
import {mountBug} from './fig3d.js';

const PROXY='https://artenquest.florin-28a.workers.dev';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rnd=(a,b)=>a+Math.random()*(b-a), pick=a=>a[(Math.random()*a.length)|0];
const SP={};SPD.forEach(([de,sci,g,r,h,f])=>SP[sci]={de,sci,g,r,h,f});
const GN={B:'Vogel',I:'Insekt',S:'Spinne',M:'Säugetier',A:'Amphibie',W:'Weichtier',P:'Pflanze',F:'Pilz/Flechte'};
const GE={B:'🐦',I:'🐞',S:'🕷️',M:'🦔',A:'🐸',W:'🐌',P:'🌼',F:'🍄'};
const EFFT={B:{I:2,S:2,W:2,A:1.5,M:1.25},A:{I:2,S:1.5,W:1.5},M:{I:1.5,W:1.5,B:1.25,F:1.25},S:{I:2},I:{P:2,F:1.25},W:{P:2,F:2},F:{P:1.5,M:1.25},P:{A:1.5,M:1.5,B:1.5,S:1.25}};
const MOVES={B:['Schnabelhieb','Sturzflug'],I:['Krabbelangriff','Summschlag'],S:['Netzfalle','Giftbiss'],M:['Kratzer','Sprungangriff'],A:['Zungenschlag','Froschsprung'],W:['Schleimspur','Hausdrehung'],P:['Blattpeitsche','Pollenwolke'],F:['Sporenstoß','Myzelnetz']};
const M3D={'Vespa crabro':'3d/hornisse.glb','Aglais io':'3d/tagpfauenauge.glb'};
const WIESE=['Bellis perennis','Plantago lanceolata','Cardamine pratensis','Coccinella septempunctata','Apis mellifera','Bombus terrestris','Episyrphus balteatus','Picus viridis','Talpa europaea','Oryctolagus cuniculus','Argiope bruennichi','Coprinus comatus','Aglais io','Vespa crabro'];

// ---------- Spielstand ----------
const RK='aq.reise1';
let G; try{G=JSON.parse(localStorage.getItem(RK))}catch(e){}
if(!G||!G.team){G={xp:0,orden:[],studiert:[],team:null,demo:false}}
function teamFromSave(){
  let S=null; try{S=JSON.parse(localStorage.getItem('artenquest.v1'))}catch(e){}
  const found=S&&S.finds?Object.keys(S.finds).filter(s=>SP[s]&&SP[s].g!=='P'&&SP[s].g!=='F'):[];
  let list=[];
  if(found.length){ found.sort((a,b)=>SP[b].r-SP[a].r); const seen=new Set(); for(const s of found){ if(list.length>=3)break; if(!seen.has(SP[s].g)||found.length<6){list.push(s);seen.add(SP[s].g)} } G.demo=false }
  if(list.length<3){ for(const s of ['Turdus merula','Aglais io','Erinaceus europaeus','Rana temporaria']) if(list.length<3&&!list.includes(s)&&SP[s]) list.push(s); G.demo=!found.length }
  return list.map(s=>{const r=SP[s].r;const hp=42+r*8;return {sci:s,hp,max:hp,atk:9+r*2}});
}
if(!G.team) G.team=teamFromSave();
const save=()=>{try{localStorage.setItem(RK,JSON.stringify(G))}catch(e){}};

// ---------- Darstellung ----------
const cv=$('w');
const R=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});
R.setPixelRatio(Math.min(devicePixelRatio||1,1.75));R.outputColorSpace=THREE.SRGBColorSpace;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.05;
R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;
const S=new THREE.Scene();
{ const c=document.createElement('canvas');c.width=2;c.height=256;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,'#5aa9f0');g.addColorStop(.55,'#a9dbff');g.addColorStop(1,'#e8f6ff');x.fillStyle=g;x.fillRect(0,0,2,256);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;S.background=t }
S.fog=new THREE.Fog(0xcfeaff,28,62);
const C=new THREE.PerspectiveCamera(42,1,.1,200);
S.add(new THREE.HemisphereLight(0xe8f4ff,0x4a6b2a,1.55));
const sun=new THREE.DirectionalLight(0xfff1d6,2.5);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0004;
Object.assign(sun.shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:1,far:60});S.add(sun);S.add(sun.target);

// Boden: gemalte Wiese mit Weg, hohem Gras und Teich
const WS=28; // halbe Weltgröße in Metern
const ZONES=[{x:6.5,z:5,r:4.2},{x:-8,z:-5,r:4.6},{x:7,z:-13,r:4},{x:-3,z:-19,r:3.6}];
const POND={x:13,z:-3,r:4.2};
const STATION={x:-9,z:9};
const RANGER={x:0,z:-9};
const PATH=[[0,22],[0,15],[-1,10],[-5,9.5],[-8,9.2],[-1,10],[1,3],[0.5,-4],[0,-9],[-1,-14],[0,-22]];
function groundTex(){
  const N=1024,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d');
  const P=(wx,wz)=>[(wx+WS)/(2*WS)*N,(wz+WS)/(2*WS)*N];
  x.fillStyle='#6fb447';x.fillRect(0,0,N,N);
  for(let i=0;i<9000;i++){const px=Math.random()*N,py=Math.random()*N;x.fillStyle=pick(['#7cc04f','#65a842','#5f9d3c','#86c95a','#74b84a']);x.globalAlpha=.35;x.beginPath();x.arc(px,py,rnd(2,9),0,7);x.fill()}
  x.globalAlpha=1;
  // hohes Gras: dunklere Flecken
  for(const z of ZONES){const [cx,cy]=P(z.x,z.z),r=z.r/(2*WS)*N;const g=x.createRadialGradient(cx,cy,r*.2,cx,cy,r*1.15);g.addColorStop(0,'#3f7f2a');g.addColorStop(.8,'#4a8a31');g.addColorStop(1,'rgba(74,138,49,0)');x.fillStyle=g;x.beginPath();x.arc(cx,cy,r*1.15,0,7);x.fill()}
  // Teichufer
  {const [cx,cy]=P(POND.x,POND.z),r=POND.r/(2*WS)*N;x.fillStyle='#8a7a4f';x.beginPath();x.arc(cx,cy,r*1.12,0,7);x.fill()}
  // Weg
  x.lineCap='round';x.lineJoin='round';
  for(const [w,col,a] of [[44,'#b99b62',.6],[34,'#d9bf86',1],[20,'#e6cf9a',.55]]){x.strokeStyle=col;x.globalAlpha=a;x.lineWidth=w;x.beginPath();PATH.forEach((p,i)=>{const [px,py]=P(p[0],p[1]);i?x.lineTo(px,py):x.moveTo(px,py)});x.stroke()}
  x.globalAlpha=1;
  for(let i=0;i<500;i++){const p=pick(PATH);const [px,py]=P(p[0]+rnd(-2.5,2.5),p[1]+rnd(-2.5,2.5));x.fillStyle='rgba(120,95,60,.25)';x.fillRect(px,py,2,2)}
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;
}
const ground=new THREE.Mesh(new THREE.PlaneGeometry(WS*2,WS*2),new THREE.MeshStandardMaterial({map:groundTex(),roughness:1}));
ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;S.add(ground);
// Umgebung außerhalb: weiter grüner Ring
const outer=new THREE.Mesh(new THREE.RingGeometry(WS*1.0,WS*3,48),new THREE.MeshStandardMaterial({color:0x5f9d3c,roughness:1}));outer.rotation.x=-Math.PI/2;outer.position.y=-.01;S.add(outer);
// Teich
const water=new THREE.Mesh(new THREE.CircleGeometry(POND.r,48),new THREE.MeshStandardMaterial({color:0x3a8fd8,roughness:.15,metalness:.1,transparent:true,opacity:.92}));
water.rotation.x=-Math.PI/2;water.position.set(POND.x,.03,POND.z);S.add(water);

// ---------- Hindernisse ----------
const OBST=[{x:POND.x,z:POND.z,r:POND.r+.2},{x:STATION.x,z:STATION.z-.3,r:2.2}];
function blocked(x,z,rad=.35){for(const o of OBST){const dx=x-o.x,dz=z-o.z;if(dx*dx+dz*dz<(o.r+rad)**2)return o}return null}
function push(p){for(const o of OBST){const dx=p.x-o.x,dz=p.z-o.z,d=Math.hypot(dx,dz),m=o.r+.35;if(d<m&&d>1e-4){p.x=o.x+dx/d*m;p.z=o.z+dz/d*m}}p.x=Math.max(-WS+1.5,Math.min(WS-1.5,p.x));p.z=Math.max(-WS+1.5,Math.min(WS-1.5,p.z))}
const nearPath=(x,z,d)=>{for(let i=1;i<PATH.length;i++){const a=PATH[i-1],b=PATH[i];const vx=b[0]-a[0],vz=b[1]-a[1],L=vx*vx+vz*vz;let t=((x-a[0])*vx+(z-a[1])*vz)/L;t=Math.max(0,Math.min(1,t));if(Math.hypot(x-a[0]-vx*t,z-a[1]-vz*t)<d)return true}return false};
const inZone=(x,z)=>ZONES.find(q=>Math.hypot(x-q.x,z-q.z)<q.r);

// ---------- Laden ----------
const loader=new GLTFLoader();
const [kit,wan,sta]=await Promise.all(['3d/natur.glb','3d/wanderer.glb','3d/station.glb'].map(u=>loader.loadAsync(u)));
const KM={};kit.scene.traverse(o=>{if(o.isMesh){let n=o;while(n.parent&&n.parent!==kit.scene)n=n.parent;KM[n.name]=o}});
function inst(name,list,{scale=1,shadow=true,wind=0}={}){
  const m=KM[name];if(!m||!list.length)return null;
  const mat=m.material.clone();
  if(wind){mat.onBeforeCompile=sh=>{sh.uniforms.uT=WIND;sh.vertexShader='uniform float uT;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      float ph=instanceMatrix[3].x*.6+instanceMatrix[3].z*.4; transformed.x+=sin(uT*2.2+ph)*${wind.toFixed(3)}*max(position.z,position.y); transformed.z+=cos(uT*1.7+ph)*${(wind*.6).toFixed(3)}*max(position.z,position.y);`)}}
  const im=new THREE.InstancedMesh(m.geometry,mat,list.length);const d=new THREE.Object3D();
  list.forEach((p,i)=>{d.position.set(p[0],0,p[1]);d.rotation.set(0,p[2]??rnd(0,6.28),0);const s=(p[3]??1)*scale;d.scale.setScalar(s);d.updateMatrix();im.setMatrixAt(i,d.matrix)});
  im.castShadow=shadow;im.receiveShadow=true;S.add(im);return im;
}
const WIND={value:0};
// Bäume am Rand und einzeln
const trees={K_Tree_01:[],K_Tree_01_1:[],K_Tree_02:[],K_Tree_02_1:[],K_Tree_03:[],K_Tree_05:[],K_Tree_05_3:[]};
const tn=Object.keys(trees);
for(let a=0;a<360;a+=7){const r=WS-rnd(1.5,4.5),x=Math.cos(a*Math.PI/180)*r,z=Math.sin(a*Math.PI/180)*r;if(Math.abs(x)<3&&Math.abs(z)>20)continue;const n=pick(tn);trees[n].push([x,z,undefined,rnd(1.5,2.3)]);OBST.push({x,z,r:.6})}
for(const [x,z,n] of [[-14,-2,'K_Tree_05_3'],[-15,3,'K_Tree_05'],[16,9,'K_Tree_05'],[-4,-26,'K_Tree_02'],[19,-14,'K_Tree_01'],[-18,-15,'K_Tree_05_3'],[9,17,'K_Tree_05']]){trees[n].push([x,z,undefined,rnd(1.8,2.2)]);OBST.push({x,z,r:.7})}
for(const n of tn) inst(n,trees[n]);
// Büsche und Steine
const bush=[],bush2=[],stone=[],stone2=[];
for(let i=0;i<26;i++){const a=rnd(0,6.28),r=rnd(15,WS-4),x=Math.cos(a)*r,z=Math.sin(a)*r;if(nearPath(x,z,2.5)||blocked(x,z,1))continue;(i%2?bush:bush2).push([x,z,undefined,rnd(.9,1.4)]);OBST.push({x,z,r:.7})}
for(const [x,z] of [[10,1.5],[16,-6.5],[9.5,-6],[-6,13],[-12,12]]){bush.push([x,z,undefined,rnd(.8,1.1)]);OBST.push({x,z,r:.6})}
for(let i=0;i<10;i++){const x=rnd(-WS+4,WS-4),z=rnd(-WS+4,WS-4);if(nearPath(x,z,2)||blocked(x,z,1.2)||inZone(x,z))continue;(i%2?stone:stone2).push([x,z,undefined,rnd(.35,.6)]);OBST.push({x,z,r:.55})}
inst('K_Bush_01',bush,{scale:1.1});inst('K_Bush_02_1',bush2,{scale:.9});inst('K_Stone_03',stone);inst('K_Stone_02',stone2);
// hohes Gras (wiegt im Wind)
const grass=[];for(const q of ZONES){const n=Math.round(q.r*q.r*9);for(let i=0;i<n;i++){const a=rnd(0,6.28),r=Math.sqrt(Math.random())*q.r;grass.push([q.x+Math.cos(a)*r,q.z+Math.sin(a)*r,undefined,rnd(1.7,2.6)])}}
inst('K_Grass_01',grass,{shadow:false,wind:.05});
const tuft=[];for(let i=0;i<260;i++){const x=rnd(-WS+2,WS-2),z=rnd(-WS+2,WS-2);if(nearPath(x,z,1.4)||blocked(x,z,.3))continue;tuft.push([x,z,undefined,rnd(.6,1)])}
inst('K_Grass_01',tuft,{shadow:false,wind:.04});
// Blumen
const FL=['K_Flover_01','K_Flover_01_2','K_Flover_01_3','K_Flover_01_4','K_Flover_02','K_Flover_03_3','K_Flover_01_2','K_Flover_01_4'];const fl={};FL.forEach(n=>fl[n]=[]);
for(let i=0;i<340;i++){const x=rnd(-WS+2,WS-2),z=rnd(-WS+2,WS-2);if(nearPath(x,z,1.3)||blocked(x,z,.2))continue;fl[pick(FL)].push([x,z,undefined,rnd(.8,1.25)])}
for(const n in fl) inst(n,fl[n],{shadow:false,wind:.03});
// Schilf am Teich und Fliegenpilze
const reed=[];for(let i=0;i<70;i++){const a=rnd(0,6.28),r=POND.r+rnd(-.1,.5);reed.push([POND.x+Math.cos(a)*r,POND.z+Math.sin(a)*r,undefined,rnd(2.5,4)])}
inst('K_Grass_02',reed,{shadow:false,wind:.06});
inst('K_Mushroom_03',[[-16,-10],[-17.5,-9],[15,13],[-11,-20]].map(p=>[...p,undefined,1.6]));
// Naturschutzstation
const st=sta.scene;st.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
{const b=new THREE.Box3().setFromObject(st),sz=b.getSize(new THREE.Vector3());st.scale.setScalar(4.6/Math.max(sz.x,sz.z));const b2=new THREE.Box3().setFromObject(st);st.position.set(STATION.x-(b2.min.x+b2.max.x)/2,-b2.min.y,STATION.z-(b2.min.z+b2.max.z)/2);st.rotation.y=.25;S.add(st)}
function label(text,col='#fff',bg='#2e9a45'){const c=document.createElement('canvas');c.width=512;c.height=128;const x=c.getContext('2d');x.fillStyle=bg;x.beginPath();x.roundRect(8,8,496,112,40);x.fill();x.fillStyle=col;x.font='bold 54px system-ui,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(text,256,68);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false}));s.scale.set(3.4,.85,1);s.renderOrder=5;return s}
const stLabel=label('🏥 Naturschutzstation');stLabel.position.set(STATION.x,4.4,STATION.z);S.add(stLabel);
// Heil-Kreis vor der Tür
const HEAL={x:STATION.x+1.2,z:STATION.z+3.2};
const healRing=new THREE.Mesh(new THREE.RingGeometry(.9,1.15,48),new THREE.MeshBasicMaterial({color:0x6fffb0,transparent:true,opacity:.8}));healRing.rotation.x=-Math.PI/2;healRing.position.set(HEAL.x,.04,HEAL.z);S.add(healRing);

// ---------- Spielfigur ----------
function prepFig(gl,h){const fig=skClone(gl.scene);fig.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false}});const b=new THREE.Box3().setFromObject(fig);fig.scale.setScalar(h/(b.max.y-b.min.y));const b2=new THREE.Box3().setFromObject(fig);fig.position.y-=b2.min.y;const g=new THREE.Group();g.add(fig);return {g,fig}}
wan.animations.forEach(cl=>cl.tracks.forEach(t=>{if(/Hips\.position$/.test(t.name)){const v=t.values,x0=v[0],z0=v[2];for(let i=0;i<v.length;i+=3){v[i]=x0;v[i+2]=z0}}}));
const P=prepFig(wan,1.7);P.g.position.set(0,0,20);S.add(P.g);
const mix=new THREE.AnimationMixer(P.fig);const A={};wan.animations.forEach(c=>A[c.name]=mix.clipAction(c));
const walk=A.swagger;walk.play();walk.timeScale=0;let cur=walk;
function emote(n){const a=A[n];if(!a)return;a.reset();a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=false;a.play();walk.crossFadeTo(a,.25,false);cur=a;setTimeout(()=>{if(cur===a){a.crossFadeTo(walk,.35,false);walk.play();cur=walk}},a.getClip().duration*1000-350)}
// Ranger: Wanderer-Klon mit anderer Farbe
const RG=prepFig(wan,1.75);RG.fig.traverse(o=>{if(o.isMesh){o.material=o.material.clone();o.material.color=new THREE.Color(0xa9d8ff)}});
RG.g.position.set(RANGER.x+1.6,0,RANGER.z);RG.g.rotation.y=-1.2;S.add(RG.g);OBST.push({x:RANGER.x+1.6,z:RANGER.z,r:.5});
const rmix=new THREE.AnimationMixer(RG.fig);const rA=rmix.clipAction(wan.animations.find(c=>c.name==='swagger'));rA.play();rA.timeScale=0;rA.time=.4;
const rLabel=label('❗ Ranger Mia','#3a2400','#ffd766');rLabel.scale.set(2.6,.65,1);rLabel.position.set(RANGER.x+1.6,2.6,RANGER.z);S.add(rLabel);
// Ziel-Markierung
const mark=new THREE.Mesh(new THREE.RingGeometry(.25,.36,32),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.9}));mark.rotation.x=-Math.PI/2;mark.position.y=.05;mark.visible=false;S.add(mark);

// ---------- Steuerung ----------
let target=null,holding=false,busy=false,steps=0,lastEnc=0;
const ray=new THREE.Raycaster(),v2=new THREE.Vector2();
function setTarget(e){const r=cv.getBoundingClientRect();v2.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(v2,C);const h=ray.intersectObject(ground)[0];if(h){target=h.point.clone();target.y=0;mark.position.x=target.x;mark.position.z=target.z;mark.visible=true}}
cv.addEventListener('pointerdown',e=>{if(busy)return;holding=true;setTarget(e);hint(null)});
cv.addEventListener('pointermove',e=>{if(holding&&!busy)setTarget(e)});
addEventListener('pointerup',()=>holding=false);addEventListener('pointercancel',()=>holding=false);

// ---------- HUD ----------
let hintT=0;function hint(t,ms=0){const h=$('hint');if(!t){h.style.opacity=0;return}h.textContent=t;h.style.opacity=1;clearTimeout(hintT);if(ms)hintT=setTimeout(()=>h.style.opacity=0,ms)}
function toast(t){const e=$('toast');e.innerHTML=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2600)}
const imgCache={};
async function photo(sci){if(imgCache[sci]!==undefined)return imgCache[sci];imgCache[sci]=null;try{const r=await fetch(`${PROXY}/img?sci=${encodeURIComponent(sci)}`);const j=await r.json();imgCache[sci]=j&&j.img?(j.img.src||j.img.orig):null}catch(e){}return imgCache[sci]}
function hud(){
  $('team').innerHTML=G.team.map(t=>{const p=t.hp/t.max;return `<div class="tm${t.hp<=0?' ko':''}"><b>${esc(SP[t.sci].de)}</b><div class="hpb"><i class="${p<.35?'lo':''}" style="width:${Math.max(0,p*100)}%"></i></div></div>`}).join('');
  $('xp').textContent=`⭐ ${G.xp} XP`;$('buch').textContent=`📘 ${G.studiert.length} erforscht`;$('orden').textContent=G.orden.length?G.orden.map(o=>'🏅 '+o).join(' '):'';$('orden').style.display=G.orden.length?'':'none';
}
hud();

// ---------- Begegnungen ----------
const ov=$('ov');
function openOv(html){ov.innerHTML=html;ov.classList.remove('hide');busy=true;target=null;mark.visible=false}
function closeOv(){ov.classList.add('hide');ov.innerHTML='';busy=false;disposeBugs()}
let bugs=[];function disposeBugs(){bugs.forEach(b=>b&&b.dispose());bugs=[]}
async function picInto(el,sci,face='l'){
  if(M3D[sci]){el.classList.add('is3d');const h=document.createElement('div');h.className='b3';el.appendChild(h);try{bugs.push(await mountBug(h,{model:M3D[sci],face,mon:el}))}catch(e){}return}
  const u=await photo(sci);if(u)el.style.backgroundImage=`url("${u}")`;else el.innerHTML=`<span style="font-size:60px;line-height:${el.clientHeight}px">${GE[SP[sci].g]||'🌿'}</span>`;
}
function wildPick(){const pool=WIESE.filter(s=>SP[s]);const w=pool.map(s=>[s,1/SP[s].r]);let t=w.reduce((a,b)=>a+b[1],0)*Math.random();for(const [s,x] of w){t-=x;if(t<=0)return s}return pool[0]}
async function encounter(){
  const sci=wildPick(),sp=SP[sci];const known=G.studiert.includes(sci);
  openOv(`<div class="card"><p style="opacity:.8;margin-top:0">Im hohen Gras raschelt es …</p><div class="pic" id="ePic"></div><h2>${esc(sp.de)}</h2><span class="tag">${GN[sp.g]}</span>${known?'<span class="tag">📘 erforscht</span>':''}<span class="tag">${'★'.repeat(sp.r)}</span>
   <div class="btns"><button class="btn gold" data-a="lern">🔍 Erforschen (Wissens-Probe)</button>${sp.g==='P'||sp.g==='F'?'':'<button class="btn" data-a="kampf">⚔️ Duell wagen</button>'}<button class="btn green" data-a="weg">🚶 Weitergehen</button></div></div>`);
  picInto($('ePic'),sci,'l');
  ov.onclick=e=>{const a=e.target.closest('[data-a]');if(!a)return;disposeBugs();if(a.dataset.a==='lern')quiz(sci);else if(a.dataset.a==='kampf')battle([sci],false);else closeOv()};
}
function quiz(sci){
  const sp=SP[sci];const others=SPD.map(x=>SP[x[1]]).filter(x=>x.sci!==sci);
  const T=pick(['g','h','f']);let q,ans,opts;
  if(T==='g'){q=`Zu welcher Gruppe gehört ${sp.de}?`;ans=GN[sp.g];opts=[ans,...Object.values(GN).filter(x=>x!==ans).sort(()=>Math.random()-.5).slice(0,2)]}
  else if(T==='h'){q=`Wo findest du ${sp.de} am ehesten?`;ans=sp.h;opts=[ans,...others.filter(o=>o.h!==ans&&o.g!==sp.g).sort(()=>Math.random()-.5).slice(0,2).map(o=>o.h)]}
  else{q=`Welche Aussage passt zu ${sp.de}?`;ans=sp.f;opts=[ans,...others.filter(o=>o.g!==sp.g&&!o.f.includes(o.de)).sort(()=>Math.random()-.5).slice(0,2).map(o=>o.f)]}
  opts.sort(()=>Math.random()-.5);
  openOv(`<div class="card"><span class="tag">🔍 Wissens-Probe</span><h2 style="font-size:19px">${esc(q)}</h2><div class="btns">${opts.map(o=>`<button class="btn" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><p id="qr"></p></div>`);
  ov.onclick=e=>{const b=e.target.closest('[data-o]');if(!b||ov.dataset.done)return;ov.dataset.done=1;const ok=b.dataset.o===ans;
    ov.querySelectorAll('[data-o]').forEach(x=>{x.disabled=true;if(x.dataset.o===ans)x.classList.add('ok')});if(!ok)b.classList.add('no');
    if(ok){const neu=!G.studiert.includes(sci);if(neu)G.studiert.push(sci);G.xp+=neu?25:10;save();hud();emote('laugh_02')}
    $('qr').innerHTML=ok?`✅ Richtig! ${G.studiert.includes(sci)?`<b>${esc(sp.de)}</b> steht jetzt in deinem Forscherbuch.`:''} <br><small>Fang sie draußen mit einem Foto, um sie ins Team zu holen!</small>`:`❌ Leider nicht. ${esc(sp.de)} ist davongehuscht.`;
    setTimeout(()=>{delete ov.dataset.done;closeOv()},ok?2600:2000)};
}
// ---------- Kampf ----------
const eff=(a,d)=>(EFFT[a]&&EFFT[a][d])||1;
function battle(foes,ranger){
  const op=foes.map(s=>{const r=SP[s].r+(ranger?1:0);const hp=40+r*8;return {sci:s,hp,max:hp,atk:8+r*2}});
  let me=G.team.findIndex(t=>t.hp>0);if(me<0){toast('Deine Tiere sind erschöpft!<br>Ab zur Naturschutzstation 🏥');closeOv();return}
  let oi=0,lock=false;
  const draw=()=>{const a=G.team[me],o=op[oi];
    openOv(`<div class="bat">
     <div class="side op"><div class="mon" id="mOp"></div><div class="info"><b>${esc(SP[o.sci].de)}</b><small>${ranger?'Ranger Mia · ':''}${GN[SP[o.sci].g]}</small><div class="hpb"><i id="hOp" style="width:${o.hp/o.max*100}%"></i></div></div></div>
     <div class="log" id="log">${ranger&&oi===0?'Ranger Mia fordert dich heraus!':`Los, ${esc(SP[a.sci].de)}!`}</div>
     <div class="side me"><div class="mon" id="mMe"></div><div class="info"><b>${esc(SP[a.sci].de)}</b><small>${GN[SP[a.sci].g]} · ${a.hp}/${a.max} LP</small><div class="hpb"><i id="hMe" style="width:${a.hp/a.max*100}%"></i></div></div></div>
     <div class="row2"><button class="btn" data-m="0">${MOVES[SP[a.sci].g][0]}</button><button class="btn gold" data-m="1">${MOVES[SP[a.sci].g][1]}</button><button class="btn" data-m="sw">🔄 Tier wechseln</button><button class="btn" data-m="run" ${ranger?'disabled':''}>🏃 Fliehen</button></div></div>`);
    picInto($('mOp'),o.sci,'l');picInto($('mMe'),a.sci,'r');
  };
  const log=t=>{$('log').innerHTML=t};
  const bar=(id,x)=>{const e=$(id);if(e){const p=x.hp/x.max;e.style.width=Math.max(0,p*100)+'%';e.classList.toggle('lo',p<.35);const sm=e.closest('.info')&&e.closest('.info').querySelector('small');if(sm&&id==='hMe')sm.textContent=`${GN[SP[x.sci].g]} · ${x.hp}/${x.max} LP`}};
  const anim=(el,c)=>{el.classList.remove(c);void el.offsetWidth;el.classList.add(c);setTimeout(()=>el.classList.remove(c),c==='faint'?99999:500)};
  async function hit(att,def,elA,elD,special){
    const e=eff(SP[att.sci].g,SP[def.sci].g);const miss=special&&Math.random()<.3;
    anim(elA,'lunge');await new Promise(r=>setTimeout(r,320));
    if(miss)return {dmg:0,e,miss};
    const dmg=Math.max(2,Math.round(att.atk*(special?1.6:1)*e*rnd(.85,1.15)));def.hp=Math.max(0,def.hp-dmg);anim(elD,'hit');return {dmg,e,miss};
  }
  const effTxt=e=>e>=2?' <span class="eff">Sehr effektiv – Fressfeind!</span>':e>1?' <span class="eff">Effektiv!</span>':'';
  draw();
  ov.onclick=async ev=>{const b=ev.target.closest('[data-m]');if(!b||lock)return;const m=b.dataset.m;const a=G.team[me],o=op[oi];
    if(m==='run'){if(Math.random()<.8){log('Du bist entkommen!');lock=true;setTimeout(closeOv,900)}else{log('Flucht misslungen!');await foeTurn()}return}
    if(m==='sw'){const n=G.team.findIndex((t,i)=>i!==me&&t.hp>0);if(n<0){log('Kein anderes Tier ist fit.');return}me=n;draw();await new Promise(r=>setTimeout(r,500));await foeTurn();return}
    lock=true;const r=await hit(a,o,$('mMe'),$('mOp'),m==='1');bar('hOp',o);
    log(r.miss?`${esc(SP[a.sci].de)} verfehlt!`:`${esc(SP[a.sci].de)} setzt ${MOVES[SP[a.sci].g][+m]} ein: −${r.dmg}${effTxt(r.e)}`);
    await new Promise(r=>setTimeout(r,900));
    if(o.hp<=0){anim($('mOp'),'faint');log(`${esc(SP[o.sci].de)} ist erschöpft!`);await new Promise(r=>setTimeout(r,1100));
      if(oi<op.length-1){oi++;lock=false;draw();log(`Ranger Mia schickt ${esc(SP[op[oi].sci].de)}!`);return}
      G.xp+=ranger?80:30;let msg=ranger?'🏅 Du hast den <b>Wiesen-Orden</b> gewonnen!':`+30 XP`;
      if(ranger&&!G.orden.includes('Wiese'))G.orden.push('Wiese');save();hud();closeOv();emote('laugh_02');toast(ranger?msg:`Gewonnen! ${msg}`);if(ranger){rLabel.material.map=label('🏅 Ranger Mia','#fff','#2e9a45').material.map}return}
    await foeTurn();
  };
  async function foeTurn(){const a=G.team[me],o=op[oi];lock=true;const r=await hit(o,a,$('mOp'),$('mMe'),Math.random()<.3);bar('hMe',a);save();hud();
    log(r.miss?`${esc(SP[o.sci].de)} verfehlt!`:`${esc(SP[o.sci].de)} greift an: −${r.dmg}${effTxt(r.e)}`);await new Promise(r=>setTimeout(r,900));
    if(a.hp<=0){anim($('mMe'),'faint');log(`${esc(SP[a.sci].de)} kann nicht mehr!`);await new Promise(r=>setTimeout(r,1100));const n=G.team.findIndex(t=>t.hp>0);
      if(n<0){closeOv();emote('afraid');toast('Alle Tiere sind erschöpft!<br>Bring sie zur Naturschutzstation 🏥');hint('Lauf zum grünen Kreis vor der Naturschutzstation',5000);return}
      me=n;draw();log(`Weiter geht's mit ${esc(SP[G.team[me].sci].de)}!`)}
    lock=false}
}
function heal(){if(G.team.every(t=>t.hp>=t.max))return;G.team.forEach(t=>t.hp=t.max);save();hud();toast('🏥 Deine Tiere sind wieder fit!');emote('laugh_02');sparkle(HEAL.x,HEAL.z)}
// Funken beim Heilen
const spark=[];function sparkle(x,z){for(let i=0;i<30;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.06,6,6),new THREE.MeshBasicMaterial({color:pick([0x6fffb0,0xffffff,0xffe08a])}));m.position.set(x+rnd(-.8,.8),rnd(0,.5),z+rnd(-.8,.8));m.userData.v=rnd(1.2,2.6);m.userData.t=0;S.add(m);spark.push(m)}}

// ---------- Hauptschleife ----------
const clk=new THREE.Clock();let wasMoving=false,rangerNear=false,healNear=false;
const camOff=new THREE.Vector3(0,8.5,9.5),camPos=new THREE.Vector3(),look=new THREE.Vector3();
function resize(){const w=innerWidth,h=innerHeight;R.setSize(w,h,false);C.aspect=w/h;C.fov=w/h<.7?52:42;camOff.set(0,w/h<.7?12.5:9.5,w/h<.7?12:10.5);C.updateProjectionMatrix()}
addEventListener('resize',resize);resize();
camPos.copy(P.g.position).add(camOff);
R.setAnimationLoop(()=>{
  const dt=Math.min(clk.getDelta(),.05);WIND.value+=dt;
  // Bewegung
  let moving=false;
  if(target&&!busy){const p=P.g.position,dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
    if(d>.15){moving=true;const sp=Math.min(3.6,1.6+d*.6),stp=Math.min(d,sp*dt);const nx=p.x+dx/d*stp,nz=p.z+dz/d*stp;const np={x:nx,z:nz};push(np);
      const moved=Math.hypot(np.x-p.x,np.z-p.z);p.x=np.x;p.z=np.z;if(moved<stp*.3&&!holding){target=null}
      const ang=Math.atan2(dx,dz);let da=ang-P.g.rotation.y;da=Math.atan2(Math.sin(da),Math.cos(da));P.g.rotation.y+=da*Math.min(1,dt*10);
      walk.timeScale=sp/2.4;
      // Begegnung im hohen Gras
      if(inZone(p.x,p.z)){steps+=moved;if(steps>2.2&&performance.now()-lastEnc>4000){steps=0;if(Math.random()<.34){lastEnc=performance.now();setTimeout(encounter,150)}}}
    }else{target=holding?target:null;mark.visible=false}}
  if(!moving){walk.timeScale=0;if(cur===walk)walk.time+=(0-walk.time)*Math.min(1,dt*6)}
  if(moving&&!wasMoving)hint(null);wasMoving=moving;
  // Ranger / Station
  const p=P.g.position;
  const dR=Math.hypot(p.x-RANGER.x-1.6,p.z-RANGER.z);if(dR<2.3&&!busy&&!rangerNear){rangerNear=true;
    if(G.orden.includes('Wiese')){toast('Ranger Mia: Toll gemacht! Bald öffnen sich neue Gebiete 🌲')}
    else if(G.team.some(t=>t.hp>0)){RG.g.lookAt(p.x,0,p.z);battle(['Coccinella septempunctata','Picus viridis'],true)}else toast('Ranger Mia: Deine Tiere sind erschöpft. Erst zur Naturschutzstation!')}
  if(dR>3.2)rangerNear=false;
  const dH=Math.hypot(p.x-HEAL.x,p.z-HEAL.z);if(dH<1.2&&!healNear&&!busy){healNear=true;heal()}if(dH>1.8)healNear=false;
  healRing.material.opacity=.45+.35*Math.sin(WIND.value*3);rLabel.position.y=2.6+Math.sin(WIND.value*2.5)*.08;
  for(let i=spark.length-1;i>=0;i--){const m=spark[i];m.userData.t+=dt;m.position.y+=m.userData.v*dt;m.scale.setScalar(1-m.userData.t/1.4);if(m.userData.t>1.4){S.remove(m);spark.splice(i,1)}}
  mix.update(dt);rmix.update(dt);
  // Kamera
  look.set(p.x,1.1,p.z);camPos.lerp(look.clone().add(camOff),Math.min(1,dt*4));C.position.copy(camPos);C.lookAt(look);
  sun.position.set(p.x+8,18,p.z+6);sun.target.position.set(p.x,0,p.z);
  R.render(S,C);
});
$('load').classList.add('gone');setTimeout(()=>$('load').remove(),700);
hint(G.demo?'Tippe auf die Wiese, um loszulaufen 👆 (Demo-Team – fang draußen eigene Arten!)':'Tippe auf die Wiese, um loszulaufen 👆');
window.aqReise={G,encounter,battle,heal,P};
