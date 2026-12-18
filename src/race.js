// Fixed-step dynamics. Distance and lateral velocity are independent, so a
// novice can follow the banking while choosing a line and building a drift.
const modes=[
 {name:'漂移竞速',short:'6 车 · 连漂抵时',en:'DRIFT RACE',icon:'flag',desc:'急弯直接转会掉速。按住漂移保速，连得越久，抵时越多。全场最长连漂满 3 秒再减 5 秒。综合用时最短获胜。'},
 {name:'计时赛',short:'单车挑战',en:'TIME ATTACK',icon:'timer',desc:'独自挑战三圈。第二圈起会显示最快圈的幽灵车，追上它就能刷新纪录。'},
 {name:'道具赛',short:'6 车对决',en:'ITEM RACE',icon:'cube',desc:'采用漂移竞速的计分规则。穿过彩色方块获得脉冲、护盾或涡轮，干扰对手或保护自己的连漂。'}
];
const items=[null,{name:'涡轮',icon:'bolt',color:0x34f9cb},{name:'脉冲',icon:'pulse',color:0xff56aa},{name:'护盾',icon:'shield',color:0x5ebdff}];
// Each second costs 20 percentage points. A fresh press while the
// needle is in the gold stripe gives one metered overdrive per spray.
const sprayRate=.20,sprayHold=.245,perfectJet={gain:28,duration:1.2};
function inGold(a){
 const q=a.spray;
 return !!(q&&!q.used&&a.nitro<=q.hi+1e-8&&a.nitro>=q.lo-1e-8&&a.nitro>0)
}
// Carry the gold marks with the level when drifting or crossing a pad.
// A refill must not erase the window or unlock it a second time.
function addFuel(a,amount){
 const before=a.nitro,q=a.spray;
 a.nitro=clamp(before+amount);
 if(q&&!q.used){const gained=a.nitro-before;q.hi+=gained;q.lo+=gained}
}
function stopJet(a){
 a.spray=null;a.nitroFire=a.perfect=0;a.boost=a.turbo||0
}
function jetControl(r,a,input,dt){
 const press=input.nitro&&(!r.pressed.nitro||input.nitroTap&&input!==r.nitroTap);
 if(input.nitroTap)r.nitroTap=input;
 if(a.spray&&a.nitro<=0)stopJet(a);
 const letGo=!input.nitro&&r.pressed.nitro&&r.clock-r.jetDown>=sprayHold;
 if(letGo){
   if(a.spray)stopJet(a)
 }else if(press){
   r.jetDown=r.clock;
   if(a.spray){
     if(inGold(a)){
       a.spray.used=true;a.perfect=perfectJet.duration;
       r.perfectCount=(r.perfectCount||0)+1;r.perfectAt=r.clock;
       r.camKick=max(r.camKick,.112);r.flash=max(r.flash,.39);emit(r,'perfectJet')
     }else{
       stopJet(a);notice(r,'已收氮气',.424)
     }
   }else if(a.nitro>0){
     const hi=a.nitro-min(.124,a.nitro*.457);
     a.spray={hi,lo:max(0,hi-min(.079,a.nitro*.343)),used:false};
     r.flash=max(r.flash,.286);emit(r,'nitro')
   }else{notice(r,'漂移补充氮气',.72);emit(r,'empty')}
 }
 r.pressed.nitro=!!input.nitro;
 if(a.spray){
    const rate=sprayRate*(a.perfect>0?.5:1);
    a.nitroFire=a.nitro/rate;
    a.nitro=max(0,a.nitro-dt*rate);
    if(a.nitro<1e-9)a.nitro=0
 }else a.nitroFire=0;
 a.boost=max(a.nitroFire,a.turbo)
}
const noInput=()=>({steer:0,gas:false,drift:false,nitro:false,item:false});
const fixedStep=1/120;
// Values are expressed in the same units shown in the garage. Power is
// granted only on crossing the lip or on the release edge of a drift.
const tornado={speed:180,seconds:6,gain:36,rolls:3}, arcWing={charge:.4,seconds:2.5,gain:18};
function skillName(car){
 if(car.family===1)return '凌空三旋';
 return car.family===2?'弯心弧光':'连漂焰色'
}
function powerLeft(c){return max(c.vortex,c.wingTime)}
function armSkill(r,c,power){
 if(power===tornado)c.vortex=power.seconds;
 else c.wingTime=power.seconds;
 if(c===r.a){
    r.flare={time:r.clock,power,title:skillName(c.car)};
    r.flash=max(r.flash,.424);r.camKick=max(r.camKick,.196);
    emit(r,power===tornado?'spiral':'wing')
 }
}
 // Both the player and rivals use the same longer gearing on the two
 // endurance circuits to keep clean laps in the one-to-two minute range.
