// Überträgt eine Animation (z. B. „swagger“ vom Wanderer) auf ein anderes Skelett.
// Methode: Für jeden Knochen wird die Drehung gegenüber der Ruhepose in Weltkoordinaten übertragen.
import * as THREE from 'three';
const TRIPO={Hip:'Hips',Waist:'Spine',Spine01:'Spine1',Spine02:'Spine2',NeckTwist01:'Neck',Head:'Head',
  L_Clavicle:'LeftShoulder',L_Upperarm:'LeftArm',L_Forearm:'LeftForeArm',L_Hand:'LeftHand',R_Clavicle:'RightShoulder',R_Upperarm:'RightArm',R_Forearm:'RightForeArm',R_Hand:'RightHand',
  L_Thigh:'LeftUpLeg',L_Calf:'LeftLeg',L_Foot:'LeftFoot',L_ToeBase:'LeftToeBase',R_Thigh:'RightUpLeg',R_Calf:'RightLeg',R_Foot:'RightFoot',R_ToeBase:'RightToeBase'};
for(const s of ['L','R'])for(const f of [['Index','Index'],['Mid','Middle'],['Ring','Ring'],['Pinky','Pinky'],['Thumb','Thumb']])for(const i of [1,2,3])TRIPO[`${s}_${f[0]}${i}`]=`${s==='L'?'Left':'Right'}Hand${f[1]}${i}`;
const norm=n=>n.replace(/^mixamorig[:_]?/,'');
function bones(root){const m={};root.traverse(o=>{if(o.isBone)m[norm(o.name)]=o});return m}
export function retarget(srcRoot,clip,tgtRoot,fps=30){
  const SB=bones(srcRoot),TB=bones(tgtRoot);
  const pairs=[];for(const n in TB){const s=SB[n]?n:SB[TRIPO[n]]?TRIPO[n]:null;if(s)pairs.push([TB[n],SB[s],n])}
  // Reihenfolge: Eltern vor Kindern
  const depth=o=>{let d=0;while(o.parent){d++;o=o.parent}return d};pairs.sort((a,b)=>depth(a[0])-depth(b[0]));
  srcRoot.updateMatrixWorld(true);tgtRoot.updateMatrixWorld(true);
  const q=()=>new THREE.Quaternion(),wq=o=>o.getWorldQuaternion(q());
  const sRest=new Map(),tRest=new Map(),tLocal0=new Map();
  for(const [t,s] of pairs){sRest.set(s,wq(s));tRest.set(t,wq(t));tLocal0.set(t,t.quaternion.clone())}
  const mx=new THREE.AnimationMixer(srcRoot);const act=mx.clipAction(clip);act.play();
  const n=Math.max(2,Math.round(clip.duration*fps)+1),times=[],vals=new Map(pairs.map(p=>[p[0],[]]));
  const sSave=[];srcRoot.traverse(o=>{if(o.isBone)sSave.push([o,o.quaternion.clone(),o.position.clone()])});
  const tmp=q(),pw=q();
  for(let i=0;i<n;i++){const t=clip.duration*i/(n-1);times.push(t);mx.setTime(t);srcRoot.updateMatrixWorld(true);
    for(const [tb,sb] of pairs){const d=wq(sb).multiply(sRest.get(sb).clone().invert());const tw=d.multiply(tRest.get(tb));
      tb.parent.getWorldQuaternion(pw);tmp.copy(pw).invert().multiply(tw);tb.quaternion.copy(tmp);tb.updateMatrixWorld(true);vals.get(tb).push(tmp.x,tmp.y,tmp.z,tmp.w)}}
  // Ruhepose wiederherstellen
  for(const [tb] of pairs)tb.quaternion.copy(tLocal0.get(tb));mx.stopAllAction();mx.uncacheRoot(srcRoot);for(const [o,q0,p0] of sSave){o.quaternion.copy(q0);o.position.copy(p0)}srcRoot.updateMatrixWorld(true);
  const tracks=pairs.map(([tb])=>new THREE.QuaternionKeyframeTrack(tb.name+'.quaternion',times,vals.get(tb)));
  return new THREE.AnimationClip(clip.name,clip.duration,tracks);
}
