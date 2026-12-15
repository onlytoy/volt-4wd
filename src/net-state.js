// Wire order shared by the browser renderer and the authoritative simulation.
// A path is an index into the course, never a serialized mesh.
const netFields=('s x v vx yaw roll pitch spin lap acc drift slide driftDir charge nitro boost perfect kick inv landing airtime out bounce done flights style peak braking lean spiral vortex wingTime nitroFire induction flow record credit valid links slip overload heldDrift pad relaySeen relayHits takeOff grace driftTime saves').split(' ');
const netSignals=('rank roadRank laps call callLeft small smallLeft shake flash camKick boostView driftView driftCam driftMsg msgLife relayFlash perfectAt flare').split(' ');

// Version 2 snapshots are independent. A missed packet does not invalidate
// the next one. Only the local car needs the state used for physics replay.
const replayKeys='turbo bodyCooldown nearEdge padHit lastSafe lastTime streak wasDrift turnId turnEntry routeLog merged gates gateHits loopHits scoredTo chainTurn linkPeak'.split(' ');
const otherKeys='x v vx yaw roll pitch spin lap drift charge boost perfect kick inv landing airtime out bounce done braking lean spiral vortex wingTime induction flow record pad saves'.split(' ');
const otherLayout=otherKeys.map(k=>[netFields.indexOf(k),
  ['lap','done','braking','spiral','saves'].includes(k)?1:
  ['v','vx','flow','record','x'].includes(k)?100:1000]);
const wireEncoder=new TextEncoder(),wireDecoder=new TextDecoder();
function packSnapshot(m,me){
 const tail=wireEncoder.encode(JSON.stringify([m.signals,m.cues,m.events,m.vehicles[me][3]],
   (_,v)=>typeof v==='number'?Math.round(v*1000)/1000:v));
 const bytes=new Uint8Array(768+tail.length),view=new DataView(bytes.buffer);
 let n=0;
 function f(v){view.setFloat32(n,v||0,true);n+=4}
 function u(v){view.setUint32(n,v,true);n+=4}
 bytes[n++]=2;bytes[n++]=me;bytes[n++]=m.leader??255;
 u(m.tick);u(m.ack);u(m.skipped);f(m.clock);f(m.countdown);f(m.left);
 for(const [i,[a,fork,split]] of m.vehicles.entries()){
   bytes[n++]=(fork+1)|(split?128:0);
   if(i===me){
     const values=[...a,...m.replay],mask=n;
     n+=Math.ceil(values.length/8);
     values.forEach((v,j)=>{if(v){bytes[mask+(j>>3)]|=1<<(j%8);f(v)}});
   }else{
     f(a[0]);
     for(const [j,scale] of otherLayout){
       const value=Math.round((a[j]||0)*scale);
       view.setInt16(n,Math.max(-32768,Math.min(32767,value)),true);n+=2
     }
   }
 }
 bytes.set(tail,n);return bytes.subarray(0,n+tail.length)
}
function unpackSnapshot(buffer){
 const view=new DataView(buffer);let n=0;
 const byte=()=>view.getUint8(n++),f=()=>view.getFloat32((n+=4)-4,true),u=()=>view.getUint32((n+=4)-4,true);
 if(byte()!==2)throw Error('联机版本不匹配，请刷新游戏');
 const me=byte(),leader=byte();
 const m={type:'frame',leader,tick:u(),ack:u(),skipped:u(),clock:f(),countdown:f(),left:f(),vehicles:[]};
 for(let i=0;i<6;i++){
   const branch=byte(),a=new Array(netFields.length).fill(0);
   if(i===me){
     const mask=n,count=a.length+replayKeys.length+6;
     n+=Math.ceil(count/8);
     for(let j=0;j<count;j++)a[j]=(view.getUint8(mask+(j>>3))&(1<<(j%8)))?f():0;
     m.replay=a.splice(netFields.length);
   }else{
     a[0]=f();
     for(const [j,scale] of otherLayout){a[j]=view.getInt16(n,true)/scale;n+=2}
   }
   m.vehicles.push([a,(branch&127)-1,!!(branch&128),null])
 }
 [m.signals,m.cues,m.events,m.vehicles[me][3]]=JSON.parse(wireDecoder.decode(new Uint8Array(buffer,n)));
 return m
}