const courseGear=[-2.26,0,0,1.58,3.16,4.12,4.85,4.1,4.42];
// Speed ratios are calibrated against elapsed race time, before drift credits.
// Keep individual launch, acceleration, cornering and passing constraints.
const rivalLevels=[
 {name:'休闲',pace:.925,gear:1.05,drift:.53,catchUp:.01},
 {name:'标准',pace:1.101,gear:1.05,drift:.87,catchUp:.0165},
 {name:'专家',pace:1.155,gear:1.092,drift:1.029,catchUp:.033}
];
function ridePose(r,a){
 r=a.path||r;
 const airborne=r.airborne(a.s),f=airborne?r.at(a.s):r.surface(a.s);
 let height=0,angle=0,ground=r.surface(a.s).p,up=f.u,rgt=f.r,b=f.b;
 if(airborne){
    const {t,j}=airborne,start=r.surface(j.s),end=r.surface(j.s+j.span);
    const chord=lerp(start.p,end.p,t);
    const e=step(0,.22,t)*step(1,.78,t);
    ground=lerp(mad(f.p,up,2.3),chord,e*.88);
    height=airborne.h-2.3;angle=airborne.angle*.84;
    up=unit(lerp(up,Y,e*.46));
    b=unit(lerp(b,unit(sub(start.p,end.p)),e*.54));rgt=unit(cross(up,b));up=unit(cross(b,rgt))
 }else{
   const j=r.jumpAt(a.s,21);
   if(j){
     const q=mod(a.s,r.length)-j.s;
     if(q<0)angle=.222*step(-19,-3,q);else angle=-.184*step(20,0,q-j.span)
   }
 }
 if(a.out>0){
   const q=1.46-a.out;height+=7.7*q-12.4*q*q;angle+=q*.65
 }
 const p=mad(mad(ground,rgt,a.x),up,height+.038+max(0,a.bounce||0));
 const ch=frame(p,rgt,up,b);
 const body=tilted(ch,angle+(a.pitch||0),-a.yaw,(a.roll||0));
 return {ch,body,height,airborne,angle}
}
function rider(car,id,s,x){
 return {car,id,s,x,v:0,vx:0,yaw:0,roll:0,pitch:0,spin:0,lap:1,acc:0,drift:0,slide:0,driftDir:1,charge:0,driftTime:0,bank:0,
   nitro:.47,boost:0,turbo:0,perfect:0,spray:null,kick:0,shield:0,slow:0,bodyCooldown:0,overload:0,nearEdge:0,airtime:0,out:0,inv:.8,pad:0,padHit:-1,
   item:0,fireAfter:0,pickHit:-1,pulse:0,bounce:0,landing:0,event:0,done:0,lastSafe:s,lastTime:-100,flights:0,saves:0,
   style:0,peak:0,streak:0,wasDrift:false,braking:false,lean:0,spiral:false,vortex:0,wingTime:0,nitroFire:0,turnId:-1,turnEntry:0,
   fork:null,path:null,routeLog:0,merged:0,saved:0,gates:0,gateHits:0,induction:0,
   relaySeen:0,relayHits:0,loopHits:0,
   flow:0,record:0,credit:0,grace:0,valid:false,scoredTo:s,chainTurn:0,links:0,linkPeak:0,slip:0,heldDrift:false}
}
function startRace(route,car,mode=0,level=1,ghost=null,seed=1){
 const a=rider(car,0,-21,0),list=[a],rand=rng(7158+route.meta.id*79+seed);
 if(mode!==1){
   // Cars keep stable indices. Reserve the paired car before sampling
   // the field, so it cannot be drawn into the wrong starting position.
   const pair=car.family===1||car.family===2;
   const gen=pair?car.gen:car.family===3?[0,1,0,2,0,3,1,2,1,3][car.gen-8]??2:0;
   const other=pair?cars.find(b=>b.gen===gen&&b.family===3-car.family):null;
   const deck=cars.filter(b=>b.id!==car.id&&b.id!==other?.id);
   const groups=[[30,32,34,36,38],[31,32,34,36,37,38],[31,33,35,36,37,39],[31,33,35,37,38,39]];
   const friends=groups[gen]||groups[seed%4];
   for(let i=1;i<=5;i++){
     let model=i===2?other:null;
     if(!model){
       const allowed=deck.filter(candidate=>{
         if(!car.family)return true;
         if(car.family===3&&i<=2)return candidate.id===12+2*gen+(i-1);
         if(i===5&&(seed%3===0))return candidate.family&&candidate.gen!==gen;
         return friends.includes(candidate.id)
       });
       const choices=allowed.length?allowed:deck;
       model=choices[floor(rand(0,choices.length))];
       deck.splice(deck.indexOf(model),1)
     }
     const c=rider(model,i,i<=3?-12:-21,[-1,-4.6,0,4.6,-4.6,4.6][i]);
     c.seed=rand(0,80);c.pace=rivalLevels[level].pace+rand(-.015,.018)-.011*i;
     c.gear=rivalLevels[level].gear+(3-i)*.003;
     c.nextMove=rand(1.92,5.313);c.target=c.x;c.nextBoost=rand(7,27);
     list.push(c)
   }
 }
 return {route,mode,level,a,list,rand,clock:0,total:route.length*3,countdown:3.42,tick:4,lapStart:0,laps:[],finish:0,rank:4,prevRank:4,roadRank:4,leader:null,driftMsg:'',msgLife:0,driftCam:0,
  newBest:false,sinceStart:0,events:[],result:null,ghost:mode===1?ghost:null,samples:[],bestGhost:null,
  pop:0,call:null,callLeft:0,small:null,smallLeft:0,shake:0,flash:0,camKick:0,boostView:0,driftView:0,pressed:{},lastBurst:-10,
  lastBump:-10,slowWarn:0,incoming:0,incomingCD:0,lastMode:-1,particles:[],trails:[],traceTime:0}
}
function say(r,msg,sub='',duration=1.28,priority=1){
 if(r.callLeft>0&&r.call?.priority>priority)return;
 r.call={msg,sub,priority,total:duration};r.callLeft=duration
}
function notice(r,msg,t=.95){r.small=msg;r.smallLeft=t}
function emit(r,type,id=0,v=1){
 r.events.push({type,id,v})
}
function respawn(r,manual=false){
 const a=r.a,route=r.route;
 const minS=a.lap>1?(a.lap-1)*route.length:-21;
 const anchor=manual?max(a.s-24,min(a.lastSafe,a.s-7)):max(a.lastSafe,a.s-53);
 a.s=max(minS,anchor);
 const restored=route.forks.find(g=>mod(a.s,route.length)>=g.start&&mod(a.s,route.length)<g.end);
 const restoredSide=recordedBranch(restored,a);
 const j=(restoredSide?.path||route).jumpAt(a.s,2);
 if(j)a.s=max(minS,floor(a.s/route.length)*route.length+j.s-36);
 const s=mod(a.s,route.length);
 const mouth=route.forks.find(g=>s>=g.start&&s<g.end)||null;
 const side=recordedBranch(mouth,a);
 a.fork=side||mouth;a.path=side?.path||null;
 a.induction=a.x=a.vx=a.yaw=a.roll=a.pitch=a.overload=a.nearEdge=a.airtime=a.drift=a.charge=a.driftTime=a.slow=a.out=a.boost=a.kick=a.pad=a.bounce=a.slide=0;
 a.turbo=0;stopJet(a);r.nitroPan=null;
 resetChain(r,a);a.spiral=false;a.vortex=a.nitroFire=a.wingTime=0;r.flare=null;a.wasDrift=false;a.landing=0;a.slip=0;a.turnId=-1;
 a.v=manual?14:24;a.inv=3.37;a.lastSafe=a.s;a.saves++;
 r.shake=0;r.flash=.77;r.camKick=.08;r.trails.length=0;r.particles.length=0;
 say(r,'重回赛道','短暂保护',.86,4);emit(r,'rescue')
}
function activateItem(r,c){
 const code=c.item;if(!code)return;
 const home=c.id===0;c.item=0;
 if(code===1){
   c.turbo=2.35;c.boost=max(c.boost,c.turbo);
   if(home){notice(r,'涡轮全开');r.flash=.68;emit(r,'nitro')}
 }else if(code===3){
   c.shield=6.5;c.slow=0;
   if(home){r.incoming=0;notice(r,'护盾已开启');emit(r,'shield')}
 }else{
   c.pulse=.73;let hit=0;
   if(home)emit(r,'pulse');
   for(let b of r.list){
    if(c===b||c.path!==b.path||b.done||b.out||b.inv>.1||abs(b.s-c.s)>73)continue;
    if(b.shield>0){
      if(!b.id)notice(r,'护盾抵消脉冲');
      continue
    }
    if(b.id===0){
      if(r.incomingCD>0||r.incoming>0)continue;
      r.incoming=.92;r.incomingCD=13;emit(r,'alert')
    }else{b.slow=1.8;b.v*=.72;hit++}
   }
   if(home)notice(r,hit?'脉冲命中 '+hit+' 辆':'附近没有对手')
 }
}
function steerAI(r,c,dt,curve){
 const a=r.a,rand=r.rand,track=c.path||r.route;
 c.nextMove-=dt;
 if(c.nextMove<=0){
   const free=lanes.filter(x=>r.list.every(b=>b===c||c.path!==b.path||abs(b.s-c.s)>13||abs(x-b.x)>2.6));
   c.target=free.length?free[floor(rand(0,free.length))]:c.x;
   if(free.length&&abs(curve)>.005&&rand()>.41)c.target=free.reduce((b,x)=>(x-b)*curve>0?x:b);
   c.nextMove=rand(1.94,5.8);
 }
 if(c.item){
    c.fireAfter-=dt;
    if(c.fireAfter<=0)activateItem(r,c)
 }
 const relay=track.relays.length&&upcomingRelay(r.route,c,mod(c.s,track.length));
 // Leave passing lanes clear. Not every rival aims at the same light.
 const chaseRelay=relay&&(c.id+c.lap+relay.id*2)%5<(r.level===2?4:2);
 const forced=chaseRelay||planRivalLine(r,c);
 if(chaseRelay)c.target=4.33*relay.side;
 let gapSpeed=Infinity;
 // A car squeezed against the outside cannot simply steer through
 // another chassis. Let it fall into the opening behind the player.
 const vicinity=r.route.junction(mod(c.s,track.length),94);
 if(vicinity&&c.s<a.s+4.3&&c.s>a.s-6.9&&!a.out&&!a.done&&c.path===a.path&&abs(c.x)>2.19&&
    abs(a.x+.33*a.vx-c.x)<4.523&&c.s>vicinity.start-145){
   gapSpeed=max(0,a.v-9.1)
 }
 const metre=laneMetre(r,c);
 for(const b of r.list){
   const gap=(b.s-c.s)*metre;
   if(b===c||b.path!==c.path||b.done||b.out||gap<0||gap>16||b.airtime)continue;
   const side=b.x-c.x,need=footprint(c,b);
   if(abs(side)>need+.372)continue;
   if(!forced&&gap>1){
     let sideLine=null,cost=Infinity;
     for(let x of lanes){
       if(abs(x-b.x)<need+.122||r.list.some(p=>p!==b&&p!==c&&p.path===c.path&&abs(p.s-c.s)<7&&abs(x-p.x)<2.924))continue;
       const travel=abs(x-c.x)+.43*abs(x-c.target);
       if(travel<cost){cost=travel;sideLine=x}
     }
     if(sideLine!=null){c.target=sideLine;c.nextMove=max(c.nextMove,1.15)}
   }
   if(abs(side)<need-.123)gapSpeed=min(gapSpeed,b.v+max(-2,(gap-5.1)*1.76))
 }
 let stepV=clamp((c.target-c.x)*3,-6.5,6.5);
 if(vicinity){
   for(const b of r.list){
      if(b===c||b.done||b.out||c.path!==b.path)continue;
      const ds=b.s-c.s,dx=b.x-c.x;
      if(abs(ds)>11||abs(dx)>5.38)continue;
      if(abs(ds)<5.71&&stepV*dx>0)stepV*=step(2.98,4.94,abs(dx));
      if((ds>0||abs(ds)<.12&&b.id<c.id)&&abs(dx)<3.37&&ds<8.84&&b!==a)gapSpeed=min(gapSpeed,b.v+clamp((ds-5.69)*3,-9,8))
   }
 }
 c.vx=damp(c.vx,stepV,6.4,dt);c.x=clamp(c.x+c.vx*dt,-5.72,5.72);
 // Scale only the positive catch-up bonus. Preserve the slowdown when ahead.
 const difficulty=rivalLevels[r.level];
 const reference=c.s-clamp(c.s*.048,0,720);
 const pressure=clamp((a.s-reference)/90,-1.75,1.94);
 const wave=sin(r.clock*.412+c.seed)*.023+sin(r.clock*.19+c.seed*3)*.014;
 const dir=track.driftAt(c.s),period=11.13+c.id*.78+sin(c.seed)*.947;
 const grade=difficulty.drift-.031*c.id+.034*cos(c.seed);
 const intends=mod(r.clock+c.seed,period)<grade*period;
 const enter=(dir||track.driftAt(c.s+14))&&intends&&c.v>14&&!c.airtime;
 c.heldDrift=intends;
 c.drift=damp(c.drift,enter?1:0,enter?8.4:5.2,dt);
 const speed=46.45+.67*(c.car.speed-7)+courseGear[r.route.meta.id];
 const corner=track.pressure(c.s);
 const adjustment=pressure*(pressure<=0?.033:difficulty.catchUp);
 const target=speed*(c.pace+adjustment+wave)*(1-corner*(.415-.375*c.drift))+(2.81+2.49*corner)*c.drift;
 if(r.clock>=c.nextBoost&&r.countdown<=0){
   c.nextBoost=r.clock+rand(13,29);c.nitroFire=c.boost=rand(1.35,2.57)
 }
 const cap=(target+(c.vortex>0?tornado.gain/3.6:0)+(c.induction>0?6.4:0)+(c.boost>0?9.4:c.pad>0?4.6:0))*(c.slow>0?.71:1);
 const v=min(cap*c.gear,max(cap*.832,gapSpeed));
 c.v+=clamp(v-c.v,-20*dt,(c.v<18?15:10)*dt);
 c.yaw=damp(c.yaw,clamp(c.vx*.016+curve*4.5+dir*c.drift*(.447+.193*corner),-.77,.77),8.5,dt);
 c.roll=damp(c.roll,c.yaw*.11,7.5,dt)
}
function drive(r,a,input,dt,bend,turn,air){
 const track=a.path||r.route,f=track.at(a.s),{speed,accel,grip}=a.car;
 const upcoming=track.frames[floor(mod(a.s,r.route.length))].upcoming;
 if(a.turnId!==upcoming.id){a.turnId=upcoming.id;a.turnEntry=a.v}
 const remaining=mod(upcoming.start-a.s,r.route.length);
 a.turnEntry=remaining>38&&!track.driftAt(a.s)?a.v:max(a.v,a.turnEntry);
 const top=46.6+(speed-7)*1.03+courseGear[r.route.meta.id],go=input.gas,steer=clamp(input.steer,-1,1);
 if(input.item&&!r.pressed.item)activateItem(r,a);
 r.pressed.item=input.item;jetControl(r,a,input,dt);
 const fan=turnoutAssist(track,a.s);
 const sector=track.driftAt(a.s),look=track.driftAt(a.s+clamp(a.v*.47,7,27));
 const turnIn=sector||look||(abs(steer)>.12?Math.sign(steer):0);
 a.heldDrift=!!input.drift;
 const drifting=input.drift&&a.v>10&&!air&&(turnIn!==0||(a.wasDrift&&a.streak<.516));
 const tight=clamp(abs(turn)*87);
 a.slip=max(0,a.slip-dt);
 if(drifting){
    a.streak=turnIn?0:a.streak+dt;
    if(!a.wasDrift){a.driftDir=turnIn||Math.sign(bend)||1;a.driftTime=0;emit(r,'slide')}
    if(turnIn)a.driftDir=turnIn;
    const quality=sector&&a.slip<=0?.44+clamp(abs(bend)*54)*.612+abs(steer)*.09:0;
    a.driftTime+=dt;a.charge=clamp(a.charge+dt*quality*.64);
    if(sector&&a.slip<=0)addFuel(a,dt*quality*.105);
 }else{
    a.streak=0;
    if(a.wasDrift&&a.charge>.14&&!input.drift&&!air&&!a.slip){
      a.kick=.31+min(.87,a.charge*.94);
      if(r.clock-r.lastBurst>.66){
        emit(r,'burst',0,a.charge);if(a.car.family===2&&a.charge>=arcWing.charge&&!a.wingTime)armSkill(r,a,arcWing);
        else notice(r,a.charge>.68?'完美出弯':'出弯加速',.715);
        r.lastBurst=r.clock;r.flash=max(r.flash,.23)
      }
    }
    a.charge=0;a.driftTime=0
 }
 a.wasDrift=drifting;
 a.drift=damp(a.drift,drifting?1:0,drifting?9:5.4,dt);
 // Sustained, controlled yaw carries speed through the bend. A clean
 // chain accelerates progressively, including through an S transition.
 const corner=track.pressure(a.s),sliding=a.slip<=0?a.drift:0;
 const activeLine=sector?sliding:0;
 // The guide rollers scrub more speed as the radius tightens. Lateral
 // slip relieves this load, even while the car changes sides in an S.
 const loss=corner*(.414-(grip-7)*.014);
 const turnLoss=mix(loss,.033*corner,sliding);
 const driftSpeed=activeLine*(2.41+2.74*corner+1.92*step(1,6,a.flow));
 const bonus=(a.vortex>0?tornado.gain:a.wingTime>0?arcWing.gain:0)/3.6;
 const boostV=bonus+(a.perfect>0?perfectJet.gain/3.6:0)+(a.induction>0?7.15:0)+(a.boost>0?11.2-activeLine*.979:a.pad>0?5.75:a.kick>0?7.4:0)*(1-.64*turnLoss);
 let cap=top*(1-turnLoss)+(go?f.b[1]*5.26:0)+driftSpeed+boostV;
 if(a.slow>0)cap*=.72;
 if(a.slip>0)cap*=.895;
 const prev=a.v;
 if(!air){
   const drag=10.35+corner*(1-sliding)*13.5;
   if(go||a.boost>0||a.pad>.12){
     const force=(9.88+(accel-7)*.924)*(a.v<24?1.583:1.12)+activeLine*6+(boostV>0?14:0)+(a.perfect>0?12:0);
     a.v+=clamp(cap-a.v,-dt*drag,dt*force)
   }else a.v=max(0,a.v-dt*max(4.4+a.v*.105,a.v>cap?drag:0))
 }
 // Spend the first part of the six seconds accelerating in flight.
 if(air&&a.spiral&&a.vortex>0&&go)a.v+=min(dt*24,max(0,a.takeOff+tornado.gain/3.6-a.v));
 a.acc=damp(a.acc,(a.v-prev)/dt,4.7,dt);
 // Tail lamps follow actual deceleration. They never interrupt a chain.
 a.braking=!air&&a.acc< -5.3;
 a.pitch=damp(a.pitch,clamp(a.acc*.00227,-.065,.045),10,dt);
 const velocity=clamp(a.v/27),drift=a.drift,dir=a.driftDir;
 const target=lanes.reduce((b,x)=>abs(x-a.x)<abs(b-a.x)?x:b,0);
 let aim=steer*(9.8+.27*(grip-7)-drift*2.24);
 if(abs(steer)<.1)aim+=clamp((target-a.x)*2,-3.35,3.35)*(.82-.766*drift);
 const force=clamp(-bend*a.v*a.v*.123,-4.64,4.64);
 aim+=(1-drift)*force-drift*sector*(.499+1.485*corner);
 if(a.slip>0)aim-=Math.sign(a.x)*5.84;
 // At a Y both sides are full width. Feather lateral speed near the
 // outside without snapping the chassis across a guide or losing speed.
 if(fan){
   const dir=Math.sign(a.x),q=abs(a.x);
   const outward=max(0,aim*dir);
   aim-=dir*fan*step(3.06,4.71,q)*(outward+max(0,q-4.37)*3.47);
   aim=mix(aim,clamp(aim,-11.41,11.41),fan)
 }
 if(air)aim*=.37;
 a.vx=damp(a.vx,aim*velocity,air?1.42:8.5+(grip-7)*.51-drift*4.3,dt);
 a.x+=a.vx*dt;
 const transverse=clamp(a.vx/max(16,a.v),-.303,.303);
 const yaw=clamp(transverse*.797+dir*drift*(.469+tight*.151+corner*.263+step(2,6,a.flow)*.073)+clamp(turn*4.9,-.12,.12),-1.026,1.026);
 a.yaw=damp(a.yaw,yaw,air?3.53:8.62,dt);
 a.roll=damp(a.roll,clamp(a.yaw*.131,-.109,.109),8.65,dt);
 a.lean=damp(a.lean,steer,6,dt);
 const sign=Math.sign(a.x),outside=fan<.088&&abs(a.x)>5.15&&sign*steer>.66;
 const danger=track.danger(a.s);
 a.nearEdge=outside?a.nearEdge+dt:max(0,a.nearEdge-2.5*dt);
 a.overload=clamp(a.overload+dt*(outside&&a.v>35&&(danger||abs(bend)>.005||boostV>0||drifting)?(danger?3.8:drifting?1.45:.898):-1.2));
 if(fan>.09&&abs(a.x)>railLimit){
   a.x=sign*railLimit;a.vx=sign*min(0,sign*a.vx)
 }else if(abs(a.x)>railLimit){
   const slam=abs(a.vx);
   if(a.inv<=0&&a.v>33&&((a.overload>=.995&&outside)||(air&&abs(a.x)>6.21&&outside)||(danger&&slam>8&&outside&&a.nearEdge>.099))){
      resetChain(r,a,'冲出赛道');a.out=1.46;a.spiral=false;a.vortex=a.nitroFire=a.wingTime=0;r.flare=null;a.vx=sign*9.5;a.turbo=a.kick=0;stopJet(a);r.shake=.4;r.trails.length=0;
      say(r,'冲出赛道','自动救援中',1.31,4);emit(r,'fall');return
   }
   if(!air){
     a.x=railLimit*sign;a.vx=-sign*(slam>.65?min(.33*slam,3.45):.3);
     if(slam>3.8&&a.inv<=0&&r.clock-r.lastBump>.36){
       a.v*=.904;r.shake=max(r.shake,.175);emit(r,'rail',0,sign);r.lastBump=r.clock;
       if(a.overload>.45)notice(r,'松开方向 · 回到内侧',.75)
     }
   }else a.x=clamp(a.x,-6.095,6.095);
 }
 if(a.inv<=0&&!air&&!track.jumpAt(a.s,6)&&abs(a.x)<5.35&&r.clock-a.lastTime>.35){
   a.lastSafe=a.s;a.lastTime=r.clock
 }
 a.nitro=clamp(a.nitro+dt*(go&&!a.boost?.008:0));a.peak=max(a.peak,a.v);
}

