function createLan(){
 let ws,room,match,link,retries=0,retryTimer,results=false;
 const layer=document.createElement('section');
 layer.id='lan';layer.hidden=true;layer.setAttribute('role','dialog');layer.setAttribute('aria-label','多人联机');
 document.body.append(layer);
 const banner=document.createElement('div');
 banner.id='netBanner';banner.hidden=true;document.body.append(banner);
 const send=data=>{if(ws?.readyState===1)ws.send(JSON.stringify(data))};
 function show(title,content,footer){
   layer.hidden=false;
   layer.innerHTML=`<div class="netPanel"><header><b>${title}</b><button id="netBack">${match?'继续':'离开'}</button></header>
    ${content}<footer><span id="netNote" role="status"></span>${footer}</footer></div>`;
   el('netBack').onclick=back
 }
 function note(msg){if(el('netNote'))el('netNote').textContent=msg}
 let pendingInstall,installed=false;
 const standalone=matchMedia('(display-mode: standalone)');
 window.addEventListener('beforeinstallprompt',event=>{
   event.preventDefault();pendingInstall=event
 });
 window.addEventListener('appinstalled',()=>{
   installed=true;pendingInstall=null;
   el('addToHome')?.remove()
 });
 function installRow(){
   if(installed||standalone.matches||navigator.standalone)return '';
   return `<button id="addToHome" data-act="install" class="setting">
     <img src="/apple-touch-icon.png" width="40" height="40" alt="">
     <span><strong>添加到桌面</strong><small>从「电光四驱」图标直接进入车库</small></span>${icon('right')}</button>`
 }
 async function install(){
   if(pendingInstall){
     const prompt=pendingInstall;pendingInstall=null;
     try{await prompt.prompt();return}catch{/* Browser withdrew the prompt. */}
   }
   const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
   const android=/Android/i.test(navigator.userAgent);
   const steps=ios?[
     '在 Safari 打开游戏，点「分享」。',
     '选择「添加到主屏幕」。',
     '若有「作为网页 App 打开」，将它打开，再点「添加」。'
   ]:android?[
     '在 Chrome 打开游戏，点右上角的 ⋮。',
     '选择「添加到主屏幕」，或在「安装并创建快捷方式」中选「创建快捷方式」。',
     '确认名称为「电光四驱」，点「添加」。'
   ]:[
     '在 Chrome 或 Edge 的菜单中选择安装此网站或创建快捷方式。',
     '在 Mac 上使用 Safari 时，选择「文件」里的「添加到程序坞」。'
   ];
   modal('install','添加到桌面','',`<div class="installGuide">
     <div><img src="/apple-touch-icon.png" width="44" height="44" alt="">电光四驱</div>
     <ol>${steps.map(step=>'<li>'+step+'</li>').join('')}</ol>
     <p>打开游戏时，请连接飞牛所在的网络。${!ios&&!window.isSecureContext?'当前为 HTTP 地址，快捷方式可能在浏览器中打开。':''}</p>
     <button class="hot" data-act="settings">返回设置</button></div>`,'mid');
   trackMotion()
 }
 function init(){
   const b=document.createElement('button');b.id='multiplayer';b.textContent='多人联机';
   b.onclick=()=>entry();el('turn').after(b);
   const code=location.hash.match(/^#room-(\d{4})$/);
   if(code)entry(code[1])
 }
 function entry(code=''){
   show('多人联机',`<div class="netForm">
    <div class="netCar"><img src="${photo(opt.car)}" alt=""><b>${cars[opt.car].cn} · ${schemes[opt.paint][0]}</b></div>
    <div><label>车手昵称<input id="netName" maxlength="10" placeholder="自动生成昵称"></label>
    <button id="netCreate" class="netHot">创建房间</button>
    <div class="netJoin"><input id="netCode" inputmode="numeric" maxlength="4" placeholder="四位房号" aria-label="房间号"><button id="netJoin">加入</button></div></div>
    </div>`,'');
   el('netName').value=local.get('lanName','');el('netCode').value=code;
   el('netBack').textContent='返回车库';
   note('漂移竞速 · 2–6 人 · 空位由 AI 补齐');
   const connect=type=>{
     const code=el('netCode').value.trim(),name=el('netName').value.trim();
     if(type==='join'&&!/^\d{4}$/.test(code))return note('请输入四位房号');
     audioEngine.unlock();local.set('lanName',name);
     note('正在连接…');open({type,code,name,car:opt.car,paint:opt.paint,course:opt.course,reverse:G.reverse,level:opt.level})
   };
   el('netCreate').onclick=()=>connect('create');el('netJoin').onclick=()=>connect('join');
   el('netCode').onkeydown=e=>{if(e.key==='Enter')connect('join')}
 }
 function open(first){
   ws?.close();
   const s=ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws');
   s.binaryType='arraybuffer';
   s.onopen=()=>{if(s===ws)send({...first,protocol:2})};
   s.onmessage=e=>{
     if(ws!==s)return;
     const m=typeof e.data==='string'?JSON.parse(e.data):unpackSnapshot(e.data);
     if(m.type==='pong'){link?.pong(m.at);return}
     if(m.type==='error'){
       if(first.type==='resume'&&match){quit();entry();note(m.message)}
       else note(m.message);
     }else if(m.type==='room'){
       room=m;
       if(match)endView();
       if(!results)lobby()
     }else if(m.type==='load'){
       retries=0;
       if(match&&G.race?.online){link.reconnect();banner.hidden=true;send({type:'loaded'});return}
       load(m)
     }else if(m.type==='frame'&&match&&G.race?.online)receive(m);
     else if(m.type==='results'&&match)board(m.rows)
   };
   s.onclose=()=>{
     if(s!==ws)return;
     if(match&&room&&retries++<8){
       cleanInput();
       banner.textContent='正在重连…';banner.hidden=false;
       retryTimer=setTimeout(()=>open({type:'resume',code:room.code,token:room.token}),1000)
     }else{
       const code=room?.code;
       quit();entry(code);note('连接已断开，请重新加入')
     }
   }
 }
 function lobby(){
   const {code,players,course,reverse,level=1,me}=room,host=me===0;
   const seats=Array.from({length:6},(_,i)=>{
     const p=players[i];
     if(!p)return '<div class="netSeat bot"><b>0'+(i+1)+'</b>AI 补位</div>';
     return `<div class="netSeat ${me===i?'mine':''}"><img src="${photo(p.car)}" alt=""><div><b></b><small>${cars[p.car].cn} · ${schemes[p.paint][0]}</small></div><em>${!i?'房主':p.ready?'已准备':'待准备'}</em></div>`
   }).join('');
   show('房间 <strong>'+code+'</strong>',`<div class="netTrack">
     <select id="netCourse" aria-label="选择赛道" ${host?'':'disabled'}>${tracks.map((t,i)=>'<option value="'+i+'" '+(i===course?'selected':'')+'>'+t.name+'</option>').join('')}</select>
     <button id="netDir" ${host?'':'disabled'}>${reverse?'逆向':'正向'}</button><span>漂移竞速 · 3 圈</span>
     <select id="netLevel" aria-label="电脑难度" ${host?'':'disabled'}>${rivalLevels.map((v,i)=>'<option value="'+i+'" '+(i===level?'selected':'')+'>电脑 · '+v.name+'</option>').join('')}</select>
     <button id="invite">复制邀请</button></div><div class="netGrid">${seats}</div>`,
     '<button class="netHot" id="netReady">'+(host?'开始比赛':players[me].ready?'取消准备':'准备')+'</button>');
   $$('.netSeat:not(.bot) div b').forEach((el,i)=>el.textContent=players[i].name+(me===i?' · 我':''));
   // Don't leave a stale Start button active while a change is in flight.
   const change=message=>{
     el('netReady').disabled=true;
     note('正在同步房间设置…');
     send(message)
   };
   el('netDir').onclick=()=>change({type:'track',course,reverse:!reverse});
   el('netCourse').onchange=e=>change({type:'track',course:Number(e.target.value),reverse});
   el('netLevel').onchange=e=>{
     const value=Number(e.target.value);
     if(value!==level)change({type:'difficulty',level:value})
   };
   el('invite').onclick=async()=>{
     const url=location.origin+'/#room-'+code;
     try{await navigator.clipboard.writeText(url);note('邀请链接已复制')}
     catch{window.prompt('复制链接邀请车手',url)}
   };
   const ready=players.length>=2&&players.slice(1).every(p=>p.ready);
   el('netReady').disabled=host&&!ready;
   el('netReady').onclick=()=>send(host?{type:'start'}:{type:'ready',ready:!players[me].ready,level});
   note(players.length+' / 6 人 · '+(ready?'等待房主开赛':players.length<2?'邀请好友加入':'等待车手准备'))
 }
 function load(m){
   match=m;results=false;link=new RaceLink(()=>ws);layer.hidden=true;
   audioEngine.prepare(m.course);showBoot('正在铺设'+courseTitle(m.course,m.reverse)+'…');
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(match!==m)return;
     try{
       const r=startRace(getRoute(m.course,m.reverse),selectedCar(),0,m.level);
       r.online=true;
       // The renderer expects local vehicle zero. Keep a separate wire index.
       const order=m.lineup.map((_,i)=>i);order.unshift(...order.splice(m.me,1));
       r.bySlot=[];
       r.list.forEach((c,i)=>{
         const slot=order[i],p=m.lineup[slot];
         c.car=finishCar(cars[p.car],p.paint);c.slot=slot;r.bySlot[slot]=c;
         if(i&&p.human){
           const tag=c.tag=document.createElement('span');
           tag.className='netTag';tag.textContent=p.name;tag.hidden=true;el('hud').append(tag)
         }
       });
       G.race=r;visual.loadRace(r);quality=1;pace.start();screen('race');resize();createHUD(r);
       audioEngine.frame(r,true);document.activeElement?.blur();
       banner.textContent='等待车手载入赛道';banner.hidden=false;send({type:'loaded'})
     }catch(e){quit();entry();note('载入失败 · '+e.message)}
   }))
 }
 function receive(m){
   const r=G.race;
   if(!link.receive(r,m,performance.now()))return;
   netSignals.forEach((k,i)=>r[k]=m.signals[i]);
   ['reveal','gateFlash','routeCue'].forEach((k,i)=>{
     const cue=m.cues[i];r[k]=cue?{...cue,g:r.route.branches[cue.g]}:null
   });
   r.leader=r.bySlot[m.leader]||null;
   r.events.push(...m.events);
   if(r.events.length>64)r.events.splice(0,r.events.length-64);
   banner.hidden=!r.a.done&&m.left>45;
   if(!banner.hidden)banner.textContent=(r.a.done?'已冲线 · 等待结算':'剩余时间')+' '+ceil(m.left)+' 秒'
 }
 function capture(input){
   if(!link||!G.race?.online||G.race.a.done)return;
   link.input(layer.hidden?input:noInput(),performance.now());
   pulses.clear()
 }
 function render(r,input,dt){
   capture(input);
   if(!link.packet)return;
   const now=performance.now();
   if(now-link.received>3000&&ws?.readyState===1)ws.close();
   link.predict(r,now,dt);
   link.opponents(r,now,dt);
   if(opt.network){
     const slow=now-link.received>300;
     r.networkText=round(pace.hz||0)+' FPS · '+(slow?'等待同步':round(link.rtt)+' ms · 抖动 '+round(link.jitter)+' ms')
   }
 }
 function labels(r,cam){
   const {vp}=cam;
   for(const c of r.list){
     if(!c.tag)continue;
     const tag=c.tag;
     if(c.out||c.done||c.s-r.a.s>85||c.s-r.a.s< -9||c.path!==r.a.path){
       tag.hidden=true;continue
     }
     const [x,y,z]=pos(ridePose(r.route,c).ch,0,2.15,0);
     const row=i=>vp[i]*x+vp[i+4]*y+vp[i+8]*z+vp[i+12];
     const w=row(3),u=row(0)/w,v=row(1)/w;
     tag.hidden=w<3||abs(u)>.9||abs(v)>.8;
     if(!tag.hidden){
       tag.style.left=(1+u)*50+'%';tag.style.top=(1-v)*50+'%';
       tag.style.opacity=clamp((85-w)/35,.4,1)
     }
   }
 }
 function menu(){
   if(!layer.hidden)return;
   cleanInput();
   capture(noInput());
   show('比赛进行中','<p>比赛继续计时，已松开油门。</p>',
     '<button id="netQuit">退出比赛</button><button class="netHot" id="netReset">回到赛道</button>');
   el('netQuit').onclick=quit;el('netReset').onclick=()=>{reset();back()}
 }
 function reset(){send({type:'reset'})}
 function endView(){
   $$('.netTag').forEach(tag=>tag.remove());
   match=null;link=null;banner.hidden=true;home()
 }
 function board(rows){
   const {lineup,me}=match;endView();results=true;
   show('综合排名',`<div class="netBoard">${rows.map((v,i)=>`<div class="${me===v.id?'mine':''}"><b>${i+1}</b><span></span><small>${v.net==null?'':(v.crown?'★ ':'')+'−'+v.bonus.toFixed(2)+' s'}</small><b>${v.net==null?'未完赛':clockText(v.net)}</b></div>`).join('')}</div>`,
     '<button id="nextRound" class="netHot">返回房间</button>');
   $$('.netBoard span').forEach((el,i)=>el.textContent=lineup[rows[i].id].name);
   el('nextRound').onclick=()=>{results=false;lobby()};
   note('三圈用时减去漂移抵时')
 }
 function back(){if(match)layer.hidden=true;else quit()}
 function quit(){
   clearTimeout(retryTimer);send({type:'leave'});ws?.close();ws=null;room=null;results=false;
   if(match)endView();
   banner.hidden=layer.hidden=true;cleanInput();
   if(location.hash.startsWith('#room-'))history.replaceState(null,'',location.pathname)
 }
 return {init,installRow,install,capture,render,labels,menu,reset,back,isOpen:()=>!layer.hidden}
}
