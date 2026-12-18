import {readFileSync} from 'node:fs';
import {compileFunction} from 'node:vm';

// Same source files as build.mjs, without a DOM or a WebGL context.
const lib=['math','paint','routes','race','net-state'].map(file=>
  readFileSync(new URL('../src/'+file+'.js',import.meta.url),'utf8')).join('\n');
const {cars,schemes,tracks,rivalLevels,finishCar,getRoute,startRace,noInput,respawn,simulate,
 advanceField,updatePlaces,updateBoostView,classify,netFields,netSignals,replayKeys,packSnapshot,unpackSnapshot,fixedStep}=
 compileFunction("'use strict';\n"+lib+`
 return {cars,schemes,tracks,rivalLevels,finishCar,getRoute,startRace,noInput,respawn,simulate,
 advanceField,updatePlaces,updateBoostView,classify,netFields,netSignals,replayKeys,packSnapshot,unpackSnapshot,fixedStep}`)();
export {packSnapshot,unpackSnapshot};
export const limits={car:cars.length,paint:schemes.length,course:tracks.length,level:rivalLevels.length};
export const hz=1/fixedStep;
export function prepare(course,reverse,players,seed,level=1){
 const route=getRoute(course,reverse);
 const model=p=>finishCar(cars[p.car],p.paint);
 const field=startRace(route,model(players[0]),0,level,null,seed);
 const drivers=players.map((p,id)=>{
   const a=field.list[id];a.car=model(p);
   return {...field,a,pressed:{},laps:[],trails:[],particles:[],events:[],controls:noInput(),commands:[],ack:0,accepted:0,deferPlaces:true}
 });
 field.drivers=drivers;
 const lineup=field.list.map((c,i)=>({human:i<players.length,car:c.car.id,paint:players[i]?.paint||0,name:players[i]?.name||'AI · '+c.car.cn}));
 return {field,drivers,lineup,ticks:0,deadline:1200}
}
// A press and release received together still take separate physics steps.
// Ordered WebSocket delivery plus a cumulative ack makes reconnect retries safe.
export function enqueue(r,input){
 if(!Number.isSafeInteger(input.seq)||input.seq!==r.accepted+1||r.commands.length>=120)return false;
 r.accepted=input.seq;r.commands.push(input);return true
}
export function tick(game){
 const {field,drivers}=game;
 game.ticks++;
 for(const r of drivers){
   const input=r.commands.shift();
   if(input){r.controls=input;r.ack=input.seq}
 }
 if(field.countdown>0){
   for(const r of drivers)simulate(r,r.controls,fixedStep);
   field.countdown=drivers[0].countdown;
   return
 }
 field.clock+=fixedStep;
 for(const r of drivers){
   r.clock=field.clock;
   for(const k of ['shake','camKick','flash','callLeft','smallLeft','msgLife'])r[k]=Math.max(0,r[k]-fixedStep);
   if(r.reset&&!r.a.done&&r.clock-(r.lastReset??-3)>2){
     respawn(r,true);r.lastReset=r.clock
   }
   r.reset=false
 }
 advanceField(field,null,fixedStep);
 for(const r of drivers){
   if(r.a.done){
     game.deadline=Math.min(game.deadline,r.a.done+45);
     continue
   }
   updatePlaces(r);updateBoostView(r,fixedStep);
   r.driftView+=(r.a.drift-r.driftView)*.058;
   r.driftCam+=(Math.max(-1,Math.min(1,r.a.yaw*1.28))*r.a.drift-r.driftCam)*.042
 }
 if(field.clock>=game.deadline||field.list.every(c=>c.done)){
   const {rows}=classify(field.list.filter(c=>c.done),0);
   const late=field.list.filter(c=>!c.done).sort((a,b)=>b.s-a.s);
   game.results=[...rows,...late].map(({id,raw,bonus,net,crown})=>({id,raw,bonus,net,crown}))
 }
}
export function frame(game){
 const {field,drivers}=game;
 const vehicles=field.list.map(c=>[
   netFields.map(k=>typeof c[k]==='number'?Math.round(c[k]*10000)/10000:c[k]),
   c.fork?field.route.branches.indexOf(c.fork):-1,!!c.path,c.spray
 ]);
 const shared={type:'frame',tick:game.ticks,vehicles,clock:field.clock,countdown:field.countdown,
   leader:drivers[0].leader?.id,left:game.deadline-field.clock};
 return drivers.map(r=>({...shared,ack:r.ack,
   replay:[...replayKeys.map(k=>r.a[k]),r.controls.steer,+r.controls.gas,+r.pressed.nitro,r.jetDown,r.lastBurst,r.lastBump],
   signals:netSignals.map(k=>{
     if(k==='call'&&!r.callLeft||k==='small'&&!r.smallLeft||k==='driftMsg'&&!r.msgLife||
        k==='flare'&&r.clock-r.flare?.time>7||k==='relayFlash'&&r.clock-r.relayFlash?.at>1)return null;
     return r[k]
   }),
   cues:['reveal','gateFlash','routeCue'].map(k=>r[k]&&r.clock-(r[k].time??r[k].at)<5?{...r[k],g:field.route.branches.indexOf(r[k].g)}:null),
   events:r.events.splice(0)}))
}