function contact(r,c,oldS,dt){
 const track=c.path||r.route,n=track.length,s=mod(c.s,n),a=r.a;
 const crossed=d=>oldS<d+n*floor(c.s/n)&&c.s>=d+n*floor(c.s/n);
 for(let i=0;i<track.pads.length;i++){
   const p=track.pads[i],id=i+100*c.lap;
   if(s>=p.s&&s<=p.s+p.len&&abs(c.x-p.x)<p.width*.5+.576&&c.padHit!==id){
     c.padHit=id;c.pad=.795;addFuel(c,.071);
     if(c===a){
       r.flash=max(r.flash,.45);emit(r,'pad');
       const jump=track.jumpAt(c.s,38);
       if(c.car.family===1&&jump&&c.nitro>0&&!c.nitroFire)notice(r,'起跳前点氮气',.626);
       else notice(r,'加速带  +7%',.738)
     }
   }
 }
 if(r.mode===2)for(const p of track.pickups){
   const id=c.lap*100+p.seed;
   if(c.pickHit!==id&&abs(s-p.s)<1.425&&!c.item&&lanes.some(x=>abs(x-c.x)<1.89)){
     c.pickHit=id;
     const pool=c===a&&r.roadRank>=4?[1,1,2,2,3]:[1,2,3];
     c.item=pool[floor(r.rand()*pool.length)];c.fireAfter=r.rand(1.8,5.6);
     if(c===a){notice(r,'获得'+items[c.item].name,1.02);emit(r,'pick')}
   }
 }
 for(const j of track.flights){
   if(crossed(j.s)){
     c.takeOff=c.v;c.flights++;c.airtime=.001;
     c.spiral=c.car.family===1&&c.nitroFire>0&&c.v*3.6>=tornado.speed;
     c.v=max(c.v,34.7);
     if(c.spiral)armSkill(r,c,tornado);
     else if(c===a){
       emit(r,'jump');
       const miss=c.car.family===1?(c.nitroFire?'起跳未达 '+tornado.speed+' km/h':'起跳需喷氮气'):'';
       notice(r,miss||'飞跃 '+(j.metres||j.span)+' 米',1.01)
     }
   }else if(crossed(j.s+j.span)){
     c.landing=.45;c.airtime=0;c.spiral=false;addFuel(c,.067);
     if(c===a){r.shake=max(.154,r.shake);r.camKick=.205;emit(r,'land')}
   }
 }
 if(c.airtime)c.airtime+=dt;
 if(c.landing)c.bounce=max(0,.106*sin((.45-c.landing)*18)*c.landing/.45);else c.bounce=0;
}

