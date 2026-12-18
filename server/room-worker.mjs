// Course generation and all fixed-step work live off the socket thread.
// Workers receive only public car choices and validated controls.
import {parentPort,workerData} from 'node:worker_threads';
import {prepare,enqueue,tick,hz,frame} from './engine.mjs';

const {course,reverse,players,seed,speed,level}=workerData;
const game=prepare(course,reverse,players,seed,level);
const lastInput=players.map(()=>0);
let timer,last,acc=0;
const idle={gas:false,drift:false,steer:0,nitro:false,nitroTap:false};
parentPort.on('message',({type,id,input})=>{
 if(type==='start'&&!timer){
   last=performance.now();timer=setInterval(loop,8);return
 }
 const driver=game.drivers[id];if(!driver)return;
 if(type==='input'){
   if(enqueue(driver,input))lastInput[id]=performance.now()
 }else if(type==='reset'&&game.field.clock>0)driver.reset=true;
 else if(type==='away')lastInput[id]=-Infinity
});
parentPort.postMessage({type:'ready',lineup:game.lineup});

function loop(){
 const now=performance.now();
 acc+=Math.min(250,now-last)*speed*hz/1000;last=now;
 game.drivers.forEach((d,i)=>{
   if(now-lastInput[i]>1200&&!d.commands.length)d.controls=idle
 });
 let publish=false;
 while(acc>=1&&!game.results){
   tick(game);acc--;
   if(game.ticks%6===0)publish=true
 }
 if(publish)parentPort.postMessage({type:'packets',packets:frame(game)});
 if(game.results){
   clearInterval(timer);
   parentPort.postMessage({type:'results',rows:game.results})
 }
}
