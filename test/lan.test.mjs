import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {makeServer} from '../server/index.mjs';
import {prepare,tick,frame} from '../server/engine.mjs';

test('independent controls, rescue and online deadline',()=>{
 const game=prepare(0,false,[{car:16,paint:0},{car:17,paint:3}],25);
 const [one,two]=game.drivers;
 one.controls={gas:true,steer:0,nitro:true};
 two.controls={gas:false,steer:0};
 for(let i=0;i<600;i++)tick(game);
 assert(one.a.v>two.a.v);
 assert(one.a.nitro<two.a.nitro);
 assert.notEqual(one.pressed,two.pressed);
 two.reset=true;tick(game);assert.equal(two.a.saves,1);assert.equal(one.a.saves,0);
 one.a.s=one.total-.001;one.a.lap=3;tick(game);
 assert(one.a.done);assert(!game.results);
 for(let i=0;i<5500&&!game.results;i++)tick(game);
 assert.equal(game.results.length,6);assert.equal(game.results[0].id,0);
 assert.equal(game.results.find(c=>c.id===1).net,undefined)
});

test('six humans complete a reverse course with identical classifications',()=>{
 const game=prepare(1,true,Array.from({length:6},(_,car)=>({car,paint:car%5})),11);
 for(const d of game.drivers)d.controls={gas:true,steer:0,drift:true};
 for(let i=0;i<60000&&!game.results;i++){
   tick(game);
   if(i%120===0){
     const packets=frame(game);
     assert.equal(packets.length,6);
     for(const p of packets)assert.deepEqual(p.vehicles,packets[0].vehicles);
     assert.doesNotThrow(()=>JSON.stringify(packets))
   }
 }
 assert.equal(game.results.length,6);
 assert.equal(new Set(game.results.map(r=>r.id)).size,6);
 for(const d of game.drivers){assert(d.a.done);assert.equal(d.laps.length,3)}
 for(let i=1;i<6;i++)assert(game.results[i].net>=game.results[i-1].net)
});

test('room ownership, capacity, loading barrier and restoring a slot',async t=>{
 const server=makeServer({speed:4}).listen(0,'127.0.0.1');
 await once(server,'listening');
 const url='ws://127.0.0.1:'+server.address().port+'/ws';
 const sockets=[];
 t.after(()=>{for(const s of sockets)s.terminate();server.close()});
 async function connect(){
   const ws=new WebSocket(url);sockets.push(ws);
   const queue=[];
   ws.on('message',data=>queue.push(JSON.parse(data)));
   await once(ws,'open');
   return {ws,send:(type,data={})=>ws.send(JSON.stringify({type,...data})),async get(type,check=()=>true){
     for(let i=0;i<300;i++){
       while(queue.length){const m=queue.shift();if(m.type===type&&check(m))return m}
       await new Promise(resolve=>setTimeout(resolve,10))
     }
     throw Error('Timeout waiting for '+type)
   }}
 }
 const host=await connect();host.send('create',{car:1,paint:0});
 const {code}=await host.get('room');assert.match(code,/^\d{4}$/);
 const players=[host];
 for(let i=1;i<6;i++){
   const guest=await connect();guest.send('join',{car:i,paint:1,code});
   const entry=await guest.get('room');assert.equal(entry.me,i);
   guest.token=entry.token;players.push(guest)
 }
 const extra=await connect();extra.send('join',{code,car:3,paint:0});assert.match((await extra.get('error')).message,/满/);
 players[1].send('track',{course:5});host.send('start');await host.get('error');
 for(const p of players.slice(1))p.send('ready',{ready:true});
 const r=await host.get('room',m=>m.players.length===6&&m.players.slice(1).every(p=>p.ready));assert.equal(r.course,0);
 host.send('start');
 for(const p of players){await p.get('load');p.send('loaded')}
 const a=await host.get('frame');assert(a.countdown>0);
 players[2].ws.terminate();
 const back=await connect();back.send('resume',{code,token:players[2].token});
 assert.equal((await back.get('load')).me,2);
 back.send('loaded');await back.get('frame');
 host.send('input',{steer:0,gas:true});back.send('input',{steer:0,gas:false});
 const m=await back.get('frame',m=>m.clock>.4);assert(m.vehicles[0][0][2]>m.vehicles[2][0][2])
});

test('home shortcuts use the local garage and publish valid icon sizes',async t=>{
 const server=makeServer().listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const html=await (await fetch(base+'/play/')).text();
 assert.match(html,/<link rel="manifest" href="\/manifest.webmanifest">/);
 assert.match(html,/<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon.png">/);
 assert.match(html,/name="apple-mobile-web-app-title" content="电光四驱"/);
 assert.match(html,/<link rel="canonical" href="\/">/);
 const res=await fetch(base+'/manifest.webmanifest');
 assert.match(res.headers.get('content-type'),/^application\/manifest\+json/);
 const manifest=await res.json();
 assert.equal(manifest.start_url,'/');
 assert.equal(manifest.scope,'/');
 assert.equal(manifest.display,'standalone');
 assert.deepEqual(manifest.icons.filter(i=>!i.purpose).map(i=>i.sizes),['192x192','512x512']);
 for(const {src,sizes} of [...manifest.icons,{src:'/apple-touch-icon.png',sizes:'180x180'}]){
   const icon=await fetch(base+src);
   assert.equal(icon.headers.get('content-type'),'image/png');
   const png=Buffer.from(await icon.arrayBuffer());
   assert.equal(png.toString('ascii',1,4),'PNG');
   assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes)
 }
});
