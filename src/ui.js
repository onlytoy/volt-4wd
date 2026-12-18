const $=sel=>document.querySelector(sel),$$=sel=>[...document.querySelectorAll(sel)];
const el=id=>document.getElementById(id);
const icon=(id,extra='')=>'<svg '+extra+' aria-hidden="true"><use href="#i-'+id+'"/></svg>';
const ok='<span class="mark">'+icon('check')+'</span>';
const paintHex=v=>'#'+v.toString(16).padStart(6,'0');
const photo=i=>previews[i]||'';
const touchDevice=window.matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
const local={get(k,d=null){try{const s=localStorage.getItem('volt-4wd.open.1.'+k);if(s)return JSON.parse(s)}catch(_){}return d},
 set(k,value){try{localStorage.setItem('volt-4wd.open.1.'+k,JSON.stringify(value));return true}catch(_){return false}}};
const defaults={network:false,car:16,paint:0,course:0,mode:0,level:1,sound:true,music:true,auto:false,quality:0,calm:matchMedia('(prefers-reduced-motion: reduce)').matches};
function loadSettings(){
 const cfg={...defaults},stored=local.get('config',{});
 for(let [k,v] of Object.entries(defaults)){
   const q=stored?.[k];
   if(typeof v==='boolean'&&typeof q==='boolean')cfg[k]=q;
   else if(typeof v==='number'&&Number.isInteger(q)&&q>=0&&q<({car:cars.length,paint:schemes.length,course:tracks.length,mode:3,level:rivalLevels.length,quality:3})[k])cfg[k]=q
 }
 // Older touch clients saved auto=true even when only the car was changed.
 // Treat it as a preference only after the player opts in on this version.
 if(touchDevice&&stored?.throttleVersion!==2)cfg.auto=false;
 return cfg
}
const opt=loadSettings(),audioEngine=new AudioEngine(),G={screen:'boot',sheet:'',race:null,reverse:false,touch:touchDevice,settings:opt,frames:0};
const persist=()=>local.set('config',{...opt,throttleVersion:2});
const records=local.get('results',{})||{};
let visual=null;
// Direction is a choice for this session. Existing forward records keep
// their original names, while the return trip has its own personal best.
const courseKey=(i,back=G.reverse)=>(back?'R':'')+i;
const courseTitle=(i,back=G.reverse)=>tracks[i].name+(back?' · 逆向':'');
const selectedCar=()=>finishCar(cars[opt.car],opt.paint);
function carGuide(c){
 const best=max(c.speed,c.accel,c.grip);
 const trait=({1:'直道极速',2:'起步加速',3:'直线冲刺',4:'弯道操控',5:'高速过弯',6:'出弯提速',7:'全能均衡'})[
    (c.speed===best?1:0)+(c.accel===best?2:0)+(c.grip===best?4:0)];
 const title=skillName(c);
 if(c.family===1)return {trait,title,short:'凌空三旋',line:'跳台喷氮气 ≥ '+tornado.speed+' km/h',
   tip:'喷氮气，以 '+tornado.speed+' km/h 以上起跳',reward:'极速 +'+tornado.gain+' km/h · '+tornado.seconds+' 秒',place:'车身空中连转三圈，落地后车尾保留双螺旋光迹'};
 if(c.family===2)return {trait,title,short:'弯心弧光',line:'弯中蓄力 40% 后松漂',tip:'弯中蓄力四成，松漂展开尾翼弧光',
   reward:'极速 +'+arcWing.gain+' km/h · '+arcWing.seconds+' 秒',place:'看车速下方的黄色蓄力条，越过刻度就能展翼'};
 return {trait,title,short:'连漂尾焰',line:'连漂 2 秒紫焰，6 秒金焰',tip:'弯中连漂，后轮光迹随时长变色',
   reward:'2 秒紫焰 · 6 秒金焰',place:'漂移竞速和道具赛中，连漂越久抵时越多'}
}
function updateGarage(rebuild=false){
 const car=selectedCar(),meta=tracks[opt.course],mode=modes[opt.mode];
 if(rebuild&&visual)visual.select(car);
 el('number').textContent=car.no;el('total').textContent='/ '+cars.length;
 const tag=el('familyName');
 tag.dataset.line=car.family||0;
 tag.textContent=['STREET','逐日 '+badgeName(car),'弦月 '+badgeName(car),'RACING'][car.family||0];
 const title=el('carName');title.textContent=car.cn;
 title.classList.toggle('long',car.cn.length>=5);el('carEN').classList.toggle('long',car.en.length>=16);
 el('carEN').textContent=car.en;el('inspectTitle').textContent=car.cn+'  /  '+schemes[opt.paint][0];
 el('specs').innerHTML=[['极速',car.speed,'speed'],['加速',car.accel,'bolt'],['操控',car.grip,'grip']].map(([name,val,ico])=>
  '<div class="stat">'+icon(ico)+'<label>'+name+'</label><div class="specBar">'+Array.from({length:10},(_,i)=>'<i class="'+(i<val?'on':'')+'"></i>').join('')+'</div><strong>'+val+'</strong></div>').join('');
 const guide=carGuide(car);
 el('signature').innerHTML=`<div><b>${guide.short}</b><em>${guide.reward}</em></div><span>${guide.tip}</span>`;
 el('signature').dataset.kind=car.family||0;
 el('colors').innerHTML=schemes.map(([name,p],i)=>{
   const orig=cars[opt.car],a=p||[orig.paint,orig.side];
   return `<button data-act="paint" data-id="${i}" aria-label="${name}涂装" aria-pressed="${i===opt.paint}" title="${name}" class="paint ${i===opt.paint?'on':''}" style="--color:${paintHex(a[0])};--stripe:${paintHex(a[1])}"></button>`
 }).join('');
 el('courseName').textContent=meta.name;
 el('courseFacts').textContent=(meta.length/1000).toFixed(2)+' km  ·  '+(G.reverse?'逆向':'3 圈');
 el('modeName').textContent=mode.name;el('modeFacts').textContent=mode.short;
 el('modeSVG').setAttribute('href','#i-'+mode.icon);
 $('.sceneImg').style.setProperty('--road','url("'+photo('t'+opt.course)+'")');
 el('soundSVG').setAttribute('href',opt.sound?'#i-sound':'#i-mute');
 el('full').hidden=!document.fullscreenEnabled;
 audioEngine.set(opt.sound,opt.music)
}
function modal(key,title,tag,inner,cls='',dismiss=true){
 G.sheet=key;const box=el('dialog'),panel=el('sheet');box.hidden=false;
 panel.className=cls;panel.dataset.sheet=key;
 panel.innerHTML=`<header class="sheetHead"><h2>${title}<small>${tag}</small></h2>${dismiss?'<button class="tool" data-act="close" aria-label="关闭">'+icon('close')+'</button>':''}</header><div class="sheetBody">${inner}</div>`;
 box.setAttribute('aria-label',title);
 const selected=$('#sheet .active'),view=$('.sheetBody');
 if(selected&&view.scrollHeight>view.clientHeight)selected.scrollIntoView({block:'nearest'});
}
function closeSheet(){
 if(audioEngine.audition)audioEngine.stopSong();
 G.sheet='';el('dialog').hidden=true;
 if(G.screen==='paused')pauseSheet();
 trackMotion()
}
function openCars(family=cars[opt.car].family||0){
 const tabs=[1,2,3,0].map(j=>`<button data-act="family" data-id="${j}" aria-pressed="${j===family}">${['街道组','逐日系','弦月系','竞速组'][j]} <i>${cars.filter(c=>(c.family||0)===j).length}</i></button>`).join('');
 const inner=cars.filter(c=>(c.family||0)===family).map(c=>{const i=c.id,m=carGuide(c);return `<button class="carCard ${i===opt.car?'active':''}" data-act="car" data-id="${i}"><img alt="" src="${photo(i)}"><strong><small>${c.no}</small>${c.cn}</strong>${badgeName(c)?'<span class="seriesMark" data-line="'+c.family+'">'+(c.family===1?'逐日':'弦月')+' '+badgeName(c)+'</span>':''}<span class="apt"><b>${m.trait}</b><em>${m.short}</em></span><span class="trigger">${m.line}</span>${i===opt.car?ok:''}</button>`}).join('');
 const headline=['街道 · 连漂尾焰','逐日 · 高速飞跃','弦月 · 弯中展翼','竞速 · 连漂尾焰'][family];
 modal('cars','选择赛车',headline,'<div class="families">'+tabs+'</div><div class="carGrid">'+inner+'</div>','wide')
}
function courseLegs(i){
 const parts=previews.plans[i].branches;
 return G.reverse?parts.map(b=>({...b,side:-b.side,start:tracks[i].length-b.end})).reverse():parts
}
function openTracks(){
 const inner=tracks.map((c,i)=>{
   const r=previews.plans[i],rec=records[courseKey(i)+'-'+opt.mode];
   const keys=c.legs?`<span><b>${r.forks}</b>处三岔</span><span>${3**r.forks} 种走法</span>`:
     courseLegs(i).map((g,j)=>`<span aria-label="第${j+1}处分流靠${g.side<0?'左':'右'}，${g.name}"><b>${g.side<0?'←':'→'}</b>${g.name}</span>`).join('');
   return `<button class="roadCard ${i===opt.course?'active':''}" data-act="track" data-id="${i}"><span class="routePhoto"><img alt="" src="${photo('t'+i)}"><span class="routeKeys">${keys}</span></span><canvas width="220" height="140"></canvas><div class="meta"><div class="tag">${c.number} / ${c.en}</div><strong>${c.name}${c.legs?'<em class="newCourse">NEW</em>':''}</strong><p>${(c.length/1000).toFixed(2)} km · ${r.flights} 次飞跃<br>落差 ${r.elevation} m · ${r.branches.length} 条捷径</p><div class="best">最佳单圈 <i>${clockSmall(rec?.best)}</i></div></div>${i===opt.course?ok:''}</button>`
 }).join('');
 const book=`<button class="albumLink" data-act="atlas" data-id="${opt.course}"><span><span>${[3,15,5,29].map(j=>`<img alt="" src="${photo('s'+j)}">`).join('')}</span></span><strong>捷径图鉴 ${icon('right')}</strong><small>32 条路线 · 入口与奖励</small></button>`;
 modal('tracks','选择赛道','COURSES  /  '+String(tracks.length).padStart(2,'0'),'<div class="trackGrid">'+inner+book+'</div>','wide');
 $('.sheetHead .tool').insertAdjacentHTML('beforebegin',`<div class="direction" role="group" aria-label="发车方向">${['正向','逆向'].map((dir,k)=>`<button data-act="direction" data-id="${k}" aria-pressed="${!!k===G.reverse}">${dir}</button>`).join('')}</div>`);
 $$('.roadCard canvas').forEach((c,i)=>{
   const ctx=c.getContext('2d'),r=previews.plans[i],path=new Path2D(r.plan);
   ctx.lineJoin=ctx.lineCap='round';
   const stroke=(p,col,w)=>{ctx.strokeStyle=col;ctx.lineWidth=w;ctx.stroke(p)};
   stroke(path,'#040d28d4',13);stroke(path,'white',6);
   for(const g of r.branches){
     const branch=new Path2D(g.path);stroke(branch,'#0a192d',6);stroke(branch,paintHex(g.color),4)
   }
 })
}
function openAtlas(i){
 const course=tracks[i],branches=courseLegs(i),n=tracks.length;
 const nav=(d,name,dir)=>`<button data-act="atlas" data-id="${mod(i+d,n)}" aria-label="${name}">${icon(dir)}</button>`;
 const cover=`<div class="albumNav">${nav(-1,'上一条赛道','left')}<div><strong>${course.number}　${courseTitle(i)}</strong><p>${course.legs?'居中连漂蓄能，左右各有独立捷径':'在标记的分岔前靠向箭头一侧'}</p></div>${nav(1,'下一条赛道','right')}</div>`;
 const photos=branches.map(g=>`<article style="--ink:${paintHex(g.color)}"><div><img alt="${g.title}" src="${photo('s'+g.scene)}"><b>${g.side<0?'← 左':'右 →'} · ${g.start} m</b><em>${g.title}</em></div><strong>${g.name}</strong><p>全长 ${g.length} m <span>少跑 ${g.saved} m</span></p></article>`).join('');
 modal('atlas','捷径图鉴','ROUTE BOOK',`<div class="albumGrid">${photos}</div>`,course.legs?'wide':'mid');
 $('.sheetHead').insertAdjacentHTML('afterend',cover);
 $('.sheetBody').insertAdjacentHTML('afterend',`<div class="albumActions"><button data-act="tracks">返回选图</button><button data-act="track" data-id="${i}">选择${course.name}${G.reverse?' · 逆向':''}</button></div>`)
}
function openModes(){
 modal('modes','比赛模式','RACE MODE','<div class="modeGrid">'+modes.map((c,i)=>
  `<button class="modeCard ${i===opt.mode?'active':''}" data-act="mode" data-id="${i}">${icon(c.icon)}<strong>${c.name}</strong><p>${c.desc}</p>${opt.mode===i?ok:''}</button>`).join('')+'</div>','mid')
}
function statsRow(){
 if(!playStats.available)return '';
 const on=playStats.enabled();
 return `<div class="setting statsRow"><div><strong>参与匿名统计</strong><small>自愿开启，按日汇总访问、进入车库、发车、完赛和复玩。仅发送日期、入口类别和计数事件。</small></div>
   <button class="toggle ${on?'on':''}" data-stats-switch data-act="statsChoice" role="switch" aria-label="参与匿名统计" aria-checked="${on}"></button></div>`
}
function statsSheet(){
 modal('statsInfo','匿名统计','PLAY STATS',statsRow()+
   '<p class="statsNote">帮王 Sir 看看有多少人真的开跑、又跑了一局。官网和游戏共用开关，随时可以关闭，不影响游玩。</p>'+
   '<p class="statsNote">浏览器在本地按北京时间去重。计数服务只保存每日合计，分为抖音专链和其他入口。不会上传账号、成绩或设备标识。</p>')
}
function settingsSheet(){
 const row=(key,title,desc,opts)=>`<div class="setting"><div><strong>${title}</strong>${desc?'<small>'+desc+'</small>':''}</div>${opts?
  '<div class="choiceSet">'+opts.map((v,i)=>`<button data-act="set" data-key="${key}" data-id="${i}" class="${opt[key]===i?'on':''}" aria-pressed="${opt[key]===i}">${v}</button>`).join('')+'</div>':
  `<button class="toggle ${opt[key]?'on':''}" role="switch" aria-label="${title}" aria-checked="${opt[key]}" data-act="set" data-key="${key}"></button>`}</div>`;
 const scroll=G.sheet==='settings'?$('.sheetBody').scrollTop:0;
 modal('settings','设置','SETTINGS',
   (!G.race&&lan?lan.installRow():'')+
   (G.touch?steeringSettings():'')+
   (G.race?'':row('level','对手强度',lan?'单人赛和创建房间时使用，房主可在房间中调整':'计时赛无对手',rivalLevels.map(v=>v.name)))+
   row('quality','画面质量','自动根据帧率调节',['自动','精细','流畅'])+
   `<div class="setting"><div><strong>实测帧率</strong><small>比赛计时下方显示每秒帧数和平均帧间隔</small></div><button data-act="showFps" class="toggle ${G.showFps?'on':''}" role="switch" aria-label="实测帧率" aria-checked="${!!G.showFps}"></button></div>`+
   (lan?row('network','联机网络状态','显示帧率、网络往返延迟和数据包抖动'):'')+
   row('auto','自动加速','默认关闭。开启后不用按油门，车辆会自动加速')+
   row('calm','减少动态效果','减弱镜头拉伸，关闭抖动和速度线')+
   statsRow()+
   row('sound','游戏声音','包括电机声、提示和音乐')+
   row('music','背景音乐','比赛中循环播放')+
   (opt.music&&opt.sound?`<div class="songRow"><div>${icon('sound')}${songs[songFor(opt.course)[0]].name}<small>${scoreSheet.credit}</small></div><button data-act="listen" id="listen">${audioEngine.audition?'停止':'试听'}</button></div>`:''));
 $('.sheetBody').scrollTop=scroll;wheelChanged()
}
function helpSheet(){
 const line=(ic,t,body)=>`<article><b>${icon(ic)}${t}</b><p>${body}</p></article>`;
 const guide=carGuide(selectedCar());
 const special=guide.tip+'。'+guide.place+'。'+guide.reward+'。';
 const route=G.race?.route||getRoute(opt.course,G.reverse);
 const alternate=route.forks.map((g,i)=>{
   if(g.other){
     const [L,R]=g.side<0?[g,g.other]:[g.other,g];
     return '第'+(i+1)+'处　左 '+L.name+' 省'+L.saved+'米，中 '+route.meta.legs[g.id].centre+'，右 '+R.name+' 省'+R.saved+'米。'
   }
   return '第'+(i+1)+'处分流靠'+(g.side<0?'左':'右')+'，进入'+g.name+'（'+(g.length/1000).toFixed(2)+' km），少跑 '+g.saved+' 米。'+(g.title===g.name?'':'沿途可见「'+g.title+'」。')
 }).join('<br>');
 const html=line('grip','油门与方向',(G.touch?steerHelp[wheel.mode]:'车辆会辅助跟弯，左右调整路线。')+(G.touch?(opt.auto?'已开启自动加速，专心选路线和漂移即可。':'按住绿色加速键起步，按住漂移键会自动补油。两键都松开就自然减速。'):'按 <kbd>W</kbd> 或 ↑ 加速，<kbd>A</kbd> <kbd>D</kbd> 或 ← → 转向。按住空格漂移会自动补油。手动模式下松开加速和漂移键自然减速。')+'设置里能切换自动加速。')+
 line('drift','急弯保速','看见金色箭头就按住'+(G.touch?'漂移键':'<kbd>空格</kbd>')+'，车辆会自动反向接漂。靠近护栏时往内侧修正方向。出弯时松开漂移，接着按加速可利用出弯加速。')+
 line('timer','连续漂移','弯中时速达到 90 公里并成功甩尾才开始计时。短直道有 '+LINK_TIME+' 秒接漂，飞跃时按住可保留连漂。直道和腾空不加分，擦墙或掉出赛道会中断。')+
 line('crown','怎么赢','竞速和道具赛按三圈用时减去抵时排名。每漂 1 秒抵 0.1 秒，连到 2 秒后按 1.5 倍，6 秒后按 2 倍。满 3 秒且全场最长再抵 5 秒。计时赛只比实际用时。')+
 line('view','冲线与集锦','冲线后赛车自动巡航。综合排名按漂移抵时后的用时排列，切到个人成绩可看每圈用时。精彩集锦自动播放一次，点跳过返回成绩，也可以随时重看。'+(G.touch?'轻触下方进度条切换镜头。':'按空格播放或跳过，← → 切换镜头。'))+
 line('bolt','氮气点喷','有一点就能用。轻点'+(G.touch?'蓝键':'<kbd>Shift</kbd> 或 <kbd>N</kbd>')+'开喷，金色亮段外再点就停喷。长按则松手即停。漂移和绿色加速带可补充氮气。'+(G.touch&&wheel.mode==='stick'?'按住漂移上滑也能开喷，滑回后可以再上滑。':''))+
 line('bolt','完美氮气','白线进入金色亮段时再'+(G.touch&&wheel.mode==='stick'?'点蓝键或再上滑':'按一次氮气')+'，极速额外提高 '+perfectJet.gain+' km/h，消耗减半，最多持续 '+perfectJet.duration+' 秒。每次开喷可触发一次。')+
 line('bolt',guide.title,special)+
 line('flag',courseTitle(route.meta.id)+' · 捷径',alternate)+
 line('flag','进岔路','在发光分界线前选好车道，小地图的彩色线是捷径。三岔口的左、右数字是可少跑的米数。居中走主路，按住漂移补氮气。')+
 line('road','逆向发车','选图时切换正向或逆向。再次打开网页时恢复正向。两个方向分别记录成绩和计时赛幽灵车。在选图页最后一张卡片查看捷径图鉴。')+
 line('grip','漂移门','甩尾穿过发光线圈，主路可多补四分之一氮气，捷径会弹射加速。落后时捷径的推力持续更久。')+
 line('bolt','回环换道','回环内跟随灯光换道。每压中一块发光板补 6% 氮气，三块全中再获得一次弹射。方向始终按眼前的画面判断。')+
 line('restart','道具与复位','道具赛中碰到彩色方块后，按'+(G.touch?'道具图标':'<kbd>E</kbd>')+'使用。飞出跑道自动救援。'+(G.touch?'暂停菜单也可手动复位。':'按 <kbd>R</kbd> 复位，<kbd>Esc</kbd> 暂停。'));
 modal('help','驾驶指南','HOW TO PLAY','<div class="helpGrid">'+html+'</div><p class="paragraph">横屏视野更宽。每场三圈，穿过方格线完成比赛。</p>','mid')
}
function action(key,str,ic,hot=false){return `<button data-act="${key}" class="${hot?'hot':'minor'}">${icon(ic)}${str}</button>`}
function pauseSheet(){
 const r=G.race;
 modal('pause','比赛暂停','PAUSED',`<div class="pauseTitle" style="--shot:url('${photo('t'+opt.course)}')"><div><b>${courseTitle(opt.course)}</b><p>${modes[opt.mode].name} · 第 ${r.a.lap} 圈</p></div><strong>${clockSmall(r.clock)}</strong></div>
 <div class="actions">${action('resume','继续比赛','go',true)}${action('restart','重新开始','restart')}${action('restore','回到赛道','road')}${action('settings','设置','config')}${action('help','驾驶指南','help')}${action('home','返回车库','home')}</div>`, '',false)
}
function saveResults(r){
 const stat=r.result,key=courseKey(r.route.meta.id,r.route.reverse)+'-'+r.mode,old=records[key];
 stat.newBest=!(old?.time<=stat.time);
 records[key]={best:min(stat.best,old?.best||Infinity),time:min(stat.time,old?.time||Infinity)};
 local.set('results',records);if(r.bestGhost)local.set('g'+courseKey(r.route.meta.id,r.route.reverse),r.bestGhost);
}
function createHUD(r){
 const hud=el('hud');hud.hidden=false;hud.classList.toggle('touch',G.touch);r.touch=G.touch;wheelChanged();
 el('rank').hidden=r.mode===1;
 $('[data-hold=gas]').hidden=opt.auto;
 el('keys').innerHTML=[...(opt.auto?[]:[['W','加速']]),['A D','转向'],['空格','漂移'],['Shift','氮气'],...(r.mode===2?[['E','道具']]:[]),['Esc',r.online?'菜单':'暂停']].map(([key,title])=>'<span>'+key.split(' ').map(k=>'<kbd>'+k+'</kbd>').join('')+title+'</span>').join('');
 const radar=el('radar'),base=document.createElement('canvas');
 base.width=radar.width;base.height=radar.height;
 const c=base.getContext('2d');r.mapPt=traceMap(c,r.route,base.width,base.height,29);
 c.lineJoin='round';c.strokeStyle='#060d23b8';c.lineWidth=21;c.stroke();
 c.lineWidth=10;c.strokeStyle='#f8faffdf';c.stroke();drawBranches(c,r.route,r.mapPt,7);
 const [x,y]=r.mapPt(O);c.fillStyle='#111b2d';c.fillRect(x-15,y-7,30,14);c.fillStyle='white';c.fillRect(x-15,y-7,10,7);c.fillRect(x-5,y,10,7);c.fillRect(x+5,y-7,10,7);
 r.radar=base;r.radarCtx=radar.getContext('2d');r.nextMap=-1;
 r.narrowHud=innerWidth<420;r.hudLast={};refreshHUD(r)
}
// Avoid repeatedly mutating hidden attributes on the racing overlay.
function hideHudPart(node,hidden){
 if(node.hidden!==!!hidden)node.hidden=!!hidden
}
function refreshJet(a,cache,label){
 const q=a.spray,hot=inGold(a),line=el('jetNeedle'),zone=el('goldZone');
 const level=a.nitro*100+'%',state=a.perfect>0?'perfect':hot?'gold':q?'on':a.nitro>0?'ready':'dry';
 if(cache.jet!==state){
    cache.jet=state;el('hud').dataset.jet=state;
    const action=hot?'再点':q?'停喷':'氮气';
    label('boostAction',action);
    label('flickCue',hot?'↑ 完美':'↑ '+action);
    el('boostKey').classList.toggle('dry',state==='dry');
    el('boostKey').setAttribute('aria-label',hot?'再点触发完美氮气':q?'停止喷射':'氮气');
    line.hidden=!q
 }
 if(cache.level!==level||q&&line.style.left!==level){
    $('#fuel i').style.width=level;cache.level=level;
    if(q)line.style.left=level
 }
 const show=!!(q&&!q.used&&a.nitro>=q.lo-1e-8);
 if(zone.hidden===show)zone.hidden=!show;
 if(show&&cache.gold!==q.hi){
   zone.style.left=clamp(q.lo)*100+'%';
   zone.style.width=(clamp(q.hi)-clamp(q.lo))*100+'%';cache.gold=q.hi
 }
}
function refreshHUD(r){
 const a=r.a,cache=r.hudLast;
 const label=(id,str)=>{
   if(cache[id]===str)return;
   const node=el(id),text=node.firstChild;
   if(text?.nodeType===3&&text===node.lastChild)text.data=str;else node.textContent=str;
   cache[id]=str
 };
 label('timer',clockText(r.finish||r.clock));label('position',r.rank);label('lapN',a.lap);
 label('velocity',floor(a.v*3.6+1e-7));label('fuelN',(a.nitro?max(1,round(a.nitro*100)):0)+'%');
 const fastest=min(...r.laps,r.ghost?.best||Infinity);
 label('fastest',r.online&&opt.network&&r.networkText?r.networkText:G.showFps?pace.label:'最快圈　'+clockText(fastest));
 refreshJet(a,cache,label);
 const vista=skyView(r)>.154;
 if(cache.quiet!==opt.calm){el('hud').classList.toggle('quiet',opt.calm);cache.quiet=opt.calm}
 if(cache.vista!==vista){el('hud').classList.toggle('vista',vista);cache.vista=vista}
 if(cache.charge!==a.charge){$('#charge i').style.width=a.charge*100+'%';cache.charge=a.charge}
 $('#progress b').style.width=clamp(a.s/r.total)*100+'%';
 if(cache.item!==a.item){
   el('toolItem').classList.toggle('has',!!a.item);
   el('itemIcon').setAttribute('href','#i-'+(items[a.item]?.icon||'cube'));$('#toolItem span').textContent=(items[a.item]?.name||'道具')+(G.touch?'':' · E');
   cache.item=a.item
 }
 const big=el('call'),count=r.countdown>0&&r.tick<=3,heading=count?String(r.tick):r.callLeft>0?r.call?.msg:'';
 const sub=count?(r.countdown>1.86&&!opt.calm?courseTitle(r.route.meta.id):opt.auto?'自动加速':G.touch?'按住加速':'按住 W 或 ↑ 加速'):(r.call?.sub||'');
 if(cache.title!==heading||cache.sub!==sub){
   big.hidden=!heading;big.classList.toggle('count',count||heading==='GO!');
   $('#call b').textContent=heading;$('#call span').textContent=sub;
   cache.title=heading;cache.sub=sub
 }
 if(!big.hidden){
   const phase=count?1-(r.countdown%1):r.call.total-r.callLeft;
   big.style.transform='translate(-50%,-50%) scale('+(1+.22*exp(-phase*10))+')';
   big.style.opacity=count?1:clamp(r.callLeft*5.54)
 }
 const alert=r.incoming>0?'脉冲接近 · 开启护盾':a.overload>.41&&!a.out?'松开方向 · 远离护栏':'';
 hideHudPart(el('warning'),!alert||heading);if(alert)label('warning',alert);
 const covered=refreshSkill(r,heading,alert);
 refreshDrift(r,label,heading,alert,covered);
 if(r.clock>=r.nextMap){
   r.nextMap=r.clock+.059;
   const c=r.radarCtx;c.clearRect(0,0,480,320);c.drawImage(r.radar,0,0);
   for(let j=r.list.length-1;j>=0;j--){
     const q=r.list[j],[x,y]=r.mapPt((q.path||r.route).at(q.s).p);
     c.beginPath();c.arc(x,y,j===0?17:10,0,TAU);c.fillStyle=j?(q.tag?'#57edff':'#ff597d'):'#ffe12c';c.fill();c.strokeStyle=j?'#1c2540':'white';c.lineWidth=j?4:6;c.stroke()
   }
 }
}