// Guide rollers protrude past the wheels. Project the rotating footprint
// laterally, using physical metres even on the shorter arc of a branch.
function footprint(p,b){
 return 2.79+.868*(abs(sin(p.yaw))+abs(sin(b.yaw)))+.084*abs(p.yaw-b.yaw)
}
function laneMetre(r,c){
 return c.path?c.path.frames[floor(mod(c.s,r.route.length))].metre||1:1
}
function touchCars(r){
 const a=r.a;
 for(let j=0;j<r.list.length;j++){
   const p=r.list[j];if(p.out||p.done)continue;
   for(let k=j+1;k<r.list.length;k++){
     const b=r.list[k];if(p.path!==b.path||b.out||b.done)continue;
     if(abs(p.s-b.s)>11||abs(p.x-b.x)>4.587)continue;
     const ds=(p.s-b.s)*laneMetre(r,p),dx=p.x-b.x,z=abs(ds);
     const freeEntry=j===0&&!!r.route.junction(mod(a.s,r.route.length),58);
     if(z>=4.42)continue;
     if(!j&&a.inv>0&&a.saves)continue;
     const width=footprint(p,b)-.381*step(3.14,4.42,z);
     if(abs(dx)>=width)continue;
     const d=dx===0?(k%2?1:-1):Math.sign(dx);
     const front=ds>0?p:b,back=ds>0?b:p;
     // Online contacts must not prefer the car at index zero.
     if(r.drivers){
       if((p.inv&&p.saves)||(b.inv&&b.saves))continue;
       // Let traffic pass a driver who has not left the starting grid yet.
       if((r.drivers[p.id]&&p.peak===0)||(r.drivers[b.id]&&b.peak===0))continue;
       if(!p.airtime&&!b.airtime&&z>2.18&&abs(dx)<width-.46&&back.v>front.v){
         const delta=(back.v-front.v)*.5;
         front.v+=delta;back.v-=delta
       }
       const push=min(.137,(width-abs(dx))*.79)*.5;
       for(const car of [p,b]){
         const sign=car===p?d:-d;
         car.x=clamp(car.x+sign*push,-5.86,5.86);
         const driver=r.drivers[car.id];
         if(driver&&!car.inv&&!car.airtime&&!car.bodyCooldown&&z<4.12){
           car.vx+=sign*1.296;car.bodyCooldown=.764;emit(driver,'rub',0,sign)
         }
       }
       continue
     }
     // Back off a leading bumper before steering into the passing lane.
     if(!freeEntry&&!p.airtime&&!b.airtime&&z>2.18&&abs(dx)<width-.46&&back.v>front.v){
       const v=back.v-front.v;
       const transfer=back===a?.405:.104;
       front.v+=v*transfer;back.v-=v*(1-transfer)
     }
     const amount=min(.137,(width-abs(dx))*.79);
     const assist=!j?(a.shield>0||freeEntry?0:.169):.5;
     const px=p.x,bx=b.x;
     p.x=clamp(p.x+d*amount*assist,-5.86,5.86);
     b.x=clamp(b.x-d*max(0,amount-d*(p.x-px)),-5.86,5.86);
     if(j&&abs(b.x-bx)<amount*.26){
       p.x=clamp(p.x+d*amount*.319,-5.86,5.86)
     }
     if(b.bodyCooldown<=0){
       b.target=clamp(b.x-d*1.32,-4.72,4.72);b.nextMove=.972;b.bodyCooldown=.471
     }
     if(!freeEntry&&!j&&!a.airtime&&a.bodyCooldown<=0&&!a.shield&&!a.inv&&r.clock>1.35&&z<4.12){
       a.vx+=1.296*d;a.bodyCooldown=.764;emit(r,'rub',0,d);r.shake=max(.089,r.shake)
     }
   }
 }
}
function ghostProbe(r){
 if(!r.ghost||r.mode!==1)return;
 const t=(r.clock-r.lapStart)*10,v=r.ghost.data;
 if(t>=v.length/3-1)return;
 const j=floor(t)*3,a=t%1,interp=i=>mix(v[j+i],v[j+i+3],a);
 const s=interp(0)*.1,ghost={s,x:interp(1)*.01,yaw:interp(2)*.01,roll:0,pitch:0,spin:r.clock*77};
 const g=r.route.forks.find(q=>s>=q.start&&s<q.end);
 if(g){
   // Preserve the established three-number trace. Its first full sample
   // inside each fork records the chosen guide rail, including after rescue.
   let k=j;
   // A sample rounded to the entry metre may still be on the seam.
   if(v[k]*.1<=g.start&&k+3<v.length)k+=3;
   while(k>2&&v[k-3]*.1>g.start)k-=3;
   const side=branchAt(g,v[k+1]/100);if(side)ghost.path=side.path
 }
 return ghost
}
function finishLap(r,c,dt){
 const t=r.clock-(c.s-c.lap*r.route.length)/max(c.v,1);
 if(c===r.a){
   const lap=t-r.lapStart;r.laps.push(lap);r.lapStart=t;
   if(r.mode===1){
    if(!r.ghost||lap<r.ghost.best){r.ghost=r.bestGhost={data:r.samples,best:lap,model:c.car.id}}
    r.samples=[];r.traceTime=0
   }
   if(c.lap<3){
     r.flash=.61;
     say(r,c.lap===2?'最后一圈':'第二圈','上一圈  '+clockText(lap),1.78,3);
     emit(r,c.lap===2?'final':'lap');
     c.lastSafe=c.lap*r.route.length
   }
 }
 if(c.lap===3){
   c.done=t;
   if(c===r.a){
     r.finish=t;r.rank=1+r.list.filter(v=>v!==c&&v.done&&v.done<t).length;
     r.result={time:t,rank:r.rank,best:min(...r.laps),laps:[...r.laps],peak:round(c.peak*3.6),style:c.style,flights:c.flights,saves:c.saves};
     r.flash=.826;r.smallLeft=0;
     say(r,'冲线',r.mode===1?'计时完成':'第 '+r.rank+' 名',1.65,6);emit(r,'finish')
   }
 }else c.lap++
}
// The official clock keeps running on the road. Only a qualifying drift
// advances a chain, including one made by an opponent. Links, jumps and
// steering transitions have a short grace period that never earns credit.
const LINK_TIME=2.2,CROWN_SECONDS=5,MIN_CHAIN=3;
const flowRate=s=>s>=6?2:s>=2?1.5:1;
function driftMessage(r,msg,life=.914){r.driftMsg=msg;r.msgLife=life}
function resetChain(r,c,reason=''){
 if(c===r.a&&c.flow>.558){
    if(reason){driftMessage(r,reason+' · 连漂结束',.951);emit(r,'lost')}
    else driftMessage(r,'上段连漂 '+c.flow.toFixed(1)+' 秒',.823)
 }
 c.flow=c.grace=c.links=c.chainTurn=0;c.valid=false
}
function scoreDrift(r,c,old,dt){
 const track=c.path||r.route,sector=track.driftAt(old);
 const live=c.s>c.scoredTo,wasValid=c.valid,home=c===r.a;
 c.scoredTo=max(c.scoredTo,c.s);
 const flying=c.airtime>0||!!track.jumpAt(old);
 if(!flying&&abs(c.x)>5.5&&c.drift>.24&&!c.out&&!turnoutAssist(track,old)){
    if(home&&!c.slip){
       c.slip=.754;c.vx=-Math.sign(c.x)*3.48;c.v*=.852;c.charge=0;c.kick=0;
       r.shake=max(.069,r.shake);emit(r,'rail',0,Math.sign(c.x))
    }
    resetChain(r,c,'擦墙');return
 }
 if(c.v<16||c.out||!live){resetChain(r,c,'');return}
 c.valid=!!(sector&&c.heldDrift&&c.drift>.478&&c.yaw*sector>.245&&!flying&&c.v>=25&&!c.slip);
 if(c.valid){
    const pre=c.flow;
    if(c.chainTurn&&c.chainTurn!==sector){
       c.links++;c.linkPeak=max(c.links,c.linkPeak);
       if(home&&pre>.312){driftMessage(r,'反向接漂',.714);emit(r,'link');r.camKick=max(.093,r.camKick)}
    }
    c.chainTurn=sector;
    c.flow+=dt;c.style+=dt;c.record=max(c.flow,c.record);
    c.grace=LINK_TIME;
    if(r.mode!==1)c.credit+=dt*.10*flowRate(c.flow);
    if(home){
       if(!wasValid&&pre<.001)emit(r,'carve');
       if(flowRate(c.flow)>flowRate(pre)){
         emit(r,c.flow>=6?'goldFlow':'silverFlow');
         r.camKick=max(.074,r.camKick)
       }
    }
 }else if(c.flow){
    if(flying&&c.heldDrift)c.grace=LINK_TIME;
    else c.grace-=dt;
    if(c.grace<=0)resetChain(r,c)
 }
}
function raceLeader(list){
 let top=null;
 for(const c of list){
   if(c.record+.00001<MIN_CHAIN)continue;
   if(!top||c.record>top.record+1e-6||abs(c.record-top.record)<=1e-6&&c.id<top.id)top=c
 }
 return top
}
const allowance=(c,leader)=>c.credit+(leader===c?CROWN_SECONDS:0);
function updatePlaces(r){
 const a=r.a,leader=r.mode===1?null:raceLeader(r.list);
 if(leader===a&&r.leader!==a&&r.clock>3&&r.clock>(r.crownCooldown||0)){
   r.crownCooldown=r.clock+4;
   driftMessage(r,'全场最长  −5 秒',1.102);emit(r,'crown')
 }
 r.leader=leader;
 // Report a provisional *adjusted* place plus the actual on-track place.
 // Only the live gap is estimated. Final rows use interpolated finish times.
 const clock=c=>(c.done||r.clock+(r.total-c.s)/(49+courseGear[r.route.meta.id]))-allowance(c,leader);
 const own=clock(a);let rank=1,pos=1;
 for(const c of r.list)if(c!==a){
   if(c.s>a.s||c.done)pos++;
   if(clock(c)<own)rank++
 }
 r.rank=rank;r.roadRank=pos
}
// Past the stripe a car runs the main circuit under its own power. No
// pickups, steering input, contacts, lap triggers or new drift credit.
function runOut(route,c,dt){
 const v=c.v;
 c.v=damp(c.v,22,1.18,dt);
 const ds=(v+c.v)*.5*dt;
 c.s+=ds;c.spin=mod(c.spin+ds/.412,TAU);
 const lane=clamp(round(c.x/4),-1,1)*3.85;
 c.vx=damp(c.vx,clamp((lane-c.x)*1.47,-2.1,2.1),6,dt);
 c.x=clamp(c.x+c.vx*dt,-5.52,5.52);
 c.yaw=damp(c.yaw,clamp(route.bend(c.s+5)*5+c.vx*.033,-.24,.24),4.3,dt);
 c.pitch=damp(c.pitch,(c.v-v)/dt*.0012,6,dt);
 c.roll=damp(c.roll,c.yaw*.11,6,dt);c.lean*=exp(-dt*6);
 c.drift*=exp(-dt*4);c.braking=v-c.v>6*dt;
 c.airtime=route.jumpAt(c.s)?c.airtime+dt:0;
 c.boost=max(0,c.boost-2*dt);c.perfect=min(c.perfect,c.boost);
 c.boost=min(c.boost,max(0,(c.v-34)/16));
 if(c.drift<.2){c.flow=0;c.valid=false}
}
function advanceField(field,input,dt){
 // In a shared race each human has independent lap, input and HUD state.
 for(const c of field.list){
   const r=field.drivers?.[c.id]||field,a=r.a;
   const track=c.path||r.route;
   for(const key of ['induction','boost','kick','pad','shield','slow','inv','landing','pulse','bodyCooldown','wingTime','vortex','nitroFire','perfect','turbo'])c[key]=max(0,c[key]-dt);
   if(c.done){runOut(r.route,c,dt);continue}
   if(c.out>0){
     c.out=max(0,c.out-dt);c.x+=c.vx*dt;c.roll+=dt*4;c.yaw+=dt*2.67;
     c.v*=exp(-dt*.54);c.s=min(c.lap*track.length-.05,c.s+c.v*dt*.64);
     if(c.out<=0)respawn(r);
     continue
   }
   const bend=track.bend(c.s),turn=track.bend(c.s+max(6,c.v*.31))*.62+bend*.38,air=!!track.jumpAt(c.s);
   if(c===a)drive(r,a,r.controls||input,dt,bend,turn,air);else steerAI(r,c,dt,turn);
   if(c.out>0)continue;
   // At a merge only an approaching opponent gives way, never the driver.
   if(c!==a&&c.fork&&c.fork.end-mod(c.s,track.length)<76){
     for(const front of r.list){
       if(front===c||front.out||front.done||abs(front.x-c.x)>3.68)continue;
       const ds=front.s-c.s;
       if(ds>13||ds<0||(!ds&&c.id<front.id))continue;
       c.v=min(c.v,max(0,front.v+clamp((ds-6.43)*2.1,-7,7),c.v-28*dt))
     }
   }
   const old=c.s;
   const adv=clamp(1+c.x*bend*.72,.89,1.091);
   c.s+=c.v*dt*adv/laneMetre(r,c);
   c.spin=mod(c.spin+c.v*dt/.412,TAU);
   // Retire the last partial drop after physics has received its force.
   const depleted=c===a&&c.spray&&c.nitro===0;
   contact(r,c,old,dt);
   if(depleted)stopJet(c);
   scoreDrift(r,c,old,dt);
   branchTiming(r,c,old);
   relayTiming(r,c,old);
   if(c===a&&r.mode===1&&r.clock-r.lapStart>=r.traceTime){
     const s=round((c.s-(c.lap-1)*track.length)*10),g=c.fork;
     let x=round(c.x*100);
     // Quantise the first trace point on the chosen side of the line,
     // leaving live steering untouched, even on a last-frame lane change.
     if(g&&s>g.start*10&&(!r.samples.length||r.samples[r.samples.length-3]<=g.start*10)){
        const threshold=round(forkThreshold*100);
        x=c.path?g.side*max(x*g.side,threshold):g.triple?clamp(x,1-threshold,threshold-1):g.side*min(x*g.side,threshold-1)
     }
     r.samples.push(s,x,round(c.yaw*100));r.traceTime+=.1
   }
   if(c.s>=track.length*c.lap)finishLap(r,c,dt)
 }
 touchCars(field);
}
// Scoring and the real-time victory lap start with the same random stream.
// Neither can consume a move or advance the other copy's clock.
function finishField(r){
 const list=r.list.map(c=>({...c,spray:c.spray&&{...c.spray}}));
 return {...r,a:list[0],list,rand:r.rand.copy(),events:[],particles:[],trails:[],ghost:null,judging:null}
}
function finalPlaces(r,deadline=Infinity){
 // A big lead can leave minutes of AI driving to adjudicate. The browser
 // slices this work across frames. Offline simulations can finish in one go.
 const board=r.result;
 if(board.rows)return true;
 const continued=r.judging||(r.judging=finishField(r)),list=continued.list;
 let steps=0;
 while(list.some(c=>!c.done)){
   continued.clock+=fixedStep;
   advanceField(continued,null,fixedStep);
   if(deadline!==Infinity&&++steps%24===0&&performance.now()>=deadline)return false
 }
 r.judging=null;
 const {rows,champion}=classify(list,r.mode);
 const place=rows.findIndex(c=>!c.id),a=rows[place];
 Object.assign(board,{rows,rank:place+1,road:a.road,net:a.net,bonus:a.bonus,record:a.record,crown:a.crown,credit:a.credit});
 r.leader=champion?r.list[champion.id]:null;r.rank=place+1;r.roadRank=a.road;
 say(r,'冲线',r.mode===1?'计时完成':'综合第 '+r.rank+' 名',1.65,6);
 return true
}
function classify(list,mode){
 const champion=mode===1?null:raceLeader(list);
 const road=[...list].sort((a,b)=>a.done-b.done||a.id-b.id);
 const rows=list.map(c=>{
   // Rank, display and subtract on the same millisecond clock.
   const elapsed=round(c.done*1000),saving=round(allowance(c,champion)*1000);
   return {id:c.id,car:c.car,road:road.indexOf(c)+1,raw:elapsed/1000,net:(elapsed-saving)/1000,bonus:saving/1000,record:c.record,credit:c.credit,
     style:c.style,crown:champion===c,links:c.linkPeak}
 }).sort((a,b)=>a.net-b.net||b.record-a.record||a.road-b.road);
 return {rows,champion}
}
function simulate(r,input,dt){
 const track=r.route,a=r.a;
 for(const k of ['shake','camKick','flash','callLeft','smallLeft','incomingCD','msgLife'])r[k]=max(0,r[k]-dt);
 if(r.finish){r.sinceStart+=dt;return}
 if(r.countdown>0){
   r.countdown=max(0,r.countdown-dt);const stage=ceil(r.countdown);
   if(stage!==r.tick){
     if(stage===0){
       r.flash=.57;say(r,'GO!','第一圈',1.02,3);emit(r,'go')
     }else emit(r,'beep');
     r.tick=stage
   }
   return
 }
 r.clock+=dt;
 if(r.incoming>0){
   r.incoming-=dt;
   if(r.incoming<=0&&a.inv<=0&&a.shield<=0&&!a.out){
     a.v*=.77;a.slow=1.16;r.shake=.21;emit(r,'hit');notice(r,'脉冲干扰',1)
   }
 }
 advanceField(r,input,dt);
 if(r.finish&&!r.deferPlaces)finalPlaces(r);
 if(!r.finish){
   updatePlaces(r);
   if(r.roadRank<r.prevRank&&r.clock>3.12&&a.inv<=0&&r.clock-r.lastBump>.8){
      if(r.roadRank===1){notice(r,'赛道领先',1.08);emit(r,'pass')}
      else{notice(r,'超越  +5%',.7);addFuel(a,.05)}
      r.lastBump=r.clock
   }
   r.prevRank=r.roadRank
 }
 updateBoostView(r,dt);
 r.driftView=damp(r.driftView,a.drift,7,dt);
 r.driftCam=damp(r.driftCam,clamp(a.yaw*1.28,-1,1)*a.drift,5.51,dt)
}

