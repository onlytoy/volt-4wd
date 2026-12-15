import {WebSocket} from 'ws';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {unpackSnapshot} from '../server/engine.mjs';
const base=new URL(process.argv[2]||'http://127.0.0.1:18441').origin, url=base.replace('http','ws')+'/ws';
const fields=readFileSync('src/net-state.js','utf8').match(/netFields=\('([^']+)'/)[1].split(' ');
const held=fields.indexOf('heldDrift');
if(held<0)throw Error('unexpected schema');
const peers=[],sleep=ms=>new Promise(res=>setTimeout(res,ms)),now=()=>performance.now();
const summary=arr=>{const b=arr.slice().sort((a,b)=>a-b);return [b.length,...[.5,.95,.99,1].map(f=>Number(b[Math.ceil(f*b.length)-1]?.toFixed(2)))]};
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await sleep(50)}throw new Error('timeout')}
let timer,pinger,record=false,t0=0,drift=false,toggleTime=0,lastToggle=0,sends=0,up=0,down=0;
const rtt=[],gap=[],size=[],inputToFrame=[],serverGap=[];
async function connect(i){
 const ws=new WebSocket(url,{origin:base,handshakeTimeout:5000});
 const p={ws,seq:0,send:m=>{const packet=JSON.stringify(m);if(record&&!i&&m.type==='input'){up+=Buffer.byteLength(packet);sends++}ws.send(packet)}};
 peers.push(p);
 ws.on('pong',data=>{if(record)rtt.push(now()-Number(data.toString()))});
 ws.on('message',(buf,binary)=>{
  const t=now(),m=binary?unpackSnapshot(Uint8Array.from(buf).buffer):JSON.parse(buf);
  if(m.type==='room')p.room=m;
  if(m.type==='error'){console.log('room error',m.message);return}
  if(m.type==='load')p.send({type:'loaded'});
  if(m.type!=='frame')return;
  p.clock=m.clock;p.ack=m.ack;p.skipped=m.skipped;
  if(!record||i)return;
  if(p.last){gap.push(t-p.last);serverGap.push(1000*(m.clock-p.prev))}
  p.last=t;p.prev=m.clock;
  size.push(buf.length);down+=buf.length;
  if(toggleTime&&!!m.vehicles[0][0][held]===drift){inputToFrame.push(t-toggleTime);toggleTime=0}
 });
 await once(ws,'open');p.send({type:i?'join':'create',code:peers[0].room?.code,protocol:2,name:'test'+i,course:0,car:16+i,paint:0});
 await until(()=>p.room);if(i)p.send({type:'ready',ready:true})
}
try{
 const initial=await (await fetch(base+'/health')).json();
 if(initial.active>0)throw Error('existing race');
 await connect(0);await connect(1);
 const a=peers[0];await until(()=>a.room.players[1]?.ready);a.send({type:'start'});
 timer=setInterval(()=>{
 const t=now();
 if(record&&!toggleTime&&t-lastToggle>370){drift=!drift;toggleTime=lastToggle=t}
 peers.forEach((p,i)=>p.send({type:'input',seq:++p.seq,steer:0,gas:true,drift:i?true:drift,nitro:false,nitroTap:false,item:false}))
 },33);
 await until(()=>a.clock>.3);
 t0=now();record=true;
 pinger=setInterval(()=>a.ws.ping(String(now())),200);
 await sleep(21000);record=false;const sec=(now()-t0)/1000;
 console.log(JSON.stringify({sec,ack:a.ack,skipped:a.skipped,stats:'count, p50,p95,p99,max',wsPingMs:summary(rtt),frameIntervalMs:summary(gap),serverSimMs:summary(serverGap),frameBytes:summary(size),toggleToEchoMs:summary(inputToFrame),fps:size.length/sec,intervalOver100:gap.filter(t=>t>100).length,inKBs:down/1000/sec,outKBs:up/1000/sec,sendHz:sends/sec}))
}finally{
 clearInterval(timer);clearInterval(pinger);
 for(const p of peers){if(p.ws.readyState===1){p.send({type:'leave'});p.ws.close()}}
 await sleep(300);console.log('end',await (await fetch(base+'/health')).json())
}
