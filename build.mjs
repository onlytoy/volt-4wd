// The assembled game is a local, standalone document. No bundler or network needed.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {dirname,resolve} from 'node:path';
import {official,synth,musicFiles,musicNotice} from './tools/soundtrack.mjs';
const args=process.argv.slice(2),lan=args[0]==='--lan',mit=lan||args[0]==='--mit',studio=args[0]==='--studio';
const ost=args[0]==='--ost-dir';
if(args.length&&!(args.length===1&&(mit||studio))&&!(ost&&args.length===2&&args[1]&&!args[1].startsWith('-')))
 throw Error('Usage: node build.mjs [--lan | --mit | --studio | --ost-dir <directory>]');
const dir=ost?resolve(args[1]):null;
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const sources=['math','geometry','gl','decor','paint','coachwork','cars','routes','scenery','islands','byways','shows','world','race','audio','scene','replay','controls','stats','ui','finish','main'];
if(lan)sources.splice(-1,0,'net-state','net-play','lan');
const read=p=>readFileSync(p,'utf8');
let js=sources.map(p=>read('src/'+p+'.js')).join('\n\n');
// Trace the same physical curves as the race HUD. Keep only image-space
// coordinates here so opening the picker on a phone creates no road meshes.
function makePlans(){
 return tracks.map(c=>{
   const r=getRoute(c.id);
   let outline='';
   const pen=(x,y)=>{
     const pt=round(x*2)/2+' '+round(y*2)/2;
     if(!outline.endsWith('L'+pt))outline+=(outline?'L':'M')+pt
   };
   const project=traceMap({beginPath(){},lineTo:pen,closePath(){}},r,220,140,11);
   const plan=outline+'Z';
   const branches=r.branches.map(g=>{
     outline='';
     for(let s=g.start;s<g.end;s+=10)pen(...project(g.path.frames[s].p));
     pen(...project(g.path.at(g.end).p));
     const {name,title,color,scene,side,id,start,end,saved}=g;
     return {name,title,color,scene,side,id,start,end,saved,path:outline,length:round(g.length)}
   });
   // Extreme points on a sky bridge count towards the advertised drop.
   let low=r.low,high=r.high;
   for(const g of r.branches)for(let s=g.start;s<g.end;s++){
     const y=g.path.frames[s].p[1];
     low=min(low,y);high=max(high,y)
   }
   return {plan,elevation:round(high-low),flights:r.flights.length,forks:r.forks.length,branches}
 })
}
const images=studio?{}:JSON.parse(read('src/previews.json'));
const routes=['math','routes'].map(name=>read('src/'+name+'.js')).join('\n');
images.plans=new Script(routes+'\n('+makePlans.toString()+')()').runInNewContext();
const previews=JSON.stringify(images);
if(studio){
 const jobs=JSON.parse(read('tools/shots.json'));
 js=js.replace('requestAnimationFrame(init);',()=>'const shotList='+JSON.stringify(jobs)+';\n'+read('tools/studio.js'));
}else{
 const fleet=new Script(read('src/math.js')+'\n'+read('src/paint.js')+'\ncars.length').runInNewContext();
 const count=fleet+images.plans.reduce((n,p)=>n+1+p.branches.length,0);
 const urls=Object.entries(images).filter(([k])=>k!=='plans').map(([,v])=>v);
 if(urls.length!==count||new Set(urls).size!==count||urls.some(u=>!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(u)))throw Error('Incomplete preview set');
}
const out=studio?'studio.html':lan?'dist/lan.html':mit?'dist/volt-4wd.html':'docs/play/index.html';
const sheet=mit||studio?synth:official;
if(sheet===official&&!dir&&!existsSync(out))
 throw Error('Missing official game page. Restore docs/play/index.html, supply --ost-dir or use --mit.');
const soundtrack=studio?[]:musicFiles({mit,dir,html:mit||dir?null:read(out)});
const notice=mit||studio?'':musicNotice+'\n\n';
js="(()=>{'use strict';\nconst previews="+previews+";\nconst soundtrack="+JSON.stringify(soundtrack)+";\nconst scoreSheet="+JSON.stringify(sheet)+";\n"+js+'\n})();';
new Script(js,{filename:'volt.js'});
let layout=read('src/layout.html');
if(lan){
 // A saved shortcut must launch this host, never the upstream demo.
 layout=layout.replace(/<title>.*?<\/title>/,`<title>电光四驱</title>
<meta name="application-name" content="电光四驱">
<meta name="apple-mobile-web-app-title" content="电光四驱">
<meta name="mobile-web-app-capable" content="yes">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="icon" sizes="192x192" type="image/png" href="/icon-192.png">`)
   .replace(/^<link rel="canonical".*$/m,'<link rel="canonical" href="/">')
   .replace(/^<meta property="og:(?:url|image)".*$/gm,'');
}
const html=layout
 .replace('<!doctype html>',()=>"<!doctype html>\n<!--\n"+notice+read('LICENSE').trim()+"\n-->")
 .replace('/*STYLE*/',()=>read('src/ui.css')+(lan?read('src/lan.css'):'')).replace('/*GAME*/',()=>js);
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out,html);
console.log(out+'  '+(Buffer.byteLength(html)/1024).toFixed(1)+' KiB');