// Frame the aerial set pieces from the car. A distance envelope also
// works if a driver pauses or coasts very slowly through the scene.
function skyView(r){
 const a=r.a,g=a.fork;
 if(!a.path||!g||r.finish||a.out)return 0;
 const id=g.scene;
 if(![1,3,5,8,9,10,11,13,14,15,16,17,19,20,22,23,24,25,27,28,29,31].includes(id))return 0;
 const y=forkDistance(g,mod(a.s,r.route.length))-g.reveal;
 const end=id===5?250:id===13?257:id===9?301:332;
 return step(-62,-1,y)*step(end,end-71,y)
}
// Separate camera onset from the engine impulse. Accelerate immediately,
// reach 90% of the lens travel at 0.50s, retain the existing release.
function updateBoostView(r,dt){
 const a=r.a;
 if(a.boost>0&&!a.out){
   const pan=r.nitroPan||(r.nitroPan={start:r.boostView,elapsed:0});
   pan.elapsed+=dt;
   r.boostView=mix(pan.start,1,step(0,.62,pan.elapsed))
 }else{
   r.nitroPan=null;
   const target=a.out?0:a.vortex>0?.73:a.induction>0?.58:a.wingTime>0?.53:a.pad>0?.23:a.kick>0?.16:0;
   r.boostView=damp(r.boostView,target,5.4,dt)
 }
}