// The banner owns the drift strip only during a successful launch.
// Its duration and the smaller countdown are measured by the physics clock.
function refreshSkill(r,heading,alert){
 const a=r.a,flare=r.flare,enabled=!heading&&!alert&&!r.finish&&!a.out;
 const meter=el('powerClock'),left=powerLeft(a),call=el('moveCall'),cache=r.hudLast;
 const arcSeries=a.car.family===2,bar=el('charge');
 bar.classList.toggle('wing',arcSeries);
 bar.classList.toggle('ready',arcSeries&&a.charge>=arcWing.charge&&!left);
 hideHudPart(meter,!left||!flare||!enabled);
 hideHudPart(call,meter.hidden||r.clock-flare.time>(arcSeries?.975:1.67));
 if(!meter.hidden){
   if(cache.flare!==flare){
     const p=flare.power;
     call.querySelector('b').textContent=flare.title;
     call.querySelector('span').textContent='极速 +'+p.gain+' km/h　持续 '+p.seconds+' 秒';
     call.classList.toggle('wing',arcSeries);
     cache.flare=flare
   }
   const num=(ceil(left*10-1e-6)/10).toFixed(1);
   if(cache.left!==num){
     meter.querySelector('b').textContent='极速 +'+flare.power.gain+'　'+num+' s';
     cache.left=num
   }
   meter.querySelector('i').style.transform='scaleX('+left/flare.power.seconds+')';
 }
 if(!call.hidden){
   const t=r.clock-flare.time;
   call.style.transform='translateX(-50%) scale('+(opt.calm?1:1+.139*exp(-t*10))+')';
   call.style.opacity=clamp(((arcSeries?.975:1.67)-t)*5)
 }
 return !call.hidden
}
// Keep the three choices in road order. Reverse starts swap their colours
// with the actual ribbons. Only update the active lane and remaining metres.
function forkChoices(hint,cache,g,side,distance){
 if(cache.junction!==g){
   const left=g.side<0?g:g.other,right=left===g?g.other:g;
   hint.innerHTML=`<span class="lanes"><span style="--tint:${paintHex(left.color)}">← 省${left.saved}m</span><span style="--tint:var(--gold)">充能</span><span style="--tint:${paintHex(right.color)}">省${right.saved}m →</span><b></b></span>`;
   cache.junction=g;cache.mini=null;cache.selectedLane=null;cache.metres=null
 }
 const lanes=hint.firstChild;
 if(cache.selectedLane!==side){
   for(let i=-1;i<=1;i++)lanes.children[i+1].classList.toggle('current',i===side);
   cache.selectedLane=side
 }
 if(cache.metres!==distance){lanes.lastChild.textContent=distance+' m';cache.metres=distance}
}
// One cue follows the same sector map as the painted racing line, AI and
// grip model. Leaving a turn suspends the clock while the link bar drains.
function refreshDrift(r,label,heading,alert,covered){
 const a=r.a,road=a.path||r.route,n=road.length,s=mod(a.s,n),frame=road.frames[floor(s)];
 const active=frame.sector,next=frame.upcoming,dist=active?0:mod(next.start-s,n);
 const tt=r.mode===1,leader=r.leader,lane=el('roadPlace'),rival=el('rivalMark'),cache=r.hudLast;
 hideHudPart(lane,tt);
 if(!tt)label('roadPlace','综合 · 赛道第 '+r.roadRank+' 名');
 hideHudPart(rival,!leader||tt||r.finish);
 if(!rival.hidden){
    rival.classList.toggle('mine',leader===a);
    label('bestHolder',leader===a?'你 · 最长连漂':(leader.tag?.textContent||leader.car.cn)+' · 最长');
    label('bestChain',leader.record.toFixed(2)+' s'+(leader===a?'  −5 s':''))
 }
 const upcoming=dist<clamp(a.v*1.66,53,92)&&!a.airtime&&a.v>=12;
 const focus=el('flowHud'),hint=el('mini'),driftKey=$('[data-hold=drift]');
 const chain=a.flow>.001,valid=a.valid,lost=a.slip>0;
 const guide=active||upcoming,show=!!(guide||chain||lost)&&!heading&&!r.finish&&!a.out;
 const recover=!turnoutAssist(road,s)&&abs(a.x)>3.97&&a.vx*a.x>0&&a.drift>.34&&!a.airtime&&!a.slip;
 const left=recover&&a.x>0,guideSide=!recover?'':left?'left':'right';
 if(cache.guideSide!==guideSide){el('stick').dataset.guide=guideSide;cache.guideSide=guideSide}
 hideHudPart(focus,covered||!show);
 const state=lost?'hit':chain?(!valid?'link':a.flow>=6?'gold':a.flow>=2?'violet':'blue'):'turn';
 if(state!==cache.tier){
   el('hud').dataset.tier=state;cache.tier=state
 }
 driftKey.classList.toggle('guide',!!(show&&guide&&!a.heldDrift&&!lost));
 if(show){
    const dir=next.dir,sign=el('turnSign');
    hideHudPart(sign,!guide||lost);
    if(!sign.hidden){
       const after=road.drifts[(next.id+1)%road.drifts.length];
       // A quick direction change is easier to read before reaching the apex exit.
       const switchSoon=chain&&active&&after.dir!==dir&&after.start>=s&&after.start-s<a.v*.56;
       const arrow=switchSoon?after:next;
       if(cache.arrow!==arrow){
          sign.classList.toggle('left',arrow.dir<0);
          el('turnIcon').setAttribute('href',arrow.kind==='发卡弯'?'#i-hairpin':'#i-corner');
          label('turnAngle',arrow.degrees+'°');cache.arrow=arrow
       }
    }
    const key=G.touch?'漂移':'空格',drop=round((a.turnEntry-a.v)*3.6);
    let desc,value,tier,progress;
    if(lost){
      desc='擦墙';value='连漂中断';tier='';progress=clamp(a.slip/.754)
    }else if(chain){
      desc=valid?'连漂':a.airtime?'飞跃':'接漂';
      value=a.flow.toFixed(1)+'s';
      tier=valid?'×'+flowRate(a.flow).toFixed(1):(a.airtime?'保留':a.grace.toFixed(1)+'s');
      progress=valid?(a.flow<2?a.flow/2:a.flow<6?(a.flow-2)/4:1):a.grace/LINK_TIME
    }else{
      desc=next.kind==='弯'?(dir>0?'右弯':'左弯'):next.kind;
      value=a.heldDrift?(active?'起漂':'准备入弯'):'按住'+key;
      tier=active?(drop>5?'−'+drop+' km/h':''):ceil(dist/5)*5+' m';
      progress=active?1-clamp((s-next.start)/next.size):1-clamp(dist/92)
    }
    label('slideLabel',desc);label('slideTime',value);label('slideTier',tier);
    $('#flowMeter em').style.transform='scaleX('+progress+')'
 }
 const benefit=tt?'最佳连漂  '+a.record.toFixed(1)+' s':'已抵  '+allowance(a,r.leader).toFixed(2)+' s';
 let info='',choice=false;
 const ahead=!a.fork&&r.route.forks.find(g=>s<g.start&&s>=g.start-(g.triple?clamp(a.v*3.32,156,225):clamp(a.v*2.95,119,183)));
 const g=a.fork,gate=g&&(a.path?g.altGate:g.mainGate),ready=ahead&&!!branchAt(ahead,a.x);
 const metres=a.path?forkDistance(g,s):0;
 const gateAhead=g&&(a.path?forkDistance(g,gate)-metres:gate-s);
 const tight=r.narrowHud;
 const relay=!a.fork&&r.route.relays.length&&upcomingRelay(r.route,a,s,clamp(a.v*2.8,95,141));
 const ramp=a.car.family===1&&!a.airtime&&road.flights.find(j=>s<j.s&&j.s-s<max(63,2.14*a.v));
 const prime=ramp&&(a.path?forkDistance(g,ramp.s)-metres:ramp.s-s);
 const charged=a.nitroFire>0&&a.v*3.6>=tornado.speed;
 const threeWay=ahead?.other&&!lost&&!recover;
 if(threeWay){
   choice=true
 }else if(a.perfect>0&&!lost&&!recover){
   info='完美氮气　极速 +'+perfectJet.gain+' km/h';choice=true
 }else if(inGold(a)&&!recover&&!lost&&!ahead&&!ramp){
   info=G.touch?(wheel.mode==='stick'?'再点或上滑 · 完美氮气':'再点 · 完美氮气'):'再按 Shift · 完美氮气';choice=true
 }else if(ramp&&!lost&&!recover){
   const distance=ceil(prime/5)*5+' m';
   info=(charged?'三旋就绪':a.nitroFire?'加速至 '+tornado.speed+' km/h':a.nitro<=0?'漂移补充氮气':prime>max(40,a.v*1.47)?'跳台 · 准备氮气':'喷氮气 ≥ '+tornado.speed+' km/h')+'　'+distance;
   choice=true
 }else if(ahead&&!lost&&!(abs(a.x)>4.78&&recover)){
   const arrow=ahead.side>0?'右':'左';
   info=(ready?'✓ ':arrow+'道 · ')+ahead.name+'　'+ceil((ahead.start-s)/5)*5+' m'+(tight?'':'　省 '+ahead.saved+' m');
   choice=true
 }else if(a.path&&r.reveal?.g===g&&r.reveal.lap===a.lap&&r.clock-r.reveal.at<1.24&&!recover){
   info='✦　'+g.title+'　✦';choice=true
 }else if(r.routeCue?.g===g&&a.path&&r.clock-r.routeCue.time<1.49&&!recover){
   info=g.name+'　'+(g.length/1000).toFixed(2)+' km';choice=true
 }else if(g&&!lost&&!recover&&gateAhead<=75&&gateAhead>0&&(r.smallLeft<.66||gateAhead<45)){
   info=a.valid?'漂移过门 · '+(a.path?'弹射':'充能'):'按住漂移穿门'
 }else if(a.path&&g.length-metres<61&&!recover&&r.smallLeft<.55){
   info='前方汇流 · '+ceil((g.length-metres)/5)*5+' m'
 }else if(relay&&!lost&&!recover){
   const dist=ceil((relay.s-s)/5)*5,side=relay.side>0?'右':'左';
   const power=r.relayFlash&&r.clock-r.relayFlash.at<.44;
   info=(power?'氮气 +6%':a.x*relay.side>=relayEdge?'✓ 已对准':side+'道充能')+' · '+dist+' m'+(tight?'':'　'+(relay.index+1)+'/3');
   choice=true
 }else if(recover)info='向'+(left?'左':'右')+(!G.touch?'轻点':wheel.mode==='tilt'?'轻倾':wheel.mode==='dual'?'滑动':'轻推')+' · 远离护栏';
 else if(!lost&&a.car.family===2&&!a.wingTime&&a.drift>.35&&a.charge>=arcWing.charge&&a.charge<.725)info='松漂展翼 · 极速 +'+arcWing.gain;
 else if(!lost&&r.msgLife>0&&(!chain||!r.driftMsg.startsWith('上段')))info=r.driftMsg;
 else if(r.smallLeft>0)info=r.small;
 else if(a.shield>0)info='护盾 '+ceil(a.shield)+'s';
 else if(chain&&!lost)info=benefit;
 else if(guide&&!lost&&active&&!a.heldDrift&&frame.pressure>.18)info='漂移可保速';
 else if(!lost&&!guide&&a.record>0)info=benefit;
 const visible=!heading&&!alert&&(info||threeWay)&&!r.finish&&!a.out;
 hideHudPart(hint,covered||!visible);
 if(visible){
   hint.classList.toggle('choices',!!threeWay);
   if(threeWay)forkChoices(hint,cache,ahead,branchAt(ahead,a.x)?.side||0,ceil((ahead.start-s)/5)*5);
   else{cache.junction=null;label('mini',info)}
   hint.classList.toggle('under',show);hint.classList.toggle('urgent',!!recover&&!choice);
   hint.classList.toggle('fork',choice);hint.classList.toggle('aligned',!!(choice&&(ramp?charged:ready||relay&&a.x*relay.side>=relayEdge)))
 }
}

