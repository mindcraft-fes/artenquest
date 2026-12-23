// ArtenQuest – Forscherreise, Gebiet 1: Wiesental
// Läuft innerhalb der App (index.html ruft start(host, api) auf). Kämpfe laufen über das echte Duell der App.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as skClone} from 'three/addons/utils/SkeletonUtils.js';
import {SPD} from './reise-daten.js';
import {retarget} from './retarget.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rnd=(a,b)=>a+Math.random()*(b-a), pick=a=>a[(Math.random()*a.length)|0], wait=ms=>new Promise(r=>setTimeout(r,ms));
const SP={};SPD.forEach(([de,sci,g,r,h,f])=>SP[sci]={de,sci,g,r,h,f});
const GN={B:'Vogel',I:'Insekt',S:'Spinne',M:'Säugetier',A:'Amphibie',W:'Weichtier',P:'Pflanze',F:'Pilz/Flechte'};
const GE={B:'🐦',I:'🐞',S:'🕷️',M:'🦔',A:'🐸',W:'🐌',P:'🌼',F:'🍄'};
// Arten des Lebensraum-Albums „Wiese“ (+ Tagpfauenauge und Hornisse als 3D-Gäste)
const ALB_WIESE=['Bellis perennis','Plantago lanceolata','Cardamine pratensis','Coccinella septempunctata','Apis mellifera','Bombus terrestris','Episyrphus balteatus','Picus viridis','Talpa europaea','Oryctolagus cuniculus','Argiope bruennichi','Coprinus comatus'];
const WILD=[...ALB_WIESE,'Aglais io','Vespa crabro'].filter(s=>SP[s]);
const RANGER_TEAM=['Coccinella septempunctata','Picus viridis','Talpa europaea'];

const QUESTS=[
  {id:'prof',t:'Sprich mit Professorin Linde',d:'Sie wartet gleich vorne am Weg. Lauf zu ihr und tippe auf „Sprechen“.'},
  {id:'schild',t:'Lies das Wegschild an der Kreuzung',d:'Schilder zeigen dir den Weg – und verraten Tipps.'},
  {id:'forsch',t:'Erforsche 3 Arten im hohen Gras',d:'Lauf durch das dunkle, hohe Gras. Wenn sich etwas zeigt, wähle „Erforschen“ und beantworte die Wissens-Probe.',n:3},
  {id:'wild',t:'Gewinne ein Duell gegen eine wilde Art',d:'Wähle bei einer Begegnung „Duell wagen“. Du kämpfst im echten Duell mit deinem Starter und Arten aus deinem ArtenDex.'},
  {id:'station',t:'Besuche die Naturschutzstation',d:'Geh in das Haus mit dem blauen Dach und sprich mit Pfleger Ole. Dort werden verletzte Tiere wieder fit.'},
  {id:'real',real:1,t:'Echte Welt: Fang draußen eine Wiesenart',d:'Geh nach draußen und fotografiere mit der 📷 Forscher-Kamera (unten links) eine Art von der Wiese, z. B. Gänseblümchen, Spitzwegerich, Honigbiene, Hummel oder Marienkäfer.'},
  {id:'ranger',t:'Fordere Ranger Mia heraus',d:'Sie steht am Weg nach Norden. Besiege ihr Team und hol dir den Wiesen-Orden.'},
  {id:'wald',t:'Geschafft! Der Weg zum Wald ist offen',d:'Das nächste Gebiet kommt bald. Sammle bis dahin draußen weiter Arten und trainiere dein Team.'}
];
const QI=id=>QUESTS.findIndex(q=>q.id===id);

