// Local-only repeatable link emulator. Preserve TCP ordering, holding later
// bytes behind a simulated retransmission instead of corrupting WebSocket frames.
import net from 'node:net';
import {once} from 'node:events';
import {makeServer} from '../server/index.mjs';
export async function weakLink(port,dest,seed=4321){
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const stats={chunks:0,retries:0};
 const server=net.createServer(front=>{
   const back=net.connect(dest,'127.0.0.1');
   let upgrade=false;
   for(const [from,to] of [[front,back],[back,front]]){
     from.setNoDelay(true);
     let deadline=0;
     from.on('data',chunk=>{
       if(!upgrade)upgrade=chunk.subarray(0,8).toString().startsWith('GET /ws');
       if(!upgrade){to.write(chunk);return}
       const delay=40+(random()-.5)*30;
       const lost=random()<.01;
       stats.chunks++;
       if(lost)stats.retries++;
       // 40 ms per direction, +/-15 ms each. 1% get an extra RTT.
       const now=performance.now();
       deadline=Math.max(deadline,now+delay+(lost?80:0));
       setTimeout(()=>{if(!to.destroyed)to.write(chunk)},Math.ceil(deadline-now))
     });
     from.on('error',()=>from.destroy());from.on('close',()=>setTimeout(()=>to.destroy(),Math.max(0,deadline-performance.now())+5))
   }
 });
 server.listen(port,'127.0.0.1');await once(server,'listening');
 return {server,stats}
}
if(import.meta.main){
 const server=makeServer().listen(18441,'127.0.0.1');await once(server,'listening');
 const {stats}=await weakLink(18442,18441);
 console.log('localhost direct 18441 / weak 18442',process.pid);
 process.on('SIGTERM',()=>{console.log(stats);process.exit()})
}