const steerHelp={
 stick:'左手摇杆转向，右手按住漂移。点蓝键或上滑开喷，金色亮段内再操作一次触发完美氮气。',
 dual:'左手点氮气，右手按住漂移。拇指在漂移键上横滑可修方向。',
 tilt:'左右倾斜手机转向，左手点氮气，右手按住漂移。'
};
function steeringSettings(){
 const buttons=[['stick','摇杆'],['dual','双键'],['tilt','体感']].map(([key,name])=>
   `<button data-act="controller" data-control="${key}">${name}</button>`).join('');
 return `<section id="steeringSettings"><div class="setting"><strong>转向</strong><div class="choiceSet">${buttons}</div></div>
 <p id="wheelHint" role="status"></p><div id="calibration" hidden><div id="previewWheel" class="wheelBar"><i></i></div><button data-act="center">重新校准</button></div></section>`
}
function wheelBar(bar,value){
 if(!bar)return;
 const pos=round(value*44);
 if(bar.lastPos!==pos){bar.style.setProperty('--axis',pos+'%');bar.lastPos=pos}
}
function wheelChanged(){
 const hud=el('hud');
 hud.dataset.wheel=wheel.mode;
 el('stick').hidden=wheel.mode!=='stick';
 el('tiltHUD').hidden=!G.touch||wheel.mode==='stick';
 if(wheel.state==='manual'&&G.screen==='race'&&G.race)notice(G.race,'已切双键 · 横滑漂移键转向',2.8);
 if(G.sheet!=='settings'||!el('steeringSettings'))return;
 for(const b of $$('[data-control]')){
   const on=b.dataset.control===wheel.choice;
   b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))
 }
 el('wheelHint').textContent=wheel.message||steerHelp[wheel.mode];
 el('calibration').hidden=wheel.choice!=='tilt'||!wheel.listening;
 wheelBar(el('previewWheel'),wheel.value)
}
function trackMotion(){
 if((G.screen==='race'||G.sheet==='settings')&&!document.hidden)wheel.listen();
 else wheel.stop()
}