// Hold the open portion of a fork free of contact and edge penalties.
// Recovery fades back in after the two full-width lanes separate.
function turnoutAssist(road,metres){
 const s=mod(metres,road.length);
 for(const g of road.forks){
   const a=s-g.start,b=g.end-s;
   if(a>=-74&&a<=g.open+45)return step(-74,-34,a)*step(g.open+45,g.open+18,a);
   if(b>=-74&&b<=g.merge+45)return step(-74,-34,b)*step(g.merge+45,g.merge+18,b)
 }
 return 0
}
function planRivalLine(r,c){
 const s=mod(c.s,r.route.length);
 if(c.fork){
   // Merge from an outside lane without wiping out the main field.
   const g=c.fork;
   if(g.end-s<131){
     const line=(c.path?3.98:g.triple?0:c.id%2?-.12:-4.12)*g.side;
     c.target=line;
     if(!r.a.done&&!r.a.out&&abs(c.s-r.a.s)<14&&abs(r.a.x-line)<3.2){
       const safe=lanes.filter(x=>abs(x-r.a.x)>3.46&&!r.list.some(b=>b!==c&&abs(b.s-c.s)<11&&abs(b.x-x)<2.94));
       if(safe.length)c.target=safe.reduce((a,b)=>abs(a-line)<abs(b-line)?a:b)
     }
     return true
   }
 }else for(const g of r.route.forks){
   if(g.start<s||g.start-s>122)continue;
   const key=g.id+c.lap*r.route.forks.length;
   if(c.chosen!==key){
     c.chosen=key;
     const chase=c.s<r.a.s-24;
     const line=mod(c.id*3+c.lap+g.id*2+floor(c.seed),5);
     c.wantCut=line<(chase?4:r.level===0?1:2);
     if(g.triple)c.wantLane=chase&&line<3?(g.saved>=g.other.saved?1:-1):mod(c.lap+g.id+2*c.id,3)-1
   }
   // A single line is enough to choose a road. Reserve that line for
   // the player before the turn-in and let pack-mates use the other two.
   const player=r.a,ds=abs(c.s-player.s);
   const claims=ds<19.5&&!player.out&&!player.done&&
       (player.x*g.side>1.19||player.vx*g.side>2.18||c.wantCut&&ds<10.5);
   let desired=g.triple?4.28*c.wantLane:c.wantCut&&!claims?4.29:mod(c.id,2)?-.22:-4.32;
   let best=Infinity;
   for(const lane of [desired,-4.32,-.22,4.29]){
      let cost=abs(lane-desired)*.258;
      for(const p of r.list){
        if(p===c||p.out||p.done)continue;
        const offset=p.s-c.s;
        if(offset>17||offset<-17)continue;
        const x=lane*g.side;
        if(p===player){
           cost+=12*step(18,6,abs(offset))*step(4.74,2.64,abs(x-p.x-clamp(p.vx*.32,-2.5,2.5)));
           if(lane>2&&claims)cost+=5
        }else if(p.id<c.id||offset>2.5){
           const target=p.target??p.x;
           cost+=5*step(17,4,abs(offset))*step(4.28,2.72,min(abs(x-target),abs(x-p.x)))
        }
      }
      if(cost<best){best=cost;c.target=lane*g.side}
   }
   return true
 }
}
function branchTiming(r,c,old){
 const road=r.route,n=road.length,s=mod(c.s,n),prev=s-(c.s-old),home=c===r.a;
 if(!c.fork){
   for(const mouth of road.forks)if(prev<mouth.start&&s>=mouth.start){
     const side=branchAt(mouth,c.x),g=side||mouth,cut=!!side;
     c.fork=g;c.path=side?.path||null;c.turnId=-1;
     const clear=roadBit(mouth,c.lap)|(mouth.other?roadBit(mouth.other,c.lap):0);
     c.routeLog=(c.routeLog&~clear)|(cut?roadBit(g,c.lap):0);
     if(home){
       r.routeCue={time:r.clock,g,cut};
       notice(r,cut?g.name+' · '+round(g.length)+' 米':'主路 · 连漂充能',1.05);
       if(cut)emit(r,'route',0,g.side)
     }
     break
   }
 }
 const g=c.fork;if(!g)return;
 const split=!!c.path,gate=split?g.altGate:g.mainGate,bit=roadBit(g,c.lap);
 if(split&&home){
   const y=forkDistance(g,s);
   if(y>=g.reveal&&!(r.reveals&bit)){
     r.reveals=(r.reveals||0)|bit;
     r.reveal={g,at:r.clock,lap:c.lap};
     emit(r,g.sound);
     if(g.sound==='rockfall'||g.sound==='eruption'||g.sound==='thunder')r.shake=max(r.shake,.106)
   }
   if(g.sound==='blackout'&&y>g.reveal+297&&forkDistance(g,prev)<=g.reveal+297)emit(r,'returnLight')
 }
 if(prev<gate&&s>=gate&&!(c.gates&bit)){
   c.gates|=bit;
   if(c.valid){
     c.gateHits++;
     const close=r.mode!==1&&r.list.some(b=>b!==c&&b.s>c.s+32);
     c.induction=split?(close?1.65:1.18):.95;
     addFuel(c,split?.085:.25);
     if(home){
       r.flash=max(r.flash,.42);r.camKick=max(r.camKick,.122);
       r.gateFlash={time:r.clock,g,split};
       notice(r,split?close?'追击门 · 超频':'漂移门 · 弹射':'漂移门 · 氮气 +25%',1.01);
       emit(r,'induction',0,split?1:.7)
     }
   }else if(home)notice(r,'漂移穿门可加速',.81)
 }
 if(s>=g.end){
   if(split&&!(c.merged&bit)){
     c.merged|=bit;c.saved+=g.saved;
     if(home)notice(r,'汇入主路 · 少跑 '+g.saved+' 米',1.17)
   }
   c.fork=null;c.path=null;c.turnId=-1
 }
}


