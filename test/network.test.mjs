import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {makeServer,publish} from '../server/index.mjs';
import {prepare,enqueue,tick,frame,packSnapshot,unpackSnapshot} from '../server/engine.mjs';
import {weakLink} from './weak-link.mjs';

const players=[{car:16,paint:0},{car:17,paint:1}];
const sources=['math','paint','routes','race','net-state','net-play'].map(n=>readFileSync(new URL('../src/'+n+'.js',import.meta.url),'utf8')).join('\n');
const {RaceLink,startRace,getRoute,cars}=new Function(sources+';return {RaceLink,startRace,getRoute,cars}')();
const decode=bytes=>unpackSnapshot(Uint8Array.from(bytes).buffer);
const tap=(seq,nitro)=>({type:'input',seq,gas:true,drift:true,steer:0,nitro,nitroTap:nitro});

test('tap and release between steps survive retry and backpressure in both directions',()=>{
 const game=prepare(0,false,players,1),d=game.drivers[0];
 while(game.field.countdown)tick(game);
 frame(game);
 const out=[],ws={readyState:1,bufferedAmount:9000,send:m=>out.push(m)};
 const link=new RaceLink(()=>ws);
 link.input(tap(1,true),100);link.input(tap(2,false),101);
 assert.equal(out.length,0);
 ws.bufferedAmount=0;link.flush(110);link.reconnect();link.flush(111);
 const inputs=out.map(msg=>JSON.parse(msg)).filter(m=>m.type==='input');
 assert.deepEqual(inputs.map(m=>enqueue(d,m)),[true,true,false,false]);
 tick(game);assert(d.a.spray);assert.equal(d.ack,1);
 const client={ws,effects:[],binary:true,skipped:0};
 ws.bufferedAmount=8000;publish(client,frame(game)[0],0);
 tick(game);assert(d.a.spray);assert.equal(d.ack,2);
 ws.bufferedAmount=0;publish(client,frame(game)[0],0);
 const recovered=decode(out.at(-1));assert.equal(recovered.skipped,1);
 assert.equal(recovered.events.filter(e=>e.type==='nitro').length,1);
 publish(client,frame(game)[0],0);
 assert.equal(decode(out.at(-1)).events.length,0)
});

test('self prediction precedes echo, remote car follows delayed ticks and ack clears input',()=>{
 const g=prepare(0,false,players,1),link=new RaceLink(()=>null);
 const r=startRace(getRoute(0),cars[16],0);
 r.list.forEach((c,i)=>c.slot=i);
 g.drivers.forEach(d=>d.controls={gas:true,steer:0,drift:false});
 for(let i=0;i<900;i++)tick(g);
 let now=1000;
 const snapshot=()=>decode(packSnapshot(frame(g)[0],0));
 const old=snapshot();link.receive(r,old,now);
 link.input(tap(1,true),now+1);link.predict(r,now+17,.017);
 assert(r.a.spray);assert(r.a.heldDrift);assert(!g.drivers[0].a.spray);
 enqueue(g.drivers[0],tap(1,true));
 const positions=[];
 for(let k=1;k<=8;k++){
   for(let i=0;i<6;i++)tick(g);
   now+=50;
   const m=snapshot();link.receive(r,m,now);
   link.predict(r,now+10,.016);link.opponents(r,now+10,.05);
   assert(!link.pending.length);assert(r.a.spray);
   positions.push(r.list[1].s);assert(Number.isFinite(r.a.s))
 }
 assert.equal(link.receive(r,old,now),false);
 assert(positions.at(-1)<g.field.list[1].s);
 assert(positions.every((s,i)=>!i||s>=positions[i-1]));
 assert.equal(link.snaps,0);
 assert.equal(g.drivers[0].ack,1)
});

test('80 ms RTT, jitter, retransmission stalls, a second cold course and rapid presses',async t=>{
 const server=makeServer().listen(0,'127.0.0.1');await once(server,'listening');
 const direct=server.address().port;
 const {server:proxy,stats}=await weakLink(0,direct);
 const peers=[];
 t.after(()=>{for(const p of peers)p.ws.terminate();proxy.close();server.close()});
 const until=async fn=>{
   for(let i=0;i<600;i++){if(fn())return;await wait(10)}
   throw Error('timeout: '+fn)
 };
 async function join(port,host,course){
   const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');
   const p={ws,send:m=>ws.send(JSON.stringify(m)),times:[],ticks:[],bursts:0};
   peers.push(p);
   ws.on('message',(b,binary)=>{
     const m=binary?decode(b):JSON.parse(b);
     if(m.type==='room')p.room=m;
     if(m.type==='load')p.send({type:'loaded'});
     if(m.type==='frame'){
       p.m=m;p.times.push(performance.now());p.ticks.push(m.tick);
       p.bursts+=m.events.filter(e=>e.type==='nitro').length
     }
   });
   await once(ws,'open');
   p.send({type:host?'join':'create',code:host?.room.code,protocol:2,course,reverse:!!course,car:host?17:16,paint:0});
   await until(()=>p.room);
   if(host){p.send({type:'ready',ready:true});await until(()=>host.room.players[1]?.ready);host.send({type:'start'})}
   return p
 }
 const first=await join(proxy.address().port,null,0),watch=await join(direct,first);
 await until(()=>first.m?.clock>.1);
 const other=await join(direct,null,8);
 await join(direct,other);
 for(let n=0;n<20;n++){
   // Two taps with their releases in one burst. Packet duplication must
   // neither lose the first press nor fire it a second time.
   for(const i of [1,1,2,3,4])first.send(tap(n*4+i,i%2===1));
   await wait(100)
 }
 await until(()=>first.m.ack===80&&other.m);
 assert.equal(first.bursts,20);assert.equal(first.m.skipped,0);
 const gaps=watch.times.slice(1).map((t,i)=>t-watch.times[i]).sort((a,b)=>a-b);
 for(let i=1;i<watch.times.length;i++){
   const gap=watch.times[i]-watch.times[i-1];
   if(gap>70)t.diagnostic({gap,tick:watch.ticks[i],step:watch.ticks[i]-watch.ticks[i-1]})
 }
 const p95=gaps[Math.floor(.95*gaps.length)];
 t.diagnostic(JSON.stringify({acks:first.m.ack,bursts:first.bursts,...stats,p95,max:gaps.at(-1)}));
 assert(stats.retries>0);assert(p95<=60);assert(gaps.at(-1)<100)
});
