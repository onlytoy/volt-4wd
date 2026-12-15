// Track input until a physics step acknowledges it. WebSocket is ordered;
// on reconnect (or a stalled ack), a replay is safe because seq is unique.
class RaceLink{
 constructor(socket){
   this.socket=socket;this.seq=0;this.pending=[];this.history=[];
   this.last=null;this.sentAt=-Infinity;this.pingAt=-Infinity;
   this.rtt=0;this.jitter=0;this.delay=60;this.skips=0;
   this.maxCorrection=0;this.snaps=0;this.pressure=0;
 }
 reconnect(){
   this.pending.forEach(p=>p.sent=0);
   this.history=[];this.packet=null;this.pingAt=-Infinity;
   this.sim=null;this.last=null;this.playTick=null
 }
 input(input,now){
   const old=this.last;
   const edge=!old||old.gas!==input.gas||old.drift!==input.drift||old.nitro!==input.nitro||input.nitroTap;
   const elapsed=now-this.sentAt;
   const steer=old&&abs(old.steer-input.steer)>.015&&(elapsed>=24||old.steer*input.steer<=0);
   if(edge||steer||elapsed>=220){
     // Don't build a multi-second queue during a suspended connection.
     if(this.pending.length>=90){
       this.flush(now);return
     }
     const {gas,steer,drift,nitro,nitroTap}=input;
     this.last={type:'input',seq:++this.seq,gas,steer,drift,nitro,nitroTap};
     this.pending.push({input:this.last,at:now,sent:0});
     this.sentAt=now
   }
   this.flush(now)
 }
 flush(now){
   const ws=this.socket();
   if(ws?.readyState!==1)return;
   if(ws.bufferedAmount>=2048){this.pressure++;return}
   if(now-this.pingAt>=1000){
     ws.send(JSON.stringify({type:'ping',at:now}));this.pingAt=now
   }
   let budget=8;
   for(const cmd of this.pending){
     if(cmd.sent&&now-cmd.sent<max(400,this.rtt*3))continue;
     ws.send(JSON.stringify(cmd.input));cmd.sent=now;
     if(!--budget)break
   }
 }
 pong(at){
   const ms=performance.now()-at;
   if(ms>=0&&ms<3000)this.rtt=this.rtt?mix(this.rtt,ms,.25):ms
 }
 receive(r,m,now){
   if(this.packet&&m.tick<=this.packet.tick)return false;
   if(this.packet){
     const spacing=(m.tick-this.packet.tick)*1000/120;
     const error=abs(now-this.received-spacing);
     this.jitter=mix(this.jitter,min(error,150),.12);
     this.delay=clamp(52+this.jitter*2,55,110);
     if(now-this.received>500){this.history=[];this.playTick=null;this.sim=null}
   }
   this.packet=m;this.received=now;this.skips=m.skipped;
   while(this.pending.length&&this.pending[0].input.seq<=m.ack)this.pending.shift();
   const cars=m.vehicles.map(([values,fork,split,spray])=>{
     const c={fork:r.route.branches[fork]||null,spray};
     c.path=split?c.fork?.path:null;
     netFields.forEach((key,i)=>c[key]=values[i]);
     return c
   });
   this.history.push({tick:m.tick,cars,at:now});
   if(this.history.length>8)this.history.shift();
   // Reject outlier arrival times (TCP retransmissions) when estimating
   // which simulation step is current. Never use Date.now() across devices.
   const origins=this.history.map(v=>v.at-v.tick/0.12).sort((a,b)=>a-b);
   const median=origins[floor((origins.length-1)/2)];
   this.origin=origins.length===1?median:mix(this.origin,median,.25);
   const own=cars[r.a.slot];
   replayKeys.forEach((k,i)=>own[k]=m.replay[i]);
   const [steer,gas,nitro,jetDown,lastBurst,lastBump]=m.replay.slice(replayKeys.length);
   const a={...r.a,...own,spray:own.spray&&{...own.spray}};
   // Rebuild a private single-car world. Never predict other drivers, contacts,
   // final places, or award a lap to the visible authoritative race.
   this.sim={...r,a,list:[a],events:[],laps:[],particles:[],trails:[],clock:m.clock,
     pressed:{nitro:!!nitro},jetDown,lastBurst,lastBump,controls:{gas,steer,nitro,drift:own.heldDrift}};
   this.cursor=m.ack;
   this.rebase=true;
   if(m.countdown||own.done||own.out||r.a.saves!==own.saves||!this.started){
     Object.assign(r.a,own);this.offset=null
   }
   this.started=!m.countdown;
   r.clock=m.clock;r.countdown=m.countdown;r.tick=ceil(m.countdown);
   return true
 }
 predict(r,now,dt){
   const sim=this.sim,a=sim.a,m=this.packet;
   if(m.countdown||a.done||a.out)return;
   const age=clamp((now-this.origin-m.tick/0.12+this.rtt*.5)/1000,0,.22);
   const goal=m.clock+age;
   // Replay pending inputs at their original spacing, including short taps.
   // Bound work after a suspended tab. The next snapshot will rebase us.
   let count=0;
   while(sim.clock+fixedStep*.5<=goal&&++count<=28&&!a.done&&!a.out){
     const cmd=this.pending.find(v=>v.input.seq>this.cursor);
     if(cmd&&cmd.at<=now-(goal-sim.clock-fixedStep)*1000){
       this.cursor=cmd.input.seq;sim.controls=cmd.input
     }
     sim.clock+=fixedStep;
     advanceField(sim,null,fixedStep)
   }
   const car=r.a;
   if(this.rebase){
     this.rebase=false;
     const ds=car.s+car.v*min(dt,.08)/laneMetre(r,car)-a.s;
     const dx=car.x+car.vx*min(dt,.08)-a.x;
     this.maxCorrection=max(this.maxCorrection,abs(ds));
     if(abs(ds)>9||car.path!==a.path||a.out||car.saves!==a.saves){
       this.offset=null;this.snaps++
     }else this.offset={s:ds,x:dx,yaw:car.yaw-a.yaw}
   }
   const authoritative=this.history.at(-1).cars[car.slot];
   Object.assign(car,a);
   for(const k of ['done','lap','credit','record','style','saves'])car[k]=authoritative[k];
   if(this.offset){
     for(const k of ['s','x','yaw']){
       this.offset[k]*=exp(-dt*(k==='s'&&abs(this.offset.s)>2?26:16));
       car[k]+=this.offset[k]
     }
   }
   r.clock=goal;
   r.driftCam=damp(r.driftCam,clamp(car.yaw*1.28,-1,1)*car.drift,7,dt);
   r.driftView=damp(r.driftView,car.drift,7,dt)
 }
 opponents(r,now,dt){
   // Use server ticks rather than the timing of each individual arrival.
   // Vary playback speed gently instead of jumping on each late packet.
   const frames=this.history,last=frames.at(-1);
   const target=min(last.tick+7,(now-this.origin-this.delay)*.12);
   if(this.playTick==null||abs(target-this.playTick)>30)this.playTick=target;
   else this.playTick=min(last.tick+7,this.playTick+clamp(target-this.playTick,0,dt*144));
   const right=frames.findIndex(s=>s.tick>=this.playTick);
   const next=right<0?last:frames[right],prev=right<=0?next:frames[right-1];
   const f=prev===next?1:clamp((this.playTick-prev.tick)/(next.tick-prev.tick));
   for(const c of r.list){
     if(c===r.a)continue;
     const a=prev.cars[c.slot],b=next.cars[c.slot];
     if(a.path!==b.path||a.saves!==b.saves||abs(a.s-b.s)>12||!!a.out!==!!b.out){
       Object.assign(c,f<.5?a:b);continue
     }
     Object.assign(c,b);
     for(const k of ['s','x','yaw','v','vx','roll','pitch','drift','lean','bounce'])c[k]=mix(a[k],b[k],f);
     c.spin=mod(a.spin+(mod(b.spin-a.spin+PI,TAU)-PI)*f,TAU);
     if(right<0){
       const delta=(this.playTick-last.tick)/120;
       c.s+=delta*c.v/laneMetre(r,c);c.x+=delta*c.vx
     }
   }
 }
}
