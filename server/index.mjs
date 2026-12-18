import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {randomInt,randomUUID} from 'node:crypto';
import {WebSocketServer} from 'ws';
import {limits,packSnapshot} from './engine.mjs';
import {Worker} from 'node:worker_threads';

const valid=(v,k)=>Number.isInteger(v)&&v>=0&&v<limits[k];
const send=(ws,data)=>{if(ws?.readyState===1)ws.send(JSON.stringify(data))};
const error=(ws,message)=>send(ws,{type:'error',message});
// Discard stale snapshots when a connection falls behind. Keep transient
// sounds/effects until the socket actually receives a snapshot.
export function publish(p,m,id){
 if(!p.ws||p.ws.readyState!==1)return;
 if(p.ws.bufferedAmount>=4096){
   p.skipped++;p.effects.push(...m.events);
   if(p.effects.length>64)p.effects.splice(0,p.effects.length-64);
   return
 }
 if(p.effects.length)m.events=[...p.effects,...m.events];
 m.skipped=p.skipped;
 if(p.binary)p.ws.send(packSnapshot(m,id));
 else send(p.ws,m);
 p.effects.length=0
}
const roomLimit=12;
export function makeServer({speed=1}={}){
 const html=readFileSync(new URL('../dist/lan.html',import.meta.url)),gz=gzipSync(html);
 const home=new Map(['manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png','maskable-512.png']
   .map(name=>['/'+name,readFileSync(new URL('./home/'+name,import.meta.url))]));
 const rooms=new Map();
 const server=createServer((req,res)=>{
   const path=req.url.split('?')[0];
   if(home.has(path)){
     res.setHeader('Content-Type',path.endsWith('.png')?'image/png':'application/manifest+json; charset=utf-8');
     res.setHeader('Cache-Control','no-cache');
     return res.end(home.get(path))
   }
   if(path==='/health'){
     res.setHeader('Content-Type','application/json');
     return res.end(JSON.stringify({ok:true,rooms:rooms.size,active:[...rooms.values()].filter(r=>r.game).length}))
   }
   if(!['/','/index.html','/play/'].includes(path)){res.writeHead(404);return res.end()}
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Cache-Control','no-cache');
   res.setHeader('Vary','Accept-Encoding');
   res.setHeader('X-Frame-Options','SAMEORIGIN');
   if(/\bgzip\b/.test(req.headers['accept-encoding'])){res.setHeader('Content-Encoding','gzip');res.end(gz)}
   else res.end(html)
 });
 const wss=new WebSocketServer({noServer:true,maxPayload:2048,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
   const {origin,host}=req.headers;
   if(req.url!=='/ws'||wss.clients.size>=80||origin&&!['http://'+host,'https://'+host].includes(origin))return socket.destroy();
   wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws))
 });
 function broadcast(r){
   const players=r.players.map(({name,car,paint,ready,ws})=>({name,car,paint,ready,online:!!ws}));
   r.players.forEach((p,me)=>send(p.ws,{type:'room',code:r.code,course:r.course,reverse:r.reverse,level:r.level,players,me,token:p.token}))
 }
 function leave(p,explicit){
   const r=p.room;
   p.ws=null;
   if(!r.game){
     r.players.splice(r.players.indexOf(p),1);
     broadcast(r)
   }else{
     if(explicit)p.token=null;
     r.game.postMessage({type:'away',id:r.players.indexOf(p)});
     if(explicit){p.loaded=true;tryStart(r)}
   }
   if(!r.players.some(x=>x.ws||x.token)){stop(r);rooms.delete(r.code)}
   if(r.game&&!r.players.some(x=>x.ws))r.emptySince=Date.now()
 }
 function load(p){
   const r=p.room;
   if(!r.lineup)return;
   send(p.ws,{type:'load',code:r.code,course:r.course,reverse:r.reverse,level:r.level,me:r.players.indexOf(p),lineup:r.lineup})
 }
 function stop(r){
   const worker=r.game;
   r.game=null;r.lineup=null;worker?.terminate()
 }
 function tryStart(r){
   if(r.lineup&&!r.running&&r.players.every(p=>p.loaded)){
     r.running=true;r.game.postMessage({type:'start'})
   }
 }
 function launch(r){
   r.loadAt=Date.now();r.running=false;r.emptySince=0;
   const players=r.players.map(p=>{
     Object.assign(p,{loaded:false,serial:0,effects:[],skipped:0});
     return {name:p.name,car:p.car,paint:p.paint}
   });
   const worker=r.game=new Worker(new URL('./room-worker.mjs',import.meta.url),{
     execArgv:[],workerData:{players,course:r.course,reverse:r.reverse,level:r.level,speed,seed:randomInt(1,65536)}
   });
   worker.on('message',m=>{
     if(r.game!==worker)return;
     if(m.type==='ready'){
       r.lineup=m.lineup;r.players.forEach(load);tryStart(r)
     }else if(m.type==='packets'){
       r.players.forEach((p,i)=>publish(p,m.packets[i],i))
     }else if(m.type==='results'){
       for(const p of r.players)send(p.ws,m);
       reset(r)
     }
   });
   worker.on('error',err=>{
     console.error('race worker',err.message);
     if(r.game===worker)reset(r,'赛道载入失败，请重新准备')
   });
   worker.on('exit',()=>{if(r.game===worker)reset(r,'对局中断，请重新准备')})
 }
 function reset(r,message){
   stop(r);r.players=r.players.filter(p=>p.ws);
   for(const p of r.players){p.ready=false;p.loaded=false}
   if(!r.players.length)rooms.delete(r.code);
   broadcast(r);
   if(message)for(const p of r.players)error(p.ws,message)
 }
 function enter(ws,m){
   if(m.type==='resume'){
     const r=rooms.get(m.code),p=r?.players.find(v=>v.token&&v.token===m.token);
     if(!p||!r.game)return error(ws,'本局已结束，请重新加入');
     const old=p.ws;p.ws=ws;ws.player=p;old?.close();r.emptySince=0;
     load(p);return
   }
   if(!valid(m.car,'car')||!valid(m.paint,'paint'))return error(ws,'请重新选择赛车');
   let r;
   if(m.type==='create'){
     if(rooms.size>=roomLimit)return error(ws,'房间已满，请稍后再试');
     let code;do{code=String(randomInt(1000,10000))}while(rooms.has(code));
     r={code,players:[],course:valid(m.course,'course')?m.course:0,reverse:m.reverse===true,
       level:valid(m.level,'level')?m.level:1};
     rooms.set(code,r)
   }else if(m.type==='join')r=rooms.get(m.code);
   if(!r)return error(ws,'找不到房间，请检查房间号');
   if(r.game||r.players.length>=6)return error(ws,r.game?'比赛已开始':'房间已满');
   const name=String(m.name||'').replace(/[^\p{L}\p{N} _-]/gu,'').trim().slice(0,10)||'车手'+randomInt(100,1000);
   const p={name,binary:m.protocol===2,car:m.car,paint:m.paint,room:r,ready:false,ws,token:randomUUID()};
   r.players.push(p);ws.player=p;broadcast(r)
 }
 function handle(ws,m){
   if(!m||typeof m.type!=='string')return;
   const p=ws.player;
   if(!p)return enter(ws,m);
   if(p.ws!==ws)return;
   const r=p.room,id=r.players.indexOf(p);
   if(m.type==='leave'){ws.player=null;leave(p,true);return}
   if(r.game){
     if(m.type==='loaded'){p.loaded=true;tryStart(r)}
     if(m.type==='ping'&&Number.isFinite(m.at)&&ws.bufferedAmount<4096)send(ws,{type:'pong',at:m.at});
     if(m.type==='reset')r.game.postMessage({type:'reset',id});
     if(m.type==='input'&&Number.isFinite(m.steer)){
       const seq=p.binary?m.seq:++p.serial;
       if(!Number.isSafeInteger(seq)||seq<1||seq>0xffffffff)return;
       const input={seq,gas:m.gas===true,drift:m.drift===true,steer:Math.max(-1,Math.min(1,m.steer)),
         nitro:m.nitro===true,nitroTap:m.nitroTap===true};
       r.game.postMessage({type:'input',id,input})
     }
     return
   }
   if(m.type==='ready'&&id>0){
     // Older clients omit the level. Reject stale confirmations from new clients.
     if(m.ready&&m.level!==undefined&&m.level!==r.level)return;
     p.ready=!!m.ready
   }else if(m.type==='difficulty'&&!id&&valid(m.level,'level')){
     if(r.level===m.level)return;
     r.level=m.level;
     for(const v of r.players)v.ready=false
   }else if(m.type==='track'&&!id&&valid(m.course,'course')){
     r.course=m.course;r.reverse=!!m.reverse;
     for(const v of r.players)v.ready=false
   }else if(m.type==='start'&&!id){
     if(r.players.length<2||!r.players.slice(1).every(x=>x.ready))return error(ws,'至少两人，等待所有车手准备');
     if([...rooms.values()].filter(v=>v.game).length>=2)return error(ws,'已有两场比赛进行中，请稍后再试');
     launch(r)
     return
   }else return;
   broadcast(r)
 }
 wss.on('connection',ws=>{
   let count=0,since=Date.now();ws.alive=true;
   ws.on('pong',()=>ws.alive=true);
   ws.on('error',()=>ws.terminate());
   ws.on('close',()=>{if(ws.player?.ws===ws)leave(ws.player,false)});
   ws.on('message',bytes=>{
     if(Date.now()-since>=1000){since=Date.now();count=0}
     if(++count>120)return ws.close(1008);
     let m;try{m=JSON.parse(bytes)}catch{return ws.close(1007)}
     handle(ws,m)
   })
 });
 const heartbeat=setInterval(()=>{
   for(const ws of wss.clients){
     if(!ws.alive){ws.terminate();continue}
     ws.alive=false;ws.ping()
   }
 },15000);
 const cleanup=setInterval(()=>{
   const now=Date.now();
   for(const r of rooms.values()){
     if(!r.game)continue;
     if(r.emptySince&&now-r.emptySince>20000){stop(r);rooms.delete(r.code)}
     else if(!r.running&&now-r.loadAt>45000)reset(r,'加载超时，请重新准备')
   }
 },1000);
 server.on('close',()=>{
   clearInterval(cleanup);clearInterval(heartbeat);
   for(const r of rooms.values())stop(r);
   wss.close()
 });
 return server
}
if(import.meta.main)makeServer().listen(Number(process.env.PORT||18440),process.env.HOST||'127.0.0.1',()=>console.log('VOLT 4WD ready'));