// The pick-ups sit on an outside lane in the track's own reference frame.
// The whole frame rolls with the car, including at the inverted apex.
function upcomingRelay(road,c,s,range=117){
 for(const node of road.relays){
   if(node.s<=s)continue;
   if(node.s-s>range)return;
   if(!(c.relaySeen&relayBit(c,node)))return node
 }
}
function relayBit(c,node){return 1<<(6*(c.lap-1)+node.id)}
function relayTiming(r,c,old){
 const road=r.route;
 if(!road.relays.length)return;
 const s=mod(c.s,road.length);
 if(s>road.relays[road.relays.length-1].s+2)return;
 for(const node of road.relays){
   if(s<node.s)break;
   if(s-(c.s-old)>=node.s)continue;
   const bit=relayBit(c,node);if(c.relaySeen&bit)continue;
   c.relaySeen|=bit;
   if(c.x*node.side<relayEdge||c.slip>0){
     if(c===r.a)notice(r,'换到发光车道可充能',.88);
     break
   }
   c.relayHits|=bit;c.loopHits++;
   const perfect=node.index===2&&(c.relayHits&(bit|bit>>1|bit>>2))===(bit|bit>>1|bit>>2);
   addFuel(c,.06);
   if(perfect)c.induction=max(c.induction,1.57);
   if(c===r.a){
     r.relayFlash={at:r.clock,ink:node.ink,perfect};
     if(perfect){
       r.flash=max(r.flash,.43);r.camKick=max(r.camKick,.111);
       notice(r,'三连全中 · 回环弹射',1.26);emit(r,'induction')
     }else{
       notice(r,'回环充能 · 氮气 +6%',.59);emit(r,'relay'+node.index)
     }
   }
   break
 }
}
