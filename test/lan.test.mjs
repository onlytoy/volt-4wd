import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {makeServer} from '../server/index.mjs';
import {prepare,tick,frame} from '../server/engine.mjs';

test('drift supplies throttle until both pedals are released on touch and keyboard',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const input=main.slice(main.indexOf('function inputState()'),main.indexOf('\n}',main.indexOf('function inputState()'))+2);
 const touch=new Set(),keys=new Set(),opt={auto:false};
 const read=new Function('thumbs','heldKeys','pulses','wheel','G','opt',input+';return inputState')(
   {held:k=>touch.has(k)},keys,new Set(),{mode:'stick',read:()=>0},{touch:true},opt);
 for(const pressed of [touch,keys]){
   assert.equal(read().gas,false);
   pressed.add('gas');assert.equal(read().gas,true);assert.equal(read().drift,false);
   pressed.add('drift');pressed.delete('gas');
   assert.equal(read().gas,true);assert.equal(read().drift,true);
   pressed.add('gas');pressed.delete('drift');
   assert.equal(read().gas,true);assert.equal(read().drift,false);
   pressed.clear();assert.equal(read().gas,false);
   pressed.add('drift');assert.equal(read().gas,true);
   pressed.clear();assert.equal(read().gas,false)
 }
 opt.auto=true;assert.equal(read().gas,true)
});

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

test('idle drivers stay on the grid until they accelerate, then coast on release',()=>{
 const g=prepare(0,false,[{car:16,paint:0},{car:17,paint:0}],1);
 const [host,guest]=g.drivers,grid=g.drivers.map(d=>d.a.s);
 for(let i=0;i<800;i++)tick(g);
 assert(g.field.clock>3);
 assert.deepEqual(g.drivers.map(d=>d.a.s),grid);
 assert(g.drivers.every(d=>d.a.peak===0));
 guest.controls={steer:0,gas:true};
 for(let i=0;i<80;i++)tick(g);
 const speed=guest.a.v;assert(speed>0);
 guest.controls={steer:0,gas:false};
 tick(g);assert(guest.a.v>0&&guest.a.v<speed);
 for(let i=0;i<400;i++)tick(g);
 assert.equal(guest.a.v,0);assert.equal(host.a.v,0)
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

test('room difficulty changes AI pace without changing human controls or six-player results',()=>{
 const players=Array.from({length:6},(_,car)=>({car,paint:0}));
 const games=[0,1,2].map(level=>prepare(0,false,players.slice(0,2),117,level));
 const speeds=games.map(g=>g.field.list[2].pace);
 assert(speeds[0]<speeds[1]&&speeds[1]<speeds[2]);
 assert.equal(prepare(0,false,players,117).field.level,1);
 const full=[0,2].map(level=>prepare(0,false,players,117,level));
 for(const game of full){
   for(const d of game.drivers)d.controls={gas:true,steer:0,drift:true};
   for(let i=0;i<2200;i++)tick(game)
 }
 assert.deepEqual(frame(full[0])[0].vehicles,frame(full[1])[0].vehicles)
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
 const {code,level}=await host.get('room');assert.equal(level,1);assert.match(code,/^\d{4}$/);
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
 host.send('difficulty',{level:0});
 const casual=await players[1].get('room',m=>m.level===0);
 assert(casual.players.every(p=>!p.ready));
 host.send('start');await host.get('error');
 // Non-host changes, invalid levels and stale ready messages must not apply.
 players[1].send('difficulty',{level:2});
 players[1].send('ready',{level:1,ready:true});
 players[1].send('ready',{level:0,ready:false});
 const synced=await players[1].get('room');assert.equal(synced.level,0);assert(!synced.players[1].ready);
 for(const bad of [-1,3,1.5,'2',null])host.send('difficulty',{level:bad});
 host.send('track',{course:1,reverse:true});
 assert.equal((await host.get('room',m=>m.course===1)).level,0);
 host.send('difficulty',{level:2});
 await host.get('room',m=>m.level===2);
 for(const p of players.slice(1))p.send('ready',{level:2,ready:true});
 await host.get('room',m=>m.players.slice(1).every(p=>p.ready));
 host.send('start');
 for(const p of players){assert.equal((await p.get('load')).level,2);p.send('loaded')}
 host.send('difficulty',{level:0});
 const a=await host.get('frame');assert(a.countdown>0);
 players[2].ws.terminate();
 const back=await connect();back.send('resume',{code,token:players[2].token});
 const restored=await back.get('load');assert.equal(restored.me,2);assert.equal(restored.level,2);
 back.send('loaded');await back.get('frame');
 host.send('input',{steer:0,gas:true});back.send('input',{steer:0,gas:false});
 const m=await back.get('frame',m=>m.clock>.4);assert(m.vehicles[0][0][2]>m.vehicles[2][0][2]);
 // Silence must release even a previously held throttle. At 4x speed the
 // 1.2 second real-time timeout expires well before this simulation tick.
 const idle=await back.get('frame',m=>m.clock>6);
 assert.equal(idle.replay.at(-5),0);
 assert.equal(idle.vehicles[2][0][2],0);
 const released=await host.get('frame',m=>m.clock>6);
 assert.equal(released.replay.at(-5),0)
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