export async function start(host,api){
  let STEP='Start';const step=t=>{STEP=t;const e=host.querySelector('.r-load b');if(e)e.textContent=t};
  const showErr=m=>{let b=host.querySelector('.r-err');if(!b){b=document.createElement('div');b.className='r-err';b.style.cssText='position:absolute;left:8px;right:8px;bottom:90px;z-index:50;background:#b3261e;color:#fff;padding:10px 12px;border-radius:12px;font:13px/1.35 system-ui;word-break:break-word';host.appendChild(b)}b.textContent='Fehler bei „'+STEP+'“: '+m};
  const onErr=e=>showErr(String(e&&(e.message||e.reason&&e.reason.message||e.reason)||e));
  addEventListener('error',onErr);addEventListener('unhandledrejection',onErr);
  const dog=setTimeout(()=>{if(host.querySelector('.r-load:not(.gone)'))showErr('hängt seit 25 Sekunden')},25000);
  try{await start2(host,api,step,showErr)}catch(e){showErr(String(e&&e.message||e));throw e}finally{clearTimeout(dog)}
}
async function start2(host,api,step,showErr){
  // ---------- Spielstand ----------
  const RK='aq.reise2';
  let G;try{G=JSON.parse(localStorage.getItem(RK))}catch(e){}
  G=Object.assign({q:0,fp:0,studiert:[],hurt:[],exhausted:false,orden:[],pos:null,lea:0,badges:[]},G||{});
  const save=()=>{try{localStorage.setItem(RK,JSON.stringify(G))}catch(e){}};
  const snd=n=>{try{api.sfx&&api.sfx(n)}catch(e){}};
  const finds=()=>{try{return api.S().finds||{}}catch(e){return {}}};

  // ---------- Oberfläche ----------
  host.innerHTML=`<canvas class="r-w"></canvas>
   <div class="r-top"><button class="r-ib" data-r="menu" aria-label="Menü">☰</button><button class="r-quest" data-r="quests"><small>Aktuelle Quest</small><b></b></button><button class="r-ib hide" data-r="map" aria-label="Karte">🗺️</button><button class="r-ib" data-r="tiere" aria-label="Deine Arten">🐾<span class="n hide"></span></button></div>
   <div class="r-pts"></div><button class="r-cam" data-r="cam" aria-label="Forscher-Kamera: Art fotografieren oder Vogelstimme aufnehmen"><span>📷</span><small>Forscher-Kamera</small></button><div class="r-hint" style="opacity:0"></div><button class="r-act"></button><div class="r-toast"></div>
   <div class="r-ov hide"></div><div class="r-fade"></div><div class="r-load"><div class="r-spin"></div><b>Die Wiese wird geladen …</b></div>`;
  const q$=s=>host.querySelector(s);
  const cv=q$('.r-w'),ov=q$('.r-ov'),actB=q$('.r-act');
  let busy=false,alive=true;
  function hint(t,ms=0){const h=q$('.r-hint');if(!t){h.style.opacity=0;return}h.textContent=t;h.style.opacity=1;clearTimeout(hint.t);if(ms)hint.t=setTimeout(()=>h.style.opacity=0,ms)}
  function toast(t,ms=2800){const e=q$('.r-toast');e.innerHTML=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),ms)}
  function openOv(html){ov.innerHTML=html;ov.classList.remove('hide');busy=true;stopMove()}
  function closeOv(){ov.classList.add('hide');ov.innerHTML='';ov.onclick=null;busy=false}
  const imgCache={};
  async function photo(sci){if(imgCache[sci]!==undefined)return imgCache[sci];imgCache[sci]=null;if(!api.proxy)return null;try{const r=await fetch(`${api.proxy}/img?sci=${encodeURIComponent(sci)}`);const j=await r.json();imgCache[sci]=j&&j.img?(j.img.src||j.img.orig):null}catch(e){}return imgCache[sci]}
  async function picInto(el,sci){const u=await photo(sci);if(u&&el.isConnected){el.style.backgroundImage=`url("${u}")`;el.textContent=''}}
  // Sprechblase im Spielstil
  let portraitOf=()=>null;
  function talk(who,pages,{sign=false,buttons=null}={}){return new Promise(res=>{
    busy=true;stopMove();actB.classList.remove('on');let i=0;const box=document.createElement('div');let por=null;try{por=portraitOf(who)}catch(e){}box.className='r-talk'+(sign?' sign':'')+(por?' hp':'');host.appendChild(box);
    const draw=()=>{const last=i===pages.length-1;box.innerHTML=`${por?`<img class="por" src="${por}" alt="">`:''}<span class="who">${esc(who)}</span><p>${pages[i]}</p><div class="nx">${last&&buttons?buttons.map((b,k)=>`<button class="btn sm ${b.c||''}" data-k="${k}">${esc(b.t)}</button>`).join(''):`<button class="btn sm" data-k="n">${last?'OK':'Weiter ▸'}</button>`}</div>`};
    draw();box.onclick=e=>{const b=e.target.closest('[data-k]');if(!b)return;if(b.dataset.k==='n'&&i<pages.length-1){i++;draw();return}box.remove();busy=false;res(b.dataset.k==='n'?null:+b.dataset.k)};
  })}

  // ---------- Quests ----------
  const insektStudiert=()=>G.studiert.filter(s=>SP[s]&&SP[s].g==='I').length;
  const wieseStudiert=()=>G.studiert.filter(s=>WILD.includes(s)).length;
  const realDone=()=>{const f=finds();return ALB_WIESE.some(s=>f[s])};
  function questText(){const Q=QUESTS[G.q];if(!Q)return '';if(Q.id==='forsch')return `${Q.t} (${Math.min(3,wieseStudiert())}/3)`;return Q.t}
  function hud(){
    q$('[data-r=map]').classList.toggle('hide',!G.map);
    const b=q$('.r-quest');b.querySelector('b').textContent=(QUESTS[G.q].real?'🌍 ':'')+questText();b.classList.toggle('done',G.q>=QI('wald'));
    q$('.r-pts').textContent=`🔍 ${G.fp} FP · 📘 ${wieseStudiert()}/${WILD.length}`+(G.orden.length?' · 🏅':'');
    const n=q$('.r-ib .n');const h=G.exhausted?'!':G.hurt.length;n.textContent=h;n.classList.toggle('hide',!h);
  }
  function questCheck(){
    let ch=false;
    const done=Q=>{G.q++;ch=true;G.fp+=20;snd('reward');setTimeout(()=>snd('quest'),1300);toast(`✅ Quest geschafft: ${esc(Q.t)}<br><small>Neu: ${esc(QUESTS[G.q].t)}</small>`,3600)};
    for(;;){const Q=QUESTS[G.q];if(!Q)break;
      if(Q.id==='forsch'&&wieseStudiert()>=3){done(Q);continue}
      if(Q.id==='real'&&realDone()){done(Q);continue}
      break}
    if(ch){save();hud()}
  }
  function questDone(id){if(QUESTS[G.q]&&QUESTS[G.q].id===id){G.q++;G.fp+=20;save();snd(id==='ranger'?'medal':'reward');setTimeout(()=>snd('quest'),1300);toast(`✅ Quest geschafft!<br><small>Neu: ${esc(QUESTS[G.q].t)}</small>`,3600);questCheck();hud()}}
  function questBook(){
    openOv(`<div class="card list"><h2>📖 Questbuch – Wiesental</h2><p style="opacity:.85;font-size:14px">Folge den Quests der Reihe nach. 🌍 = Aufgabe in der echten Welt.</p><ul class="ql">${QUESTS.map((Q,i)=>{const st=i<G.q?'ok':i===G.q?'cur':'lock';
      const bar=Q.id==='forsch'&&i===G.q?`<div class="qbar"><i style="width:${Math.min(100,wieseStudiert()/3*100)}%"></i></div>`:'';
      return `<li class="${st}${Q.real?' real':''}"><i>${st==='ok'?'✅':st==='cur'?(Q.real?'🌍':'🎯'):'🔒'}</i><div><b>${esc(Q.t)}</b>${st!=='lock'?`<small>${esc(Q.d)}</small>`:''}${bar}</div></li>`}).join('')}</ul>${G.lea?`<h2 style="font-size:17px;margin-top:14px">Nebenquests</h2><ul class="ql"><li class="${G.lea>=2?'ok':'cur'}"><i>${G.lea>=2?'✅':'🐞'}</i><div><b>Lea: Erforsche 2 Insekten (${Math.min(2,insektStudiert())}/2)</b><small>Erforsche im hohen Gras zwei Insekten und erzähl Insektenforscherin Lea davon. Sie steht bei den Blumen.</small></div></li></ul>`:''}
      <div class="btns"><button class="btn gold" data-c="1">Weiter erkunden</button></div></div>`);
    ov.onclick=e=>{if(e.target.closest('[data-c]'))closeOv()};
  }
  function tiere(){
    const f=finds(),A=api.allSp().filter(s=>f[s.sci]);let SI=null;try{SI=api.starterInfo()}catch(e){}
    const lv=s=>{try{return api.monLv(s).lv}catch(e){return 1}};
    A.sort((a,b)=>lv(b.sci)-lv(a.sci)||a.de.localeCompare(b.de));
    const hurt=new Set(G.hurt);
    openOv(`<div class="card list"><h2>🐾 Deine Arten</h2><p style="opacity:.85;font-size:14px">Das sind die Arten aus deinem ArtenDex. Vor jedem Duell wählst du deinen Starter und bis zu 2 davon. Durch Siege steigen sie im Level. Neue Arten fängst du nur draußen mit einem Foto.</p>
      ${G.exhausted?'<p><span class="tag red">Dein Team ist erschöpft – ab in die Naturschutzstation!</span></p>':hurt.size?`<p><span class="tag red">🩹 ${hurt.size} verletzt – Pfleger Ole hilft</span></p>`:''}
      <p style="margin:10px 0 4px;font-weight:800">Deine Spielfigur</p><div class="chs">${Object.entries(PCH).map(([k,c])=>`<button class="btn sm ${(G.char||'wanderer')===k?'gold':''}" data-ch="${k}">${c.e} ${c.n}</button>`).join('')}</div>
      <p style="margin:12px 0 0;font-weight:800">Dein Team</p><div class="ag">${SI?`<button class="st" data-st="1"><span class="ph" style="background-image:url('${esc(api.stImg(SI.id,SI.g))}')"></span><b>${esc(SI.name)}</b><small>Starter · Lv ${SI.lv}</small></button>`:''}
      ${A.map(s=>`<button data-sci="${esc(s.sci)}" class="${hurt.has(s.sci)?'hurt':''}"><span class="ph" data-ph="${esc(s.sci)}">${GE[s.g]||'🌿'}</span>${hurt.has(s.sci)?'<span class="hu">🩹</span>':''}<b>${esc(s.de)}</b><small>Lv ${lv(s.sci)}</small></button>`).join('')||'<p style="grid-column:1/-1">Noch keine Funde. Geh raus und fotografiere deine erste Art!</p>'}</div>
      <div class="btns"><button class="btn gold" data-c="1">Zurück zur Wiese</button></div></div>`);
    ov.querySelectorAll('[data-ph]').forEach(el=>picInto(el,el.dataset.ph));
    ov.onclick=async e=>{if(e.target.closest('[data-c]')){closeOv();return}const c=e.target.closest('[data-ch]');if(c){if(c.dataset.ch===(G.char||'wanderer'))return;c.textContent='⏳ lädt …';try{await setPlayer(c.dataset.ch)}catch(x){toast('Figur konnte nicht geladen werden')}tiere();return}const b=e.target.closest('[data-sci]');if(b)api.detail(b.dataset.sci)};
  }
  function menu(){
    const mus=api.music?api.music():true;
    openOv(`<div class="card list r-menu"><h2>⏸️ Pause</h2><div class="btns">
      <button class="btn gold" data-m="go">▶ Weiterspielen</button>
      <button class="btn" data-m="quests">📖 Questbuch</button>
      ${G.map?'<button class="btn" data-m="map">🗺️ Karte</button>':''}
      <button class="btn" data-m="tiere">🐾 Deine Arten &amp; Spielfigur</button>
      <button class="btn" data-m="mus">${mus?'🔊 Musik und Töne: an':'🔇 Musik und Töne: aus'}</button>
      <button class="btn green" data-m="home">🏠 Zurück zum Hauptmenü</button></div>
      <p style="font-size:12.5px;opacity:.8;margin-top:10px">Dein Fortschritt wird automatisch gespeichert.</p></div>`);
    ov.onclick=e=>{const b=e.target.closest('[data-m]');if(!b)return;const m=b.dataset.m;
      if(m==='go')closeOv();else if(m==='quests'){closeOv();questBook()}else if(m==='map'){closeOv();showMap()}else if(m==='tiere'){closeOv();tiere()}
      else if(m==='mus'){api.music&&api.music(true);menu()}else if(m==='home'){closeOv();quit()}};
  }
  host.querySelector('.r-cam').addEventListener('click',()=>{if(busy)return;snd('tick');api.observe&&api.observe()});
  host.querySelector('.r-top').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b||busy&&b.dataset.r!=='exit')return;
    if(b.dataset.r==='menu')menu();else if(b.dataset.r==='exit')quit();else if(b.dataset.r==='quests')questBook();else if(b.dataset.r==='map')showMap();else if(b.dataset.r==='cam'){snd('tick');api.observe&&api.observe()}else tiere()});

  // ---------- Darstellung ----------
  step('Starte 3D-Grafik …');const MOB=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const R=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});
  R.setPixelRatio(Math.min(devicePixelRatio||1,2));
  cv.addEventListener('webglcontextlost',e=>{e.preventDefault();showErr('Die 3D-Grafik wurde vom Handy beendet (zu wenig Grafikspeicher). Schließe andere Apps/Tabs und starte die Reise neu.')});R.outputColorSpace=THREE.SRGBColorSpace;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.05;
  R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;
  const C=new THREE.PerspectiveCamera(42,1,.1,200);
  const loader=new GLTFLoader();
  step('Lade 3D-Modelle …');let nL=0;const [kit,wan,sta,bru,lea,linG,miaG,oleG,jonG]=await Promise.all(['3d/natur.glb','3d/wanderer.glb','3d/station.glb','3d/entdecker.glb','3d/insektenforscherin.glb','3d/prof-linde.glb','3d/ranger-mia.glb','3d/pfleger-ole.glb','3d/rivale-jonas.glb'].map(u=>loader.loadAsync(u).then(r=>{step(`Lade 3D-Modelle … ${++nL}/9`);return r}).catch(e=>{throw new Error(u+': '+(e&&e.message||e))})));
  step('Baue die Wiese …');
  if(!alive)return;
  const KM={};kit.scene.traverse(o=>{if(o.isMesh){let n=o;while(n.parent&&n.parent!==kit.scene)n=n.parent;KM[n.name]=o}});
  const WIND={value:0};
  function inst(scene,name,list,{scale=1,shadow=true,wind=0}={}){
    const m=KM[name];if(!m||!list.length)return null;
    const mat=m.material.clone();
    if(wind){mat.onBeforeCompile=sh=>{sh.uniforms.uT=WIND;sh.vertexShader='uniform float uT;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      float ph=instanceMatrix[3].x*.6+instanceMatrix[3].z*.4; float hh=max(position.z,position.y); transformed.x+=sin(uT*2.2+ph)*${wind.toFixed(3)}*hh; transformed.z+=cos(uT*1.7+ph)*${(wind*.6).toFixed(3)}*hh;`)}}
    const im=new THREE.InstancedMesh(m.geometry,mat,list.length);const d=new THREE.Object3D();
    list.forEach((p,i)=>{d.position.set(p[0],p[4]||0,p[1]);d.rotation.set(0,p[2]??rnd(0,6.28),0);d.scale.setScalar((p[3]??1)*scale);d.updateMatrix();im.setMatrixAt(i,d.matrix)});
    im.castShadow=shadow;im.receiveShadow=true;scene.add(im);return im;
  }
  function label(text,col='#fff',bg='#2e9a45',w=3.4){const c=document.createElement('canvas');c.width=512;c.height=128;const x=c.getContext('2d');x.fillStyle=bg;x.beginPath();x.moveTo(48,8);x.arcTo(504,8,504,120,40);x.arcTo(504,120,8,120,40);x.arcTo(8,120,8,8,40);x.arcTo(8,8,504,8,40);x.closePath();x.fill();x.fillStyle=col;let fs=52;do{x.font=`bold ${fs}px system-ui,sans-serif`;fs-=2}while(x.measureText(text).width>460&&fs>20);x.textAlign='center';x.textBaseline='middle';x.fillText(text,256,68);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false}));s.scale.set(w,w/4,1);s.renderOrder=5;return s}
  // Figuren aus dem Wanderer-Modell (Hüfte festhalten, damit die Figur auf der Stelle läuft)
  wan.animations.forEach(cl=>cl.tracks.forEach(t=>{if(/Hips\.position$/.test(t.name)){const v=t.values,x0=v[0],z0=v[2];for(let i=0;i<v.length;i+=3){v[i]=x0;v[i+2]=z0}}}));
  const SWAG=wan.animations.find(c=>c.name==='swagger');
  function figure(h,tint){const fig=skClone(wan.scene);fig.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;if(tint){o.material=o.material.clone();o.material.color=new THREE.Color(tint)}}});
    const b=new THREE.Box3().setFromObject(fig);fig.scale.setScalar(h/(b.max.y-b.min.y));const b2=new THREE.Box3().setFromObject(fig);fig.position.y-=b2.min.y;const g=new THREE.Group();g.add(fig);return {g,fig}}
  // Schrittlänge messen (Fuß am Boden gleitet nach hinten) und Ruhepose finden (beide Füße nebeneinander)
  let IDLE_T=0,NAT=1.05;
  {const f=figure(1.7);const mx=new THREE.AnimationMixer(f.fig);mx.clipAction(SWAG).play();let lf,rf;f.fig.traverse(o=>{if(/LeftFoot$/.test(o.name))lf=o;if(/RightFoot$/.test(o.name))rf=o});
    if(lf&&rf){const a=new THREE.Vector3(),b=new THREE.Vector3();let best=1e9,prev=null;const N=60,D=SWAG.duration;let vs=0,vn=0;
      for(let i=0;i<=N;i++){mx.setTime(D*i/N);f.g.updateMatrixWorld(true);lf.getWorldPosition(a);rf.getWorldPosition(b);const d=Math.abs(a.z-b.z);if(d<best){best=d;IDLE_T=D*i/N}
        if(prev){const lo=a.y<b.y?[a,prev[0]]:[b,prev[1]];const v=(lo[1].z-lo[0].z)/(D/N);if(v>0){vs+=v;vn++}}prev=[a.clone(),b.clone()]}
      if(vn){const n=vs/vn;if(n>.3&&n<3)NAT=n}}}
  const NPCS=[];
  function fitFig(fig,h){fig.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false}});const b=new THREE.Box3().setFromObject(fig);fig.scale.setScalar(h/(b.max.y-b.min.y));const b2=new THREE.Box3().setFromObject(fig);fig.position.y-=b2.min.y;const g=new THREE.Group();g.add(fig);return {g,fig}}
  function npcModel(gl,h=1.72){const fig=gl.scene;fig.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false}});
    const b=new THREE.Box3().setFromObject(fig);fig.scale.setScalar(h/(b.max.y-b.min.y));const b2=new THREE.Box3().setFromObject(fig);fig.position.y-=b2.min.y;const g=new THREE.Group();g.add(fig);
    const f={g,fig,sy:fig.scale.y,ph:Math.random()*6,h,stride:NAT*h/1.7};
    try{const clip=retarget(wan.scene,SWAG,fig);f.mx=new THREE.AnimationMixer(fig);f.wa=f.mx.clipAction(clip);f.wa.play();f.wa.timeScale=0;f.wa.time=IDLE_T;f.mx.update(0)}catch(e){console.warn(e)}
    f.bn=idleBones(fig);NPCS.push(f);return f}
  // Knochen für die Leerlauf-Bewegung (Mixamo- oder Tripo-Skelett)
  function idleBones(root){const B={};const nm=o=>o.name.replace(/^mixamorig[:_]?/,'');
    root.traverse(o=>{if(!o.isBone)return;const n=nm(o);
      if(/^(Hips|Hip)$/.test(n))B.hips=B.hips||o;if(/^(Spine1|Spine01)$/.test(n))B.spine=o;if(/^(Spine2|Spine02)$/.test(n))B.chest=o;if(/^(Neck|NeckTwist01)$/.test(n))B.neck=o;if(/^Head$/.test(n))B.head=o;
      if(/^(LeftArm|L_Upperarm)$/.test(n))B.la=o;if(/^(RightArm|R_Upperarm)$/.test(n))B.ra=o;if(/^(LeftForeArm|L_Forearm)$/.test(n))B.lf=o;if(/^(RightForeArm|R_Forearm)$/.test(n))B.rf=o});return B}
  const _q=new THREE.Quaternion(),_pq=new THREE.Quaternion(),_ax=new THREE.Vector3();
  function rotW(bone,axis,ang){if(!bone||!bone.parent||!ang)return;bone.parent.getWorldQuaternion(_pq).invert();_ax.copy(axis).applyQuaternion(_pq).normalize();_q.setFromAxisAngle(_ax,ang);bone.quaternion.premultiply(_q);bone.updateMatrixWorld(true)}
  const UP=new THREE.Vector3(0,1,0),_rt=new THREE.Vector3(),_fw=new THREE.Vector3();
  function idleMove(f,t,look){const B=f.bn;if(!B)return;const ry=f.g.rotation.y,ph=f.ph;_rt.set(Math.cos(ry),0,-Math.sin(ry));_fw.set(Math.sin(ry),0,Math.cos(ry));f.g.updateMatrixWorld(true);
    // Gewicht verlagern, atmen, umschauen, Arme leicht bewegen
    rotW(B.hips,_fw,.035*Math.sin(t*.45+ph));rotW(B.spine,_fw,-.03*Math.sin(t*.45+ph));
    rotW(B.spine,_rt,.025*Math.sin(t*1.7+ph));rotW(B.chest,_rt,.02*Math.sin(t*1.7+ph+.5));
    const yaw=look!=null?look:.45*Math.sin(t*.31+ph)+.18*Math.sin(t*.83+ph*2);rotW(B.neck,UP,yaw*.4);rotW(B.head,UP,yaw*.6);rotW(B.head,_rt,.06*Math.sin(t*.6+ph)+(look!=null?-.04:0));
    rotW(B.la,_rt,.05*Math.sin(t*1.7+ph));rotW(B.ra,_rt,-.05*Math.sin(t*1.7+ph+.3));rotW(B.lf,_rt,.04*Math.sin(t*.9+ph));rotW(B.rf,_rt,.04*Math.sin(t*.9+ph+1))}
  function npc(tint,h=1.72){const f=figure(h,tint);const mx=new THREE.AnimationMixer(f.fig);mx.clipAction(SWAG).play();mx.setTime(IDLE_T);f.sy=f.fig.scale.y;f.ph=Math.random()*6;NPCS.push(f);return f}

  // ---------- Welt draußen ----------
  const OUT={scene:new THREE.Scene(),obst:[],acts:[],bounds:[-26.5,26.5,-26.5,26.5]};
  const IN ={scene:new THREE.Scene(),obst:[],acts:[],bounds:[-4.4,4.4,-3.2,3.8]};
  {const c=document.createElement('canvas');c.width=2;c.height=256;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,'#5aa9f0');g.addColorStop(.55,'#a9dbff');g.addColorStop(1,'#e8f6ff');x.fillStyle=g;x.fillRect(0,0,2,256);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;OUT.scene.background=t}
  OUT.scene.fog=new THREE.Fog(0xcfeaff,30,64);
  OUT.scene.add(new THREE.HemisphereLight(0xe8f4ff,0x4a6b2a,1.55));
  const sun=new THREE.DirectionalLight(0xfff1d6,2.5);sun.castShadow=true;sun.shadow.mapSize.set(MOB?1024:2048,MOB?1024:2048);sun.shadow.bias=-.0004;
  Object.assign(sun.shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:1,far:60});OUT.scene.add(sun,sun.target);
  const WS=28;
  const ZONES=[{x:6.5,z:5,r:4.2},{x:-8,z:-5,r:4.6},{x:7,z:-13,r:4},{x:-3.5,z:-18,r:3.2}];
  const POND={x:13,z:-3,r:4.2},STATION={x:-9,z:9},RANGER={x:1.6,z:-9},PROF={x:1.7,z:17},GATE={x:0,z:-23.2};
  const PATH=[[0,24],[0,15],[-1,10],[-5,9.5],[-8,9.2],[-1,10],[1,3],[0.5,-4],[0,-9],[-1,-14],[0,-24]];
  {const N=1024,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d');
    const P=(wx,wz)=>[(wx+WS)/(2*WS)*N,(wz+WS)/(2*WS)*N];
    x.fillStyle='#6fb447';x.fillRect(0,0,N,N);
    for(let i=0;i<9000;i++){x.fillStyle=pick(['#7cc04f','#65a842','#5f9d3c','#86c95a','#74b84a']);x.globalAlpha=.35;x.beginPath();x.arc(Math.random()*N,Math.random()*N,rnd(2,9),0,7);x.fill()}
    x.globalAlpha=1;
    for(const z of ZONES){const [cx,cy]=P(z.x,z.z),r=z.r/(2*WS)*N;const g=x.createRadialGradient(cx,cy,r*.2,cx,cy,r*1.15);g.addColorStop(0,'#3f7f2a');g.addColorStop(.8,'#4a8a31');g.addColorStop(1,'rgba(74,138,49,0)');x.fillStyle=g;x.beginPath();x.arc(cx,cy,r*1.15,0,7);x.fill()}
    {const [cx,cy]=P(POND.x,POND.z),r=POND.r/(2*WS)*N;x.fillStyle='#8a7a4f';x.beginPath();x.arc(cx,cy,r*1.12,0,7);x.fill()}
    x.lineCap='round';x.lineJoin='round';
    for(const [w,col,a] of [[44,'#b99b62',.6],[34,'#d9bf86',1],[20,'#e6cf9a',.55]]){x.strokeStyle=col;x.globalAlpha=a;x.lineWidth=w;x.beginPath();PATH.forEach((p,i)=>{const [px,py]=P(p[0],p[1]);i?x.lineTo(px,py):x.moveTo(px,py)});x.stroke()}
    x.globalAlpha=1;
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
    OUT.mapCan=c;OUT.ground=new THREE.Mesh(new THREE.PlaneGeometry(WS*2,WS*2),new THREE.MeshStandardMaterial({map:t,roughness:1}));OUT.ground.rotation.x=-Math.PI/2;OUT.ground.receiveShadow=true;OUT.scene.add(OUT.ground)}
  {const o=new THREE.Mesh(new THREE.RingGeometry(WS,WS*3,48),new THREE.MeshStandardMaterial({color:0x5f9d3c,roughness:1}));o.rotation.x=-Math.PI/2;o.position.y=-.01;OUT.scene.add(o)}
  {const w=new THREE.Mesh(new THREE.CircleGeometry(POND.r,48),new THREE.MeshStandardMaterial({color:0x3a8fd8,roughness:.15,metalness:.1,transparent:true,opacity:.92}));w.rotation.x=-Math.PI/2;w.position.set(POND.x,.03,POND.z);OUT.scene.add(w)}
  OUT.obst.push({x:POND.x,z:POND.z,r:POND.r+.2});
  const nearPath=(x,z,d)=>{for(let i=1;i<PATH.length;i++){const a=PATH[i-1],b=PATH[i];const vx=b[0]-a[0],vz=b[1]-a[1],L=vx*vx+vz*vz;let t=((x-a[0])*vx+(z-a[1])*vz)/L;t=Math.max(0,Math.min(1,t));if(Math.hypot(x-a[0]-vx*t,z-a[1]-vz*t)<d)return true}return false};
  const inZone=(x,z)=>ZONES.find(q=>Math.hypot(x-q.x,z-q.z)<q.r);
  const blockedAt=(W,x,z,rad)=>W.obst.some(o=>o.r?Math.hypot(x-o.x,z-o.z)<o.r+rad:(x>o.b[0]-rad&&x<o.b[2]+rad&&z>o.b[1]-rad&&z<o.b[3]+rad));
  const O=OUT.scene;
  // Naturschutzstation
  const st=sta.scene;st.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
  let DOOR;
  {const b=new THREE.Box3().setFromObject(st),sz=b.getSize(new THREE.Vector3());st.scale.setScalar(4.6/Math.max(sz.x,sz.z));const b2=new THREE.Box3().setFromObject(st);st.position.set(STATION.x-(b2.min.x+b2.max.x)/2,-b2.min.y,STATION.z-(b2.min.z+b2.max.z)/2);O.add(st);
    const b3=new THREE.Box3().setFromObject(st);OUT.obst.push({b:[b3.min.x+.2,b3.min.z+.2,b3.max.x-.2,b3.max.z-.2]});DOOR={x:STATION.x,z:b3.max.z+.75}}
  {const m=new THREE.Mesh(new THREE.PlaneGeometry(1.4,.9),new THREE.MeshStandardMaterial({color:0x9a3b2b,roughness:1}));m.rotation.x=-Math.PI/2;m.position.set(DOOR.x,.02,DOOR.z-.15);O.add(m)}
  {const l=label('🏥 Naturschutzstation');l.position.set(STATION.x,4.5,STATION.z);O.add(l)}
  // Bäume, Büsche, Steine, Gras, Blumen
  const trees={K_Tree_01:[],K_Tree_01_1:[],K_Tree_02:[],K_Tree_02_1:[],K_Tree_03:[],K_Tree_05:[],K_Tree_05_3:[]};const tn=Object.keys(trees);
  for(let a=0;a<360;a+=7){const r=WS-rnd(1.5,4.5),x=Math.cos(a*Math.PI/180)*r,z=Math.sin(a*Math.PI/180)*r;if(Math.abs(x)<3.4&&Math.abs(z)>20)continue;trees[pick(tn)].push([x,z,undefined,rnd(1.5,2.3)]);OUT.obst.push({x,z,r:.6})}
  for(const [x,z,n] of [[-14,-2,'K_Tree_05_3'],[-15,3,'K_Tree_05'],[16,9,'K_Tree_05'],[-6,-25,'K_Tree_02'],[19,-14,'K_Tree_01'],[-18,-15,'K_Tree_05_3'],[9,17,'K_Tree_05']]){trees[n].push([x,z,undefined,rnd(1.8,2.2)]);OUT.obst.push({x,z,r:.7})}
  for(const n of tn)inst(O,n,trees[n]);
  const MAPTREES=tn.flatMap(n=>trees[n]);
  const bush=[],bush2=[],stone=[],stone2=[];
  for(let i=0;i<26;i++){const a=rnd(0,6.28),r=rnd(15,WS-4),x=Math.cos(a)*r,z=Math.sin(a)*r;if(nearPath(x,z,2.5)||blockedAt(OUT,x,z,1))continue;(i%2?bush:bush2).push([x,z,undefined,rnd(.9,1.4)]);OUT.obst.push({x,z,r:.7})}
  for(const [x,z] of [[10,1.5],[16,-6.5],[9.5,-6],[-5.5,14],[-12.8,12.5]]){bush.push([x,z,undefined,rnd(.8,1.1)]);OUT.obst.push({x,z,r:.6})}
  for(let i=0;i<10;i++){const x=rnd(-WS+4,WS-4),z=rnd(-WS+4,WS-4);if(nearPath(x,z,2)||blockedAt(OUT,x,z,1.2)||inZone(x,z))continue;(i%2?stone:stone2).push([x,z,undefined,rnd(.35,.6)]);OUT.obst.push({x,z,r:.55})}
  const MAPBUSH=[...bush,...bush2];
  inst(O,'K_Bush_01',bush,{scale:1.1});inst(O,'K_Bush_02_1',bush2,{scale:.9});inst(O,'K_Stone_03',stone);inst(O,'K_Stone_02',stone2);
  const grass=[];for(const q of ZONES){const n=Math.round(q.r*q.r*9);for(let i=0;i<n;i++){const a=rnd(0,6.28),r=Math.sqrt(Math.random())*q.r;grass.push([q.x+Math.cos(a)*r,q.z+Math.sin(a)*r,undefined,rnd(1.7,2.6)])}}
  inst(O,'K_Grass_01',grass,{shadow:false,wind:.05});
  const tuft=[];for(let i=0;i<260;i++){const x=rnd(-WS+2,WS-2),z=rnd(-WS+2,WS-2);if(nearPath(x,z,1.4)||blockedAt(OUT,x,z,.3))continue;tuft.push([x,z,undefined,rnd(.6,1)])}
  inst(O,'K_Grass_01',tuft,{shadow:false,wind:.04});
  const FL=['K_Flover_01','K_Flover_01_2','K_Flover_01_3','K_Flover_01_4','K_Flover_02','K_Flover_03_3'];const fl={};FL.forEach(n=>fl[n]=[]);
  for(let i=0;i<340;i++){const x=rnd(-WS+2,WS-2),z=rnd(-WS+2,WS-2);if(nearPath(x,z,1.3)||blockedAt(OUT,x,z,.2))continue;fl[pick(FL)].push([x,z,undefined,rnd(.8,1.25)])}
  for(const n in fl)inst(O,n,fl[n],{shadow:false,wind:.03});
  inst(O,'K_Mushroom_03',[[-16,-10],[-17.5,-9],[15,13],[-11,-20]].map(p=>[...p,undefined,1.6]));
  // Holzschilder
  const woodM=new THREE.MeshStandardMaterial({color:0x8a5a2b,roughness:.9});
  function sign(x,z,ry,title){const g=new THREE.Group();const post=new THREE.Mesh(new THREE.BoxGeometry(.13,1.2,.13),woodM);post.position.y=.6;
    const c=document.createElement('canvas');c.width=256;c.height=128;const k=c.getContext('2d');k.fillStyle='#e6c792';k.fillRect(0,0,256,128);k.strokeStyle='#8a5a2b';k.lineWidth=10;k.strokeRect(5,5,246,118);k.fillStyle='#4a2c10';k.font='bold 32px system-ui,sans-serif';k.textAlign='center';k.textBaseline='middle';
    const L=title.split('\n');L.forEach((t,i)=>k.fillText(t,128,64+(i-(L.length-1)/2)*38));const tx=new THREE.CanvasTexture(c);tx.colorSpace=THREE.SRGBColorSpace;const fm=new THREE.MeshStandardMaterial({map:tx});
    const board=new THREE.Mesh(new THREE.BoxGeometry(1.25,.62,.08),[woodM,woodM,woodM,woodM,fm,fm]);board.position.y=1.2;
    g.add(post,board);g.position.set(x,0,z);g.rotation.y=ry;g.traverse(o=>{if(o.isMesh)o.castShadow=true});O.add(g);OUT.obst.push({x,z,r:.35})}
  const SIGNS=[
    {id:'sign1',x:2.3,z:11.2,ry:-.3,title:'Kreuzung\nWiesental',pages:['<b>Kreuzung Wiesental</b><br>← Naturschutzstation<br>↑ Ranger-Hütte · Waldweg','<b>Tipp:</b> Im hohen, dunklen Gras verstecken sich Tiere und Pflanzen. Lauf hindurch – irgendwann raschelt es!']},
    {id:'teich',x:8.6,z:-.4,ry:-1.1,title:'Teich',pages:['<b>Teich – bitte nicht betreten!</b><br>Hier leben Frösche, Libellen und Wasserläufer. Am Ufer wächst Schilf, in dem Vögel brüten.']},
    {id:'blumen',x:-2.6,z:1.5,ry:.4,title:'Wusstest du?',pages:['Eine bunte Blumenwiese ernährt hunderte Insektenarten. Wird eine Wiese zu oft gemäht, finden Bienen und Schmetterlinge kein Futter mehr.','Darum ist ein ungemähter Wildblumen-Streifen auf dem Schulhof echter Artenschutz!']},
    {id:'wald',x:2.6,z:-21.8,ry:0,title:'Zum Wald 🌲',pages:['<b>Zum Wald</b><br>Durchgang nur mit Wiesen-Orden. Fordere Ranger Mia heraus!']},
  ];
  SIGNS.forEach(s=>{sign(s.x,s.z,s.ry,s.title);OUT.acts.push({id:s.id,x:s.x,z:s.z+.7,r:1.9,label:'📜 Lesen',run:async()=>{await talk('Schild',s.pages,{sign:true});if(s.id==='sign1')questDone('schild')}})});
  // Zaun vor dem Wald
  const fence=new THREE.Group();{for(let x=-3.6;x<=3.61;x+=1.2){const p=new THREE.Mesh(new THREE.BoxGeometry(.14,1,.14),woodM);p.position.set(x,.5,0);fence.add(p)}for(const y of [.35,.75]){const r=new THREE.Mesh(new THREE.BoxGeometry(7.4,.1,.08),woodM);r.position.set(0,y,0);fence.add(r)}fence.position.set(GATE.x,0,GATE.z);fence.traverse(o=>{if(o.isMesh)o.castShadow=true});O.add(fence)}
  const fenceOb={b:[-3.8,GATE.z-.25,3.8,GATE.z+.25]};
  function fenceSync(){const open=G.orden.includes('Wiese');fence.visible=!open;const i=OUT.obst.indexOf(fenceOb);if(open&&i>=0)OUT.obst.splice(i,1);if(!open&&i<0)OUT.obst.push(fenceOb)}
  fenceSync();
  // Figuren
  const prof=npcModel(linG,1.66);prof.g.position.set(PROF.x,0,PROF.z);prof.g.rotation.y=-1.6;O.add(prof.g);OUT.obst.push({x:PROF.x,z:PROF.z,r:.45});
  {const l=label('Prof. Linde','#3a2400','#ffe7a8',2.4);l.position.set(PROF.x,2.25,PROF.z);O.add(l)}
  const rang=npcModel(miaG,1.72);rang.g.position.set(RANGER.x,0,RANGER.z);rang.g.rotation.y=-1.3;O.add(rang.g);OUT.obst.push({x:RANGER.x,z:RANGER.z,r:.45});
  {const l=label('Ranger Mia','#fff','#2f6fbf',2.4);l.position.set(RANGER.x,2.3,RANGER.z);O.add(l);rang.lab=l;rang.ly=2.3}rang.ob=OUT.obst[OUT.obst.length-1];rang.path=[[RANGER.x,RANGER.z],[2.2,-12.2],[2.4,-6.4]];
  OUT.acts.push({id:'prof',x:PROF.x,z:PROF.z,r:2,label:'💬 Sprechen',face:prof,run:talkProf});
  OUT.acts.push(rang.act={id:'ranger',x:RANGER.x,z:RANGER.z,r:2,label:'💬 Sprechen',face:rang,run:talkRanger});
  const BRUNO={x:-1.9,z:GATE.z+1.9},LEA={x:-5,z:2.8};
  const bruno=npcModel(bru,1.8);bruno.g.position.set(BRUNO.x,0,BRUNO.z);O.add(bruno.g);OUT.obst.push({x:BRUNO.x,z:BRUNO.z,r:.45});
  {const l=label('Förster Bruno','#fff','#5a3a1a',2.4);l.position.set(BRUNO.x,2.35,BRUNO.z);O.add(l)}
  const leaF=npcModel(lea,1.62);leaF.g.position.set(LEA.x,0,LEA.z);leaF.g.rotation.y=.6;O.add(leaF.g);OUT.obst.push({x:LEA.x,z:LEA.z,r:.45});
  {const l=label('Insektenforscherin Lea','#fff','#1f7a8c',3);l.position.set(LEA.x,2.15,LEA.z);O.add(l);leaF.lab=l;leaF.ly=2.15}leaF.ob=OUT.obst[OUT.obst.length-1];leaF.path=[[LEA.x,LEA.z],[-6.8,4.2],[-6.2,1.2],[-3.9,4.6]];
  const JONAS={x:4.4,z:14.2};const jon=npcModel(jonG,1.66);jon.g.position.set(JONAS.x,0,JONAS.z);jon.g.rotation.y=-1.4;O.add(jon.g);OUT.obst.push({x:JONAS.x,z:JONAS.z,r:.45});
  const RV=()=>G.char==='jonas'?'Kai':'Jonas';const jonLab=label('Rivale '+RV(),'#fff','#d9631e',2.4);jonLab.position.set(JONAS.x,2.25,JONAS.z);O.add(jonLab);jon.lab=jonLab;jon.ly=2.25;jon.ob=OUT.obst[OUT.obst.length-1];jon.path=[[JONAS.x,JONAS.z],[6.6,12.8],[5.6,16.2]];
  const jonCol=[];jon.fig.traverse(o=>{if(o.isMesh){o.material=o.material.clone();jonCol.push([o.material,o.material.color.clone()])}});
  function rivalSync(){const kai=G.char==='jonas';jonCol.forEach(([m,c])=>m.color.copy(kai?new THREE.Color(0x9fb8ff):c));jonLab.material.map=label('Rivale '+RV(),'#fff','#d9631e',2.4).material.map;
    try{for(const k of ['Jonas','Kai'])delete PF[k];PF[RV()]=jon;portraitReset(RV())}catch(e){}}
  OUT.acts.push(jon.act={id:'jonas',x:JONAS.x,z:JONAS.z,r:2,label:'💬 Sprechen',face:jon,run:talkJonas});
  OUT.acts.push({id:'bruno',x:BRUNO.x,z:BRUNO.z,r:2,label:'💬 Sprechen',face:bruno,run:talkBruno});
  OUT.acts.push(leaF.act={id:'lea',x:LEA.x,z:LEA.z,r:2,label:'💬 Sprechen',face:leaF,run:talkLea});
  OUT.acts.push({id:'door',x:DOOR.x,z:DOOR.z,r:1.3,label:'🚪 Eintreten',run:()=>go(IN,{x:0,z:3.1},Math.PI)});

  step('Baue die Naturschutzstation …');
  // ---------- Innenraum der Station ----------
  const I=IN.scene;I.background=new THREE.Color(0x2b2418);
  I.add(new THREE.HemisphereLight(0xfff6e6,0x6b5a40,1.6));
  {const l=new THREE.DirectionalLight(0xfff0d8,1.6);l.position.set(3,7,5);l.castShadow=true;l.shadow.mapSize.set(1024,1024);Object.assign(l.shadow.camera,{left:-6,right:6,top:6,bottom:-6});I.add(l);const p=new THREE.PointLight(0x9affc8,8,6);p.position.set(2.9,1.6,-2.8);I.add(p)}
  {const c=document.createElement('canvas');c.width=512;c.height=512;const x=c.getContext('2d');for(let i=0;i<8;i++){x.fillStyle=['#c99a62','#bf8f58','#d3a46b','#c4945d'][i%4];x.fillRect(0,i*64,512,64);x.fillStyle='#0002';x.fillRect(0,i*64+62,512,2);for(let k=0;k<3;k++)x.fillRect((i*137+k*181)%512,i*64,2,64)}
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(2,2);
    IN.ground=new THREE.Mesh(new THREE.PlaneGeometry(10,8.4),new THREE.MeshStandardMaterial({map:t,roughness:.8}));IN.ground.rotation.x=-Math.PI/2;IN.ground.receiveShadow=true;I.add(IN.ground)}
  const wallM=new THREE.MeshStandardMaterial({color:0xf3ead6,roughness:.95}),trimM=new THREE.MeshStandardMaterial({color:0x5a9a6a});
  for(const [w,h,d,x,y,z] of [[10,3.2,.25,0,1.6,-4.2],[.25,3.2,8.4,-5,1.6,0],[.25,3.2,8.4,5,1.6,0]]){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wallM);m.position.set(x,y,z);m.receiveShadow=true;I.add(m)}
  for(const [w,d,x,z] of [[10,.3,0,-4.05],[.3,8.4,-4.85,0],[.3,8.4,4.85,0]]){const m=new THREE.Mesh(new THREE.BoxGeometry(w,.35,d),trimM);m.position.set(x,.17,z);I.add(m)}
  {const c=new THREE.Mesh(new THREE.BoxGeometry(3.4,1,.8),new THREE.MeshStandardMaterial({color:0x6fbf7f}));c.position.set(-.6,.5,-1.7);c.castShadow=c.receiveShadow=true;I.add(c);
   const t=new THREE.Mesh(new THREE.BoxGeometry(3.6,.08,1),new THREE.MeshStandardMaterial({color:0xffffff}));t.position.set(-.6,1.04,-1.7);I.add(t);IN.obst.push({b:[-2.4,-2.2,1.2,-1.2]})}
  const healSph=[];{const base=new THREE.Mesh(new THREE.BoxGeometry(1.5,.9,.9),new THREE.MeshStandardMaterial({color:0xdfe7ee,metalness:.3,roughness:.4}));base.position.set(2.9,.45,-3.3);base.castShadow=true;I.add(base);
   for(let i=0;i<3;i++){const s=new THREE.Mesh(new THREE.SphereGeometry(.17,20,16),new THREE.MeshStandardMaterial({color:0x6fffb0,emissive:0x2aff8a,emissiveIntensity:.6}));s.position.set(2.45+i*.45,1.02,-3.3);I.add(s);healSph.push(s)}
   IN.obst.push({b:[2.1,-3.8,3.7,-2.8]})}
  {const k=(t1,t2,col)=>{const c=document.createElement('canvas');c.width=512;c.height=340;const x=c.getContext('2d');x.fillStyle=col;x.fillRect(0,0,512,340);x.fillStyle='#fff';x.font='bold 46px system-ui,sans-serif';x.textAlign='center';x.fillText(t1,256,110);x.font='32px system-ui,sans-serif';t2.split('\n').forEach((l,i)=>x.fillText(l,256,185+i*44));const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return new THREE.MeshStandardMaterial({map:t})};
   const p1=new THREE.Mesh(new THREE.PlaneGeometry(2.4,1.6),k('💚 Naturschutzstation','Verletzte Tiere?\nWir pflegen sie gesund!','#2e9a45'));p1.position.set(-1.6,2.1,-4.06);I.add(p1);
   const p2=new THREE.Mesh(new THREE.PlaneGeometry(1.8,1.2),k('Wer frisst wen?','Vogel → Insekt\nInsekt → Pflanze','#2f6fbf'));p2.rotation.y=-Math.PI/2;p2.position.set(4.86,1.9,.6);I.add(p2)}
  inst(I,'K_Bush_01',[[-4.3,-3.5,0,.7],[4.3,2.9,0,.6]]);inst(I,'K_Flover_01_2',[[-.2,-1.7,0,.9,1.08],[-1.7,-1.7,0,.8,1.08]],{shadow:false});
  IN.obst.push({x:-4.3,z:-3.5,r:.6},{x:4.3,z:2.9,r:.5});
  const ole=npcModel(oleG,1.8);ole.g.position.set(-.6,0,-2.75);I.add(ole.g);
  {const l=label('Pfleger Ole','#fff','#2e9a45',2.4);l.position.set(-.6,2.25,-2.75);I.add(l)}
  {const m=new THREE.Mesh(new THREE.PlaneGeometry(1.5,.8),new THREE.MeshStandardMaterial({color:0x9a3b2b}));m.rotation.x=-Math.PI/2;m.position.set(0,.01,3.75);I.add(m)}
  IN.acts.push({id:'ole',x:-.6,z:-.9,r:1.6,label:'💬 Sprechen',face:ole,run:talkOle});
  IN.acts.push({id:'exit',x:0,z:3.6,r:1,label:'🚪 Hinausgehen',run:()=>go(OUT,{x:DOOR.x,z:DOOR.z+.7},0)});

  // ---------- Porträts für Gespräche ----------
  const PF={'Prof. Linde':prof,'Ranger Mia':rang,'Pfleger Ole':ole,'Förster Bruno':bruno,'Lea':leaF};PF[RV()]=jon;let portraitReset=()=>{};
  {
   const pC=new THREE.PerspectiveCamera(26,1,.05,30);const cache={};portraitReset=w=>{delete cache[w]};
   portraitOf=who=>{const f=PF[who];if(!f)return null;if(cache[who])return cache[who];
     const sc=f.g.parent;if(!sc)return null;f.g.updateMatrixWorld(true);
     const b=new THREE.Box3().setFromObject(f.g),h=b.max.y-b.min.y,ry=f.g.rotation.y,gp=f.g.position;
     const dx=Math.sin(ry),dz=Math.cos(ry),d=h*1.15;pC.position.set(gp.x+dx*d,h*.8,gp.z+dz*d);pC.lookAt(gp.x,h*.79,gp.z);
     const N=256,W2=cv.width,H2=cv.height,m=Math.min(W2,H2);pC.aspect=W2/H2;pC.fov=W2<H2?26*H2/W2:26;pC.updateProjectionMatrix();
     const vis=[];sc.traverse(o=>{if(o.isSprite&&o.visible){o.visible=false;vis.push(o)}});
     const pv=P&&P.g.visible;if(P)P.g.visible=false;
     R.render(sc,pC);const c=document.createElement('canvas');c.width=c.height=N;c.getContext('2d').drawImage(cv,(W2-m)/2,(H2-m)/2,m,m,0,0,N,N);
     vis.forEach(o=>o.visible=true);if(P)P.g.visible=pv;try{R.render(W.scene,C)}catch(e){}
     try{cache[who]=c.toDataURL('image/jpeg',.88)}catch(e){return null}return cache[who]}}
  // ---------- Spieler ----------
  let P=figure(1.7),mix=new THREE.AnimationMixer(P.fig),walk=mix.clipAction(SWAG);walk.play();walk.timeScale=0;walk.time=IDLE_T;
  const PCH={wanderer:{n:'Wanderer',e:'🧭'},forscherin:{n:'Forscherin',e:'🎒',u:'3d/forscherin.glb',h:1.62},bachforscherin:{n:'Bachforscherin',e:'🥾',u:'3d/bachforscherin.glb',h:1.62},jonas:{n:'Jonas',e:'😎',u:'3d/rivale-jonas.glb',h:1.66}};
  async function setPlayer(id){if(!PCH[id])id='wanderer';let f,clip;
    if(id==='wanderer'){f=figure(1.7);clip=SWAG}else{const gl=await loader.loadAsync(PCH[id].u);f=fitFig(gl.scene,PCH[id].h);clip=retarget(wan.scene,SWAG,gl.scene)}
    const op=P.g.position.clone(),or=P.g.rotation.y,par=P.g.parent;if(par)par.remove(P.g);mix.stopAllAction();
    P=f;P.g.position.copy(op);P.g.rotation.y=or;if(par)par.add(P.g);mix=new THREE.AnimationMixer(P.fig);walk=mix.clipAction(clip);walk.play();walk.timeScale=0;walk.time=IDLE_T;G.char=id;save();try{api.qchar&&api.qchar(id)}catch(e){}try{rivalSync()}catch(e){}}
  const STRIDE=NAT; // Meter pro Sekunde bei normaler Abspielgeschwindigkeit (an der 1,7-m-Figur gemessen)
  let W=G.pos&&G.pos.in?IN:OUT;
  W.scene.add(P.g);
  if(G.char&&G.char!=='wanderer'){step('Lade deine Figur …');try{await setPlayer(G.char)}catch(e){console.warn(e)}}
  if(G.pos&&Number.isFinite(G.pos.x)){P.g.position.set(G.pos.x,0,G.pos.z);P.g.rotation.y=G.pos.ry||0}else{P.g.position.set(0,0,21.5);P.g.rotation.y=Math.PI}
  const qMark=(()=>{const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');x.fillStyle='#ffd766';x.strokeStyle='#a86a00';x.lineWidth=8;x.beginPath();x.arc(64,64,54,0,7);x.fill();x.stroke();x.fillStyle='#3a2400';x.font='bold 92px system-ui,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('!',64,70);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false}));s.scale.set(.6,.6,1);s.renderOrder=6;return s})();
  const mark=new THREE.Mesh(new THREE.RingGeometry(.25,.36,32),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.9}));mark.rotation.x=-Math.PI/2;mark.position.y=.05;mark.visible=false;OUT.scene.add(mark);
  function nearZone(){const p=P.g.position;let b=ZONES[0],d=1e9;for(const z of ZONES){const k=Math.hypot(p.x-z.x,p.z-z.z);if(k<d){d=k;b=z}}return d<b.r?null:{x:b.x,z:b.z,y:1.6}}
  function questTarget(){const id=(QUESTS[G.q]||{}).id;
    if(W===IN)return (id==='station'||G.exhausted||G.hurt.length)?{x:-.6,z:-2.75,y:3.1}:{x:0,z:3.6,y:1.2};
    if(G.exhausted)return {x:DOOR.x,z:DOOR.z,y:2.6};
    if(!G.map&&G.q>0)return {x:PROF.x,z:PROF.z,y:2.8};
    return {prof:{x:PROF.x,z:PROF.z,y:2.8},schild:{x:2.3,z:11.2,y:2.1},forsch:nearZone(),wild:nearZone(),station:{x:DOOR.x,z:DOOR.z,y:2.6},ranger:{x:rang.g.position.x,z:rang.g.position.z,y:2.85},wald:{x:2.6,z:-21.8,y:2.1}}[id]||null}

  // ---------- Szenenwechsel ----------
  let camSnap=true,setupMode=false;
  const savePos=()=>{G.pos={x:+P.g.position.x.toFixed(2),z:+P.g.position.z.toFixed(2),ry:+P.g.rotation.y.toFixed(2),in:W===IN};save()};
  async function go(to,pos,ry){busy=true;stopMove();actB.classList.remove('on');const f=q$('.r-fade');f.classList.add('on');await wait(380);
    W.scene.remove(P.g);W=to;W.scene.add(P.g);P.g.position.set(pos.x,0,pos.z);P.g.rotation.y=ry;camSnap=true;savePos();
    await wait(80);f.classList.remove('on');busy=false;
    if(W===IN&&QUESTS[G.q].id==='station')hint('Sprich mit Pfleger Ole an der Theke',3500)}

  // ---------- Gespräche ----------
  function faceTo(f){const p=P.g.position;f.g.rotation.y=Math.atan2(p.x-f.g.position.x,p.z-f.g.position.z);P.g.rotation.y=Math.atan2(f.g.position.x-p.x,f.g.position.z-p.z)}
  async function giveMap(){
    await talk('Prof. Linde',['Und hier – nimm meine <b>Wiesenkarte</b> 🗺️ mit! Darauf siehst du, wo du bist, wo das hohe Gras wächst und wohin deine nächste Quest führt.','Tippe oben auf 🗺️, um sie aufzuklappen. Viel Glück, Forscherin, Forscher!']);
    G.map=true;save();hud();snd('unlock');toast('🗺️ Du hast die <b>Wiesenkarte</b> bekommen!<br><small>Oben auf 🗺️ tippen</small>',3600);
    const b=q$('[data-r=map]');b.classList.add('pulse');setTimeout(()=>b.classList.remove('pulse'),6000)}
  function showMap(){
    const vw=host.clientWidth,vh=host.clientHeight,land=vw>vh;
    const sz=Math.round(Math.max(220,Math.min(560,land?vh-40:vw*.86,land?vw*.55:vh-200)));
    openOv(`<div class="card list r-mapc"><div class="mapw"><canvas class="r-map" width="${sz*2}" height="${sz*2}" style="width:${sz}px;height:${sz}px"></canvas></div><div class="mapi"><h2>🗺️ Wiesental</h2>
      <p class="leg"><span>🔴 Du</span><span><i class="lq"></i> Quest-Ziel</span><span><i class="lg"></i> hohes Gras</span><span>🏥 Station</span><span>📜 Schild</span></p>
      <p style="font-size:13.5px;opacity:.9">🎯 ${esc(questText())}</p>${W===IN?'<p style="font-size:13px"><b>Du bist gerade in der Naturschutzstation.</b></p>':''}
      <div class="btns"><button class="btn gold" data-c="1">Karte schließen</button></div></div></div>`);
    const cvs=ov.querySelector('.r-map'),x=cvs.getContext('2d'),N=cvs.width,k=N/(2*WS),M=(wx,wz)=>[(wx+WS)*k,(wz+WS)*k];
    let run=true,t0=performance.now();
    const draw=()=>{if(!run||!cvs.isConnected)return;const t=(performance.now()-t0)/1000;
      x.drawImage(OUT.mapCan,0,0,N,N);
      x.fillStyle='rgba(255,250,230,.12)';x.fillRect(0,0,N,N);
      // Wasser
      {const [px,py]=M(POND.x,POND.z);x.fillStyle='#3a8fd8';x.beginPath();x.arc(px,py,POND.r*k,0,7);x.fill()}
      // Bäume, Büsche
      x.fillStyle='#2f6b2a';for(const p of MAPTREES){const [px,py]=M(p[0],p[1]);x.beginPath();x.arc(px,py,(p[3]||1)*.55*k,0,7);x.fill()}
      x.fillStyle='#3f8a35';for(const p of MAPBUSH){const [px,py]=M(p[0],p[1]);x.beginPath();x.arc(px,py,.6*k,0,7);x.fill()}
      // Zaun / Wald
      const [gx,gy]=M(GATE.x,GATE.z);x.strokeStyle=G.orden.includes('Wiese')?'rgba(138,90,43,.35)':'#8a5a2b';x.lineWidth=k*.35;x.setLineDash(G.orden.includes('Wiese')?[k*.5,k*.5]:[]);x.beginPath();x.moveTo(gx-3.8*k,gy);x.lineTo(gx+3.8*k,gy);x.stroke();x.setLineDash([]);
      const fs=Math.round(N*.034);x.textAlign='center';x.textBaseline='middle';
      const lab=(t,px,py,f=fs,bg='rgba(255,255,255,.88)',col='#2b2410')=>{x.font=`bold ${f}px system-ui,sans-serif`;const w=x.measureText(t).width+f*.8;x.fillStyle=bg;x.beginPath();x.moveTo(px-w/2+f*.4,py-f*.75);x.arcTo(px+w/2,py-f*.75,px+w/2,py+f*.75,f*.4);x.arcTo(px+w/2,py+f*.75,px-w/2,py+f*.75,f*.4);x.arcTo(px-w/2,py+f*.75,px-w/2,py-f*.75,f*.4);x.arcTo(px-w/2,py-f*.75,px+w/2,py-f*.75,f*.4);x.fill();x.fillStyle=col;x.fillText(t,px,py+1)};
      lab(G.orden.includes('Wiese')?'🌲 Zum Wald (bald)':'🔒 Wald',gx,gy-fs*1.4,fs*.9);
      // Orte
      {const [px,py]=M(POND.x,POND.z);lab('Teich',px,py,fs*.85,'rgba(255,255,255,.75)')}
      for(const z of ZONES){const [px,py]=M(z.x,z.z);lab('hohes Gras',px,py,fs*.7,'rgba(20,60,15,.55)','#eaffd8')}
      {const [px,py]=M(STATION.x,STATION.z);x.fillStyle='#2f6fbf';x.fillRect(px-2.3*k,py-2.3*k,4.6*k,4.6*k);x.font=`${fs*1.5}px system-ui`;x.fillText('🏥',px,py);lab('Naturschutzstation',px,py+3.6*k,fs*.8)}
      for(const sg of SIGNS){const [px,py]=M(sg.x,sg.z);x.font=`${fs*1.1}px system-ui`;x.fillText('📜',px,py)}
      {const [px,py]=M(PROF.x,PROF.z);x.font=`${fs*1.2}px system-ui`;x.fillText('👩‍🔬',px,py);lab('Prof. Linde',px,py+fs*1.5,fs*.75)}
      {const [px,py]=M(BRUNO.x,BRUNO.z);x.font=`${fs*1.2}px system-ui`;x.fillText('🌲',px,py);lab('Förster Bruno',px,py+fs*1.5,fs*.75)}
      {const [px,py]=M(jon.g.position.x,jon.g.position.z);x.font=`${fs*1.2}px system-ui`;x.fillText('😎',px,py);lab(RV(),px,py+fs*1.5,fs*.75)}
      {const [px,py]=M(leaF.g.position.x,leaF.g.position.z);x.font=`${fs*1.2}px system-ui`;x.fillText('🐞',px,py);lab('Lea',px,py+fs*1.5,fs*.75)}
      {const [px,py]=M(rang.g.position.x,rang.g.position.z);x.font=`${fs*1.2}px system-ui`;x.fillText(G.orden.includes('Wiese')?'🏅':'🧢',px,py);lab('Ranger Mia',px,py+fs*1.5,fs*.75)}
      // Quest-Ziel (pulsierend)
      const qt=W===IN?{x:DOOR.x,z:DOOR.z}:questTarget();
      if(qt&&!(W===IN)){const [px,py]=M(qt.x,qt.z),r=(1.6+.5*Math.sin(t*4))*k;x.strokeStyle='#ffd766';x.lineWidth=k*.45;x.beginPath();x.arc(px,py,r,0,7);x.stroke();x.fillStyle='#ffd766';x.beginPath();x.arc(px,py-r-fs*.9,fs*.7,0,7);x.fill();x.fillStyle='#3a2400';x.font=`bold ${fs}px system-ui`;x.fillText('!',px,py-r-fs*.85)}
      // Spieler
      {const p=W===IN?{x:DOOR.x,z:DOOR.z-1}:P.g.position,[px,py]=M(p.x,p.z),a=W===IN?Math.PI:P.g.rotation.y,dx=Math.sin(a),dy=Math.cos(a),s=k*1.4;
        x.fillStyle='rgba(230,40,40,.25)';x.beginPath();x.arc(px,py,(1.3+.4*Math.sin(t*5))*k*1.4,0,7);x.fill();
        x.fillStyle='#e62828';x.strokeStyle='#fff';x.lineWidth=k*.25;x.beginPath();x.moveTo(px+dx*s*1.2,py+dy*s*1.2);x.lineTo(px-dy*s*.75-dx*s*.6,py+dx*s*.75-dy*s*.6);x.lineTo(px-dx*s*.2,py-dy*s*.2);x.lineTo(px+dy*s*.75-dx*s*.6,py-dx*s*.75-dy*s*.6);x.closePath();x.fill();x.stroke()}
      // Kompass
      lab('N ↑',N-fs*2,fs*1.4,fs*.8);
      requestAnimationFrame(draw)};
    draw();
    ov.onclick=e=>{if(e.target.closest('[data-c]')){run=false;closeOv()}};
  }
  async function talkProf(){
    if(G.q===0){const k=await talk('Prof. Linde',['Hallo! Schön, dass du da bist. Ich bin Professorin Linde und erforsche das Wiesental.','Auf dieser Wiese leben Blumen, Käfer, Bienen, Vögel und sogar Maulwürfe. Aber viele Arten werden seltener – sie brauchen Forscherinnen und Forscher wie dich!'],{buttons:[{t:'Ich helfe gern!',c:'gold'},{t:'Warum werden sie seltener?'}]});
      if(k===1)await talk('Prof. Linde',['Gute Frage! Viele Wiesen werden zu oft gemäht oder zugebaut. Dann fehlen Blüten, Verstecke und Futter.','Und wo weniger Insekten leben, finden auch Vögel, Igel und Fledermäuse weniger zu fressen. Alles hängt zusammen – wie ein Netz.']);
      const a=await talk('Prof. Linde',['Kleine Probe, bevor es losgeht: Was brauchen Bienen und Hummeln auf einer Wiese am meisten?'],{buttons:[{t:'🌼 Viele Blüten'},{t:'🌱 Kurz gemähten Rasen'}]});
      if(a===0){G.fp+=10;save();hud();await talk('Prof. Linde',['Genau richtig! Blüten liefern Nektar und Pollen. +10 FP für dich.'])}else await talk('Prof. Linde',['Nicht ganz! Kurzer Rasen ohne Blüten ist für Bienen wie ein leerer Kühlschrank. Sie brauchen <b>viele Blüten</b>.']);
      await talk('Prof. Linde',['Deine Mission: Lerne die Arten kennen, hilf verletzten Tieren in der Naturschutzstation und besteh die Prüfung bei Ranger Mia. Dann bekommst du den <b>Wiesen-Orden</b> 🏅.','Ganz wichtig: Neue Arten für dein Team fängst du nur <b>draußen in echt</b>. Dafür hast du unten links die <b>📷 Forscher-Kamera</b>: Fotografiere Tiere, Pflanzen und Pilze oder nimm Vogelstimmen auf. Jede echte Art kommt in deinen ArtenDex.','Lies als Erstes das Wegschild an der Kreuzung. Oben siehst du immer deine aktuelle Quest.']);await giveMap();questDone('prof');return}
    if(!G.map){await giveMap();return}
    const Q=QUESTS[G.q];
    await talk('Prof. Linde',G.q>=QI('wald')?['Wahnsinn, der Wiesen-Orden! Ich bin stolz auf dich. Im Wald warten bald neue Abenteuer – bis dahin: Augen auf draußen!']:Q.real?['Jetzt bist du draußen gefragt! Fang mit der App eine echte Wiesenart. Schau dich auf dem Schulhof oder im Park um – Gänseblümchen und Spitzwegerich findest du fast überall.']:[`Deine Aufgabe gerade: <b>${esc(Q.t)}</b>.`,esc(Q.d)]);
  }
  async function talkJonas(){
    if(G.q<1){await talk(RV(),['Hä? Du hast ja noch nicht mal mit Professorin Linde gesprochen. Komm wieder, wenn du ein richtiger Forscher bist!']);return}
    if(G.exhausted){await talk(RV(),['Dein Team ist ja total platt! Geh erst mal zur Naturschutzstation – gegen Erschöpfte kämpfe ich nicht.']);return}
    const first=!G.jonas;
    const k=await talk(RV(),first?[`Na, auch auf Quest? Ich bin ${RV()} – und ich war schon VIEL länger auf dieser Wiese als du!`,'Meine Hummel und mein Wildkaninchen sind unschlagbar. Traust du dich?']:['Revanche? Diesmal gewinne ich – ich hab trainiert!'],{buttons:[{t:'⚔️ Duell!',c:'gold'},{t:'Lieber nicht'}]});
    if(k!==0){await talk(RV(),['Hab ich mir gedacht. Feigling! 😜']);return}
    const r=await duel({lv:1,name:'Rivale '+RV(),foe:['Bombus terrestris','Oryctolagus cuniculus']});
    if(r&&r.win){G.jonas=(G.jonas||0)+1;if(first){G.fp+=40;toast(RV()+' besiegt! +40 FP',3000)}save();hud();await talk(RV(),first?['Was?! Das war bestimmt Glück … Na gut, du bist nicht schlecht. Wir sehen uns wieder!']:['Schon wieder?! Okay, okay … du bist echt gut.'])}
    else if(r&&r.end)await talk(RV(),['Ha! Hab ich doch gesagt. Komm wieder, wenn dein Team fit ist!']);
  }
  async function talkBruno(){
    if(G.orden.includes('Wiese'))await talk('Förster Bruno',['Ah, der Wiesen-Orden! Dann darfst du bald mit in meinen Wald.','Dort leben Eichhörnchen, Spechte, Pilze und Käfer, die nur im Totholz wohnen. Ich bereite gerade alles vor – komm bald wieder!']);
    else{let k=await talk('Förster Bruno',['Grüß dich! Ich bin Förster Bruno und kümmere mich um den Wald hinter diesem Zaun.'],{buttons:[{t:'Was lebt im Wald?'},{t:'Wie komme ich rein?'},{t:'Tschüss!'}]});
      while(k===0||k===1){k=k===0?await talk('Förster Bruno',['Eine ganze Menge! Eichhörnchen, Buntspechte, Waldkäuze, Hirschkäfer und Pilze, die das Holz zersetzen.','Ein einziger alter Baum kann Hunderten Arten ein Zuhause geben – sogar wenn er schon umgefallen ist. Totholz ist voller Leben!'],{buttons:[{t:'Wie komme ich rein?'},{t:'Tschüss!'}]})+1:await talk('Förster Bruno',['Rein lasse ich nur, wer den <b>Wiesen-Orden</b> von Ranger Mia hat. Sie steht weiter unten am Weg. Streng dich an!'],{buttons:[{t:'Was lebt im Wald?'},{t:'Tschüss!'}]})*2;if(k===2)break}}
  }
  async function talkLea(){
    const n=insektStudiert();
    if(G.lea>=2){await talk('Lea',['Danke noch mal für deine Hilfe! Wusstest du, dass Schwebfliegen aussehen wie Wespen, aber gar nicht stechen können? Tarnung ist alles!']);return}
    if(!G.lea){const k=await talk('Lea',['Psst – nicht so laut, hier sitzt ein Marienkäfer! Ich bin Lea und erforsche Insekten.','Insekten sind die fleißigsten Tiere der Wiese: Sie bestäuben Blumen und sind Futter für Vögel, Igel und Spinnen.','Hilfst du mir? Erforsche im hohen Gras <b>zwei Insekten</b> und erzähl mir davon. Dann bekommst du mein Abzeichen!'],{buttons:[{t:'Klar, ich helfe!',c:'gold'},{t:'Vielleicht später'}]});
      if(k!==0){await talk('Lea',['Okay! Ich bin hier bei den Blumen, falls du es dir anders überlegst.']);return}G.lea=1;save();snd('quest');toast('📖 Neue Nebenquest: Erforsche 2 Insekten für Lea');return}
    if(n<2){await talk('Lea',[`Du hast schon ${n} von 2 Insekten erforscht. Lauf weiter durchs hohe Gras – Bienen, Hummeln und Käfer verstecken sich dort!`]);return}
    G.lea=2;G.fp+=50;G.badges.push('Insektenkenner');save();hud();snd('medal');
    await talk('Lea',['Super, zwei Insekten erforscht! Du bist ein echtes Insekten-Ass.','Hier ist mein Abzeichen <b>„Insektenkenner“</b> 🐞 – und 50 Forscherpunkte obendrauf!']);
    toast('🐞 Abzeichen „Insektenkenner“ erhalten! +50 FP',3600);
  }
  async function talkRanger(){
    if(G.orden.includes('Wiese')){await talk('Ranger Mia',['Du hast mich fair besiegt! Der Zaun zum Wald ist offen. Das nächste Gebiet wird gerade vorbereitet – bald geht es weiter.']);return}
    if(G.q<QI('ranger')){await talk('Ranger Mia',['Hallo! Ich bin Ranger Mia und passe auf das Wiesental auf.','Gegen mich kämpft nur, wer die Wiese wirklich kennt. Erledige erst deine Quests.',`Als Nächstes: <b>${esc(QUESTS[G.q].t)}</b>`]);return}
    if(G.exhausted){await talk('Ranger Mia',['Dein Team ist erschöpft. Bring es erst zu Pfleger Ole in die Naturschutzstation!']);return}
    let k=await talk('Ranger Mia',['Du hast die Wiese erforscht – Respekt! Aber kennst du auch die Nahrungsnetze?','Mein Team: Marienkäfer, Grünspecht und Maulwurf. Wer frisst wen? Denk daran, bevor du dein Team wählst!'],{buttons:[{t:'⚔️ Kämpfen!',c:'gold'},{t:'💡 Gib mir einen Tipp'},{t:'Später'}]});
    if(k===1)k=await talk('Ranger Mia',['Na gut, ein Tipp: Der Grünspecht frisst am liebsten Ameisen und andere Insekten. Gegen ihn tun sich Insekten schwer.','Der Maulwurf frisst Würmer und Larven im Boden. Ein Vogel oder eine starke Pflanze kann ihm gut Paroli bieten. Bereit?'],{buttons:[{t:'⚔️ Jetzt kämpfen!',c:'gold'},{t:'Später'}]})===0?0:2;
    if(k!==0)return;
    const r=await duel({lv:2,name:'Ranger Mia',foe:RANGER_TEAM.filter(s=>SP[s])});
    if(r&&r.win){G.orden.push('Wiese');G.fp+=100;fenceSync();questDone('ranger');save();hud();await talk('Ranger Mia',['Unglaublich! Du hast gewonnen. Hier ist dein <b>Wiesen-Orden</b> 🏅!','Ich öffne dir den Zaun zum Wald. Dort wartet bald das nächste Abenteuer.'])}
    else if(r&&r.end)await talk('Ranger Mia',['Knapp! Heil dein Team bei Pfleger Ole und versuch es noch einmal. Tipp: Vögel fressen Insekten – was hilft gegen einen Grünspecht?']);
  }
  async function talkOle(){
    const need=G.exhausted||G.hurt.length,first=QUESTS[G.q].id==='station';
    if(first)await talk('Pfleger Ole',['Willkommen in der Naturschutzstation! Hier pflegen wir verletzte Tiere, bis sie wieder fit sind.','Wenn deine Arten im Duell erschöpft werden, bring sie zu mir. Ein paar Sekunden in unserem Heilgerät – und weiter geht\'s!']);
    if(need){await talk('Pfleger Ole',['Oh, deine Tiere brauchen Hilfe. Einen Moment …']);await healFx();snd('level');G.hurt=[];G.exhausted=false;save();hud();await talk('Pfleger Ole',['So, alle wieder fit! Pass gut auf sie auf.'])}
    else if(!first){const k=await talk('Pfleger Ole',['Deinem Team geht es prima. Schau wieder vorbei, wenn jemand verletzt ist!'],{buttons:[{t:'Was machst du hier genau?'},{t:'Tschüss!'}]});
      if(k===0)await talk('Pfleger Ole',['In echten Naturschutzstationen werden zum Beispiel verletzte Igel, Vögel oder Fledermäuse gepflegt, bis sie wieder in die Freiheit können.','Wenn du draußen ein verletztes Tier findest: nicht einfach mitnehmen! Frag einen Erwachsenen und ruf eine Wildtierstation oder einen Tierarzt an.'])}
    questDone('station');
  }
  const spark=[];
  function sparkle(sc,x,z){for(let i=0;i<30;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.06,6,6),new THREE.MeshBasicMaterial({color:pick([0x6fffb0,0xffffff,0xffe08a])}));m.position.set(x+rnd(-.8,.8),rnd(.3,1),z+rnd(-.6,.6));m.userData={v:rnd(1.2,2.6),t:0,sc};sc.add(m);spark.push(m)}}
  async function healFx(){busy=true;for(let k=0;k<3;k++){healSph.forEach(s=>s.material.emissiveIntensity=2.4);await wait(260);healSph.forEach(s=>s.material.emissiveIntensity=.6);await wait(200)}sparkle(I,2.9,-3.3);await wait(500)}

  // ---------- Duell über die App ----------
  async function duel(o){
    if(G.exhausted){toast('Dein Team ist erschöpft!<br>Ab zur Naturschutzstation 🏥');return null}
    busy=true;stopMove();pauseWorld(true);let r;try{r=await api.duel({...o,hurt:G.hurt})}finally{pauseWorld(false)}busy=false;
    if(!alive||!r)return r;
    if(r.abort){if(r.msg)toast(esc(r.msg),3800);return r}
    if(r.end){const ko=(r.team||[]).filter(t=>!t.starter&&t.hp<=0).map(t=>t.sci);G.hurt=[...new Set([...G.hurt,...ko])];
      if(!r.win){G.exhausted=true;toast('Dein Team ist erschöpft.<br>Bring es zur Naturschutzstation 🏥',3800);hint('Lauf zur Naturschutzstation und sprich mit Pfleger Ole',6000)}
      else{if(o.lv<2)G.fp+=30;if(ko.length)toast(`Gewonnen! 🩹 ${ko.length} Tier${ko.length>1?'e':''} verletzt – Pfleger Ole hilft.`,3600)}
      save();hud()}
    return r;
  }

  // ---------- Begegnungen ----------
  function wildPick(){const w=WILD.map(s=>[s,1/SP[s].r]);let t=w.reduce((a,b)=>a+b[1],0)*Math.random();for(const [s,x] of w){t-=x;if(t<=0)return s}return WILD[0]}
  async function encounter(sci){
    sci=sci||wildPick();const sp=SP[sci],f=finds();snd('appear');
    openOv(`<div class="card"><p style="opacity:.8;margin-top:0">Im hohen Gras raschelt es …</p><div class="pic" id="rPic">${GE[sp.g]||'🌿'}</div><h2>${esc(sp.de)}</h2><span class="tag">${GN[sp.g]}</span><span class="tag">${'★'.repeat(sp.r)}</span>${G.studiert.includes(sci)?'<span class="tag">📘 erforscht</span>':''}${f[sci]?'<span class="tag">✓ in deinem ArtenDex</span>':''}
     <div class="btns"><button class="btn gold" data-a="lern">🔍 Erforschen (Wissens-Probe)</button><button class="btn" data-a="kampf">⚔️ Duell wagen</button><button class="btn green" data-a="weg">🚶 Weitergehen</button></div></div>`);
    picInto(q$('#rPic'),sci);
    ov.onclick=async e=>{const a=e.target.closest('[data-a]');if(!a)return;
      if(a.dataset.a==='lern')quiz(sci);
      else if(a.dataset.a==='kampf'){closeOv();const r=await duel({lv:1,name:`${sp.de} (wild)`,foe:[sci]});if(r&&r.win){toast(`Gewonnen gegen ${esc(sp.de)}! +30 FP`);questDone('wild')}}
      else closeOv()};
  }
  function quiz(sci){
    const sp=SP[sci],others=SPD.map(x=>SP[x[1]]).filter(x=>x.sci!==sci);let q,ans,opts;const T=pick(['g','h','f']);
    if(T==='g'){q=`Zu welcher Gruppe gehört ${sp.de}?`;ans=GN[sp.g];opts=[ans,...Object.values(GN).filter(x=>x!==ans).sort(()=>Math.random()-.5).slice(0,2)]}
    else if(T==='h'){q=`Wo findest du ${sp.de} am ehesten?`;ans=sp.h;opts=[ans,...others.filter(o=>o.h!==ans&&o.g!==sp.g).sort(()=>Math.random()-.5).slice(0,2).map(o=>o.h)]}
    else{q=`Welche Aussage passt zu ${sp.de}?`;ans=sp.f;opts=[ans,...others.filter(o=>o.g!==sp.g&&!o.f.includes(o.de)).sort(()=>Math.random()-.5).slice(0,2).map(o=>o.f)]}
    opts.sort(()=>Math.random()-.5);let done=false;
    openOv(`<div class="card"><span class="tag">🔍 Wissens-Probe</span><h2 style="font-size:19px">${esc(q)}</h2><div class="btns">${opts.map((o,i)=>`<button class="btn" data-o="${i}">${esc(o)}</button>`).join('')}</div><p id="rQr"></p></div>`);
    ov.onclick=e=>{const b=e.target.closest('[data-o]');if(!b||done)return;done=true;const ok=opts[+b.dataset.o]===ans;
      ov.querySelectorAll('[data-o]').forEach(x=>{x.disabled=true;if(opts[+x.dataset.o]===ans)x.classList.add('ok')});if(!ok)b.classList.add('no');
      let neu=false;snd(ok?'found':'err');if(ok){neu=!G.studiert.includes(sci);if(neu)G.studiert.push(sci);G.fp+=neu?25:10;save();hud()}
      q$('#rQr').innerHTML=ok?`✅ Richtig! ${neu?`<b>${esc(sp.de)}</b> ist jetzt erforscht.`:'+10 FP'}${finds()[sci]?'':'<br><small>Fang sie draußen mit einem Foto, dann kann sie in dein Team!</small>'}`:`❌ Leider nicht. ${esc(sp.de)} ist davongehuscht.`;
      setTimeout(()=>{closeOv();questCheck()},ok?2700:2100)};
  }

  // ---------- Steuerung ----------
  let target=null,holding=false,steps=0,lastEnc=performance.now();
  const ray=new THREE.Raycaster(),v2=new THREE.Vector2();
  function stopMove(){target=null;holding=false;mark.visible=false}
  function setTarget(e){const r=cv.getBoundingClientRect();v2.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(v2,C);const h=ray.intersectObject(W.ground)[0];
    if(h){target={x:h.point.x,z:h.point.z};if(W===OUT){mark.position.x=target.x;mark.position.z=target.z;mark.visible=true}}}
  // Steuerung: Daumen auf den Bildschirm und in die Richtung ziehen (Joystick erscheint dort).
  // Kurzes Antippen: hinlaufen. Antippen einer Figur, eines Schildes oder der Tür: hinlaufen und ansprechen.
  const joyEl=document.createElement('div');joyEl.className='r-joy';joyEl.innerHTML='<i></i>';host.appendChild(joyEl);const knob=joyEl.firstChild;
  let joy=null,autoAct=null;const JR=55;
  cv.addEventListener('pointerdown',e=>{if(busy||joy)return;cv.setPointerCapture&&cv.setPointerCapture(e.pointerId);joy={id:e.pointerId,x0:e.clientX,y0:e.clientY,dx:0,dy:0,t:performance.now(),on:false};hint(null)});
  cv.addEventListener('pointermove',e=>{if(!joy||e.pointerId!==joy.id||busy)return;joy.dx=e.clientX-joy.x0;joy.dy=e.clientY-joy.y0;const L=Math.hypot(joy.dx,joy.dy);
    if(!joy.on&&L>10){joy.on=true;autoAct=null;holding=true;joyEl.style.left=joy.x0+'px';joyEl.style.top=joy.y0+'px';joyEl.classList.add('on')}
    if(joy.on){const k=Math.min(1,JR/L);knob.style.transform=`translate(${joy.dx*k}px,${joy.dy*k}px)`}});
  const up=e=>{if(!joy||(e&&e.pointerId!==undefined&&e.pointerId!==joy.id))return;const j=joy;joy=null;holding=false;joyEl.classList.remove('on');knob.style.transform='';
    if(j.on){target=null;return}
    if(busy||performance.now()-j.t>600)return;
    setTarget({clientX:j.x0,clientY:j.y0});if(!target)return;autoAct=null;
    let b=null,bd=1.6;for(const a of W.acts){const ax=a.face?a.face.g.position.x:a.x,az=a.face?a.face.g.position.z:a.z;const d=Math.hypot(target.x-ax,target.z-az);if(d<bd){bd=d;b=a}}
    if(b){autoAct=b;target={x:b.x,z:b.z}}};
  addEventListener('pointerup',up);addEventListener('pointercancel',up);
  let curAct=null;actB.onclick=async()=>{if(busy||!curAct)return;const a=curAct;actB.classList.remove('on');if(a.face)faceTo(a.face);await a.run();savePos();hud()};
  function push(p){for(const o of W.obst){if(o.r){const dx=p.x-o.x,dz=p.z-o.z,d=Math.hypot(dx,dz),m=o.r+.3;if(d<m&&d>1e-4){p.x=o.x+dx/d*m;p.z=o.z+dz/d*m}}
      else{const [x0,z0,x1,z1]=o.b,m=.3;if(p.x>x0-m&&p.x<x1+m&&p.z>z0-m&&p.z<z1+m){const dl=p.x-(x0-m),dr=(x1+m)-p.x,dt=p.z-(z0-m),db=(z1+m)-p.z,mn=Math.min(dl,dr,dt,db);if(mn===dl)p.x=x0-m;else if(mn===dr)p.x=x1+m;else if(mn===dt)p.z=z0-m;else p.z=z1+m}}}
    const B=W.bounds;p.x=Math.max(B[0],Math.min(B[1],p.x));p.z=Math.max(B[2],Math.min(B[3],p.z))}

  // ---------- Schleife ----------
  hud();questCheck();
  const clk=new THREE.Clock();const camOff=new THREE.Vector3(),camPos=new THREE.Vector3(),look=new THREE.Vector3();let portrait=true,saveT=0;
  const rot=document.createElement('div');rot.className='r-rot';rot.innerHTML='<div class="ph">📱</div><b>Dreh dein Handy ins Querformat</b><small>Die Quest spielst du quer.</small><button class="btn gold">Querformat einschalten</button>';host.appendChild(rot);
  rot.querySelector('button').onclick=()=>api.landscape&&api.landscape();
  function resize(){const w=host.clientWidth||innerWidth,h=host.clientHeight||innerHeight;rot.classList.toggle('on',h>w*1.05);R.setSize(w,h,false);C.aspect=w/h;portrait=w/h<.75;C.fov=portrait?52:42;C.updateProjectionMatrix()}
  addEventListener('resize',resize);addEventListener('orientationchange',()=>setTimeout(resize,300));resize();
  function frame(dt){
    WIND.value+=dt;
    const p=P.g.position;let moving=false;
    if(joy&&joy.on&&!busy){const L=Math.hypot(joy.dx,joy.dy),m=Math.min(1,L/JR);if(m>.15){target={x:p.x+joy.dx/L*(.3+2*m),z:p.z+joy.dy/L*(.3+2*m)}}else target=null;mark.visible=false}
    if(target&&!busy){const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
      if(d>.12){moving=true;const sp=Math.min(1.8,.8+d*.7),stp=Math.min(d,sp*dt);const np={x:p.x+dx/d*stp,z:p.z+dz/d*stp};push(np);
        const moved=Math.hypot(np.x-p.x,np.z-p.z);p.x=np.x;p.z=np.z;if(moved<stp*.3&&!holding)target=null;
        let da=Math.atan2(dx,dz)-P.g.rotation.y;da=Math.atan2(Math.sin(da),Math.cos(da));P.g.rotation.y+=da*Math.min(1,dt*10);
        walk.timeScale=dt>0?moved/dt/STRIDE:0;
        if(W===OUT&&inZone(p.x,p.z)){steps+=moved;if(steps>2.4&&performance.now()-lastEnc>4500){steps=0;if(Math.random()<.35){lastEnc=performance.now();stopMove();setTimeout(()=>encounter(),120)}}}
        saveT+=dt;if(saveT>3){saveT=0;savePos()}
      }else{if(!holding)target=null;mark.visible=false}}
    if(!moving){walk.timeScale=0;const D=SWAG.duration;let d=IDLE_T-walk.time;if(d>D/2)d-=D;if(d<-D/2)d+=D;walk.time=(walk.time+d*Math.min(1,dt*8)+D)%D}
    let best=null,bd=1e9;if(!busy)for(const a of W.acts){const d=Math.hypot(p.x-a.x,p.z-a.z);if(d<a.r&&d<bd){bd=d;best=a}}
    if(autoAct&&best===autoAct&&!busy){autoAct=null;target=null;curAct=best;actB.onclick();}
    if(best!==curAct){curAct=best;if(best){actB.textContent=best.label;actB.classList.add('on')}else actB.classList.remove('on')}
    if(busy&&actB.classList.contains('on'))actB.classList.remove('on');
    const qt=questTarget();if(qt){if(qMark.parent!==W.scene)W.scene.add(qMark);qMark.visible=true;qMark.position.set(qt.x,qt.y+Math.sin(WIND.value*3)*.12,qt.z)}else qMark.visible=false;
    for(let i=spark.length-1;i>=0;i--){const m=spark[i];m.userData.t+=dt;m.position.y+=m.userData.v*dt;m.scale.setScalar(Math.max(.01,1-m.userData.t/1.4));if(m.userData.t>1.4){m.userData.sc.remove(m);spark.splice(i,1)}}
    for(const f of NPCS){if(f.g.parent!==W.scene)continue;const gp=f.g.position;
      const dx=p.x-gp.x,dz=p.z-gp.z,d2=dx*dx+dz*dz,near=d2<12.25||(busy&&d2<30);let walking=false;
      if(f.path&&!near){if(f.wait==null){f.pi=1;f.wait=1+Math.random()*2}
        if(f.wait>0)f.wait-=dt;else{const T=f.path[f.pi],tx=T[0]-gp.x,tz=T[1]-gp.z,td=Math.hypot(tx,tz);
          if(td<.15){f.pi=(f.pi+1)%f.path.length;f.wait=1.5+Math.random()*3.5}
          else{walking=true;const v=.75,st=Math.min(td,v*dt);gp.x+=tx/td*st;gp.z+=tz/td*st;let da=Math.atan2(tx,tz)-f.g.rotation.y;da=Math.atan2(Math.sin(da),Math.cos(da));f.g.rotation.y+=da*Math.min(1,dt*5);if(f.wa)f.wa.timeScale=v/f.stride}}}
      if(near){let da=Math.atan2(dx,dz)-f.g.rotation.y;da=Math.atan2(Math.sin(da),Math.cos(da));f.g.rotation.y+=da*Math.min(1,dt*3)}
      if(f.wa&&!walking){f.wa.timeScale=0;const D=f.wa.getClip().duration;let e=IDLE_T-f.wa.time;if(e>D/2)e-=D;if(e<-D/2)e+=D;f.wa.time=(f.wa.time+e*Math.min(1,dt*6)+D)%D}
      if(f.mx)f.mx.update(walking?dt:0);
      if(!walking)idleMove(f,WIND.value,near?0:null);
      if(f.path){if(f.lab)f.lab.position.set(gp.x,f.ly,gp.z);if(f.ob){f.ob.x=gp.x;f.ob.z=gp.z}if(f.act){f.act.x=gp.x;f.act.z=gp.z}}}
    mix.update(dt);
    if(setupMode){camOff.set(portrait?0:1.05,1.25,portrait?4.6:3.6);look.set(p.x+(portrait?0:1.05),portrait?1.35:.95,p.z)}
    else if(W===OUT){camOff.set(0,portrait?12.5:7.6,portrait?12:8.4);look.set(p.x,1.1,p.z);sun.position.set(p.x+8,18,p.z+6);sun.target.position.set(p.x,0,p.z)}
    else{camOff.set(0,portrait?8.2:6.2,portrait?8.6:7.2);look.set(p.x*.6,1,Math.max(-1.5,p.z*.6))}
    const want=look.clone().add(camOff);if(camSnap){camPos.copy(want);camSnap=false}else camPos.lerp(want,Math.min(1,dt*4));C.position.copy(camPos);C.lookAt(look);
    R.render(W.scene,C);
  }
  step('Erstes Bild …');try{R.compile(W.scene,C);frame(0)}catch(e){showErr('Erstes Bild: '+(e&&e.message||e));throw e}
  const loop=()=>{try{frame(Math.min(clk.getDelta(),.05))}catch(e){R.setAnimationLoop(null);showErr('Bild: '+(e&&e.message||e))}};
  R.setAnimationLoop(loop);
  // Während des Duells: Wiese anhalten und ausblenden (spart Grafikspeicher, wichtig fürs iPhone)
  function pauseWorld(on){if(!alive)return;if(on){R.setAnimationLoop(null);host.style.visibility='hidden'}else{host.style.visibility='';clk.getDelta();R.setAnimationLoop(loop)}}
  const ld=q$('.r-load');ld.classList.add('gone');setTimeout(()=>ld.remove(),700);
  // Echte Funde regelmäßig prüfen (Forscher-Kamera)
  const chk=setInterval(()=>{if(!alive){clearInterval(chk);return}if(!busy){questCheck();hud()}},3000);
  if(!G.setup)await setupScreen();
  if(G.q===0)hint('Daumen auf den Bildschirm und ziehen = laufen. Oder einfach irgendwo hintippen. Geh zu Professorin Linde (!)',7000);
  async function setupScreen(){
    setupMode=true;busy=true;const camB=q$('.r-cam');camB.style.display='none';const ids=Object.keys(PCH);let i=Math.max(0,ids.indexOf(G.char||'wanderer'));
    const box=document.createElement('div');box.className='r-setup';host.appendChild(box);
    const cur=api.name?api.name():'';
    box.innerHTML=`<h2>Wer bist du?</h2><p class="sub">Wähle deine Figur und gib dir einen Forschernamen.</p>
      <div class="chsel"><button class="btn sm" data-d="-1" aria-label="vorherige Figur">◀</button><b class="chn"></b><button class="btn sm" data-d="1" aria-label="nächste Figur">▶</button></div>
      <div class="chdots">${ids.map((k,j)=>`<button data-i="${j}" aria-label="${esc(PCH[k].n)}">${PCH[k].e}</button>`).join('')}</div>
      <label class="nm"><span>Dein Forschername</span><input maxlength="16" autocomplete="off" autocapitalize="words" spellcheck="false" value="${esc(cur)}" placeholder="z. B. Waldfee oder Käferprofi"></label>
      <p class="warn">⚠️ Bitte <b>nicht</b> deinen echten Namen! Denk dir einen Forschernamen aus. Andere sehen ihn in Duellen und in der Liga.</p>
      <p class="err" aria-live="polite"></p><button class="btn gold go">Los geht's!</button>`;
    const inp=box.querySelector('input'),err=box.querySelector('.err');
    const show=async()=>{box.querySelector('.chn').textContent=PCH[ids[i]].n;box.querySelectorAll('[data-i]').forEach((b,j)=>b.classList.toggle('on',j===i));if((G.char||'wanderer')!==ids[i]){try{await setPlayer(ids[i])}catch(e){}}P.g.rotation.y=0};
    await show();
    return new Promise(res=>{box.onclick=async e=>{const d=e.target.closest('[data-d]'),k=e.target.closest('[data-i]');
      if(d){i=(i+ +d.dataset.d+ids.length)%ids.length;snd('tick');show();return}if(k){i=+k.dataset.i;snd('tick');show();return}
      if(e.target.closest('.go')){const n=inp.value.trim().replace(/\s+/g,' ');const pr=api.nameProblem?api.nameProblem(n):'';if(pr){err.textContent=pr;snd('err');return}
        e.target.disabled=true;err.textContent='Speichere …';let r='';try{r=api.setName?await api.setName(n):''}catch(x){r=''}e.target.disabled=false;
        if(r){err.textContent=/vergeben/.test(r)?'Diesen Namen hat schon jemand an deiner Schule. Bitte wähle einen anderen.':r;snd('err');return}
        G.setup=1;G.char=ids[i];save();try{api.qchar&&api.qchar(ids[i])}catch(x){}snd('unlock');box.remove();camB.style.display='';setupMode=false;busy=false;camSnap=true;P.g.rotation.y=Math.PI;res()}}})
  }
  function quit(){alive=false;removeEventListener('orientationchange',resize);savePos();R.setAnimationLoop(null);removeEventListener('resize',resize);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);try{R.dispose();R.forceContextLoss()}catch(e){}api.close()}
  window.aqReise={portraitOf:w=>portraitOf(w),G,encounter,go,IN,OUT,P,walk,STRIDE,NAT,questDone,talkRanger,talkOle,duel,frame,R,tiere,questBook};
}
