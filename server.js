'use strict';
const http=require('http'),crypto=require('crypto');
const PORT=process.env.PORT||3000,TICK=30,WW=1600,WH=1000;
const CH=[{hp:100,sp:125},{hp:85,sp:140},{hp:130,sp:108},{hp:100,sp:130}];
const WP=[{dmg:20,pel:1,rate:.33,mag:12,rel:1,spr:.03,rng:650,res:999},{dmg:13,pel:7,rate:.85,mag:6,rel:1.7,spr:.26,rng:300,res:36},{dmg:19,pel:1,rate:.11,mag:30,rel:1.9,spr:.06,rng:720,res:150},{dmg:10,pel:1,rate:.065,mag:40,rel:1.5,spr:.11,rng:480,res:160},{dmg:95,pel:1,rate:1.15,mag:5,rel:2.3,spr:.004,rng:1300,res:25}];
const ZT=[{hp:40,sp:52,dm:10,r:13,pt:10,cd:.9},{hp:24,sp:118,dm:8,r:11,pt:15,cd:.6},{hp:240,sp:38,dm:22,r:20,pt:40,cd:1.2},{hp:30,sp:78,dm:0,r:13,pt:25,cd:1},{hp:1600,sp:58,dm:38,r:34,pt:300,cd:1.1}];
const MAPS=[
{start:[800,500],walls:[[200,150,260,200,'b'],[700,100,300,160,'b'],[1150,200,280,220,'b'],[250,650,300,220,'b'],[800,620,200,150,'b'],[1200,720,300,200,'b'],[620,420,70,34,'c'],[950,440,34,70,'c'],[500,540,70,34,'c'],[1100,560,70,34,'c'],[1050,880,70,34,'c']]},
{start:[800,500],walls:[[150,150,300,120,'b'],[150,380,300,120,'b'],[1050,120,400,150,'b'],[700,300,60,60,'t'],[1300,600,60,60,'t'],[600,150,50,50,'x'],[560,600,50,50,'x'],[620,640,50,50,'x'],[900,200,110,50,'c'],[1000,720,110,50,'c'],[300,780,200,100,'b'],[1250,850,50,50,'x']]},
{start:[600,480],walls:[[400,0,30,350,'w'],[400,500,30,500,'w'],[800,0,30,200,'w'],[800,350,30,650,'w'],[1200,0,30,450,'w'],[1200,600,30,400,'w'],[430,330,200,30,'w'],[830,640,300,30,'w'],[150,150,80,40,'m'],[150,400,80,40,'m'],[600,100,80,40,'m'],[1000,800,80,40,'m'],[1350,200,80,40,'m'],[1350,750,80,40,'m']]}];
const rooms=new Map();
// ---------- minimal RFC6455 WebSocket ----------
function wsSend(c,str){const s=c.s;if(!s||s.destroyed)return;const p=Buffer.from(str);let h;if(p.length<126)h=Buffer.from([0x81,p.length]);else if(p.length<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(p.length,2)}else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2)}s.write(Buffer.concat([h,p]))}
function frame(c){const b=c.buf;if(b.length<2)return null;const op=b[0]&15,m=b[1]&128;let len=b[1]&127,o=2;if(len===126){if(b.length<4)return null;len=b.readUInt16BE(2);o=4}else if(len===127){if(b.length<10)return null;len=Number(b.readBigUInt64BE(2));o=10}
const e=o+(m?4:0)+len;if(len>65536){c.s.destroy();return null}if(b.length<e)return null;const p=Buffer.from(b.subarray(o+(m?4:0),e));if(m)for(let i=0;i<len;i++)p[i]^=b[o+(i&3)];c.buf=b.subarray(e);return{op,p}}
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/plain','Access-Control-Allow-Origin':'*'});r.end('DEAD ZONE server OK. rooms='+rooms.size)});
srv.on('upgrade',(req,s)=>{const k=req.headers['sec-websocket-key'];if(!k)return s.destroy();s.setNoDelay(true);
s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(k+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
const c={s,buf:Buffer.alloc(0),p:null,room:null,n:0,t0:Date.now()};
s.on('data',d=>{c.buf=Buffer.concat([c.buf,d]);let f;while((f=frame(c))){if(f.op===8){s.end();return}if(f.op===9){s.write(Buffer.from([0x8a,0]));continue}if(f.op===1){let m;try{m=JSON.parse(f.p.toString())}catch(e){continue}try{onMsg(c,m)}catch(e){console.error(e)}}}});
s.on('close',()=>drop(c));s.on('error',()=>{})});
const send=(c,o)=>wsSend(c,JSON.stringify(o));
// ---------- rooms ----------
function code(){const A='ABCDEFGHJKLMNPQRSTUVWXYZ';let s;do{s='';for(let i=0;i<4;i++)s+=A[Math.random()*A.length|0]}while(rooms.has(s));return s}
function mkRoom(pub){const R={code:code(),pub,host:null,players:new Map(),state:'lobby',map:0,zs:[],drops:[],gr:[],ev:[],wave:1,ph:'prep',pt:8,sq:0,sp:0,zid:1,did:1,tm:0,tk:0,iv:null};rooms.set(R.code,R);return R}
const san=s=>String(s||'Survivor').replace(/[^\w \-]/g,'').slice(0,12)||'Survivor';
function addP(R,c,name,ch){if(R.players.size>=4)return send(c,{t:'err',m:'Room is full'});if(R.state!=='lobby')return send(c,{t:'err',m:'Match already started'});
const used=new Set([...R.players.values()].map(p=>p.id));let id=1;while(used.has(id))id++;
const tok=crypto.randomBytes(8).toString('hex'),p={tok,id,name:san(name),ch:(ch|0)&3,c,ready:false,dis:0,in:{}};
const names=[...R.players.values()].map(q=>q.name);if(names.includes(p.name))p.name=p.name.slice(0,9)+'-'+id;
R.players.set(tok,p);c.p=p;c.room=R;if(!R.host)R.host=tok;send(c,{t:'hello',tok,room:R.code,you:id});bcRoom(R)}
function bcRoom(R){const m=JSON.stringify({t:'room',code:R.code,state:R.state,players:[...R.players.values()].map(p=>({id:p.id,name:p.name,ch:p.ch,ready:p.ready,host:p.tok===R.host,on:!p.dis}))});R.players.forEach(p=>{if(!p.dis)wsSend(p.c,m)})}
function rmPlayer(R,p){R.players.delete(p.tok);if(R.host===p.tok){const n=[...R.players.values()].find(q=>!q.dis)||[...R.players.values()][0];R.host=n?n.tok:null}
if(!R.players.size||![...R.players.values()].some(q=>!q.dis)){if(R.iv)clearInterval(R.iv);rooms.delete(R.code)}else bcRoom(R)}
function drop(c){const p=c.p;if(!p||p.c!==c)return;p.dis=Date.now();p.in={};if(c.room.state==='lobby'){rmPlayer(c.room,p)}else bcRoom(c.room)}
setInterval(()=>{const now=Date.now();rooms.forEach(R=>{R.players.forEach(p=>{if(p.dis&&now-p.dis>30000){if(R.state==='play')p.st=2;rmPlayer(R,p)}});if(R.state==='play'&&!aliveAny(R))finish(R,false)})},3000);
function onMsg(c,m){const R=c.room,p=c.p;
if(m.t==='create'){if(R)return;addP(mkRoom(false),c,m.name,m.ch)}
else if(m.t==='quick'){if(R)return;let r=[...rooms.values()].find(x=>x.pub&&x.state==='lobby'&&x.players.size<4)||mkRoom(true);addP(r,c,m.name,m.ch)}
else if(m.t==='join'){if(R)return;const r=rooms.get(String(m.code||'').toUpperCase().trim());if(!r)return send(c,{t:'err',m:'Invalid room code'});addP(r,c,m.name,m.ch)}
else if(m.t==='rejoin'){const r=rooms.get(m.room),q=r&&r.players.get(m.tok);if(!q)return send(c,{t:'err',m:'Session expired',fatal:1});if(q.c&&q.c!==c&&q.c.s)q.c.p=null;q.c=c;q.dis=0;c.p=q;c.room=r;send(c,{t:'hello',tok:q.tok,room:r.code,you:q.id});bcRoom(r);if(r.state==='play')wsSend(c,startMsg(r))}
else if(!R||!p)return;
else if(m.t==='ch'&&R.state==='lobby'){p.ch=(m.ch|0)&3;bcRoom(R)}
else if(m.t==='ready'&&R.state==='lobby'){p.ready=!!m.r;bcRoom(R)}
else if(m.t==='map'&&R.state==='lobby'&&p.tok===R.host){R.map=(m.map|0)%3;bcRoom(R)}
else if(m.t==='start'&&R.state==='lobby'&&p.tok===R.host){if([...R.players.values()].some(q=>q.tok!==R.host&&!q.ready))return send(c,{t:'err',m:'Not everyone is ready'});begin(R)}
else if(m.t==='leave'){c.room=null;c.p=null;p.c=null;if(R.state==='play'){p.st=2;p.dis=1;p.in={};R.players.get(p.tok)&&R.players.get(p.tok).dis&&0}rmPlayer(R,p)}
else if(m.t==='in'&&R.state==='play'){const i=p.in;i.dx=+m.dx||0;i.dy=+m.dy||0;i.a=+m.a||0;i.f=m.f?1:0;i.u=m.u?1:0;if(m.r)i.r=1;if(m.s)i.s=1;if(m.g)i.g=1}
else if(m.t==='back'&&R.state==='over'){}}
// ---------- match ----------
const startMsg=R=>JSON.stringify({t:'start',map:R.map,walls:MAPS[R.map].walls,W:WW,H:WH});
function begin(R){R.state='play';R.zs=[];R.drops=[];R.gr=[];R.wave=1;R.ph='prep';R.pt=6;R.tm=0;let i=0;const M=MAPS[R.map];
R.players.forEach(p=>{p.x=M.start[0]+(i%2)*40-20;p.y=M.start[1]+(i>>1)*40-20;i++;p.a=0;p.mhp=CH[p.ch].hp;p.hp=p.mhp;p.st=0;p.dt=0;p.rv=0;p.w=0;p.wp=[1,0,0,0,0];p.mag=WP.map(w=>w.mag);p.res=WP.map(w=>w.res);p.res=p.res.map((r,k)=>k?(k===1?0:0):999);p.gren=3;p.cd=0;p.rl=0;p.gcd=0;p.sc=0;p.coins=0;p.kills=0;p.in={};p.ready=false;p.dis=0});
const m=startMsg(R);R.players.forEach(p=>wsSend(p.c,m));bcRoom(R);R.iv=setInterval(()=>{try{tick(R)}catch(e){console.error(e)}},1000/TICK)}
const aliveAny=R=>[...R.players.values()].some(p=>p.st===0);
function finish(R,win){if(R.state!=='play')return;R.state='over';clearInterval(R.iv);R.iv=null;const st=[...R.players.values()].map(p=>({id:p.id,name:p.name,sc:p.sc|0,kills:p.kills,coins:p.coins|0}));const m=JSON.stringify({t:'over',win,wave:R.wave,stats:st});R.players.forEach(p=>{if(!p.dis)wsSend(p.c,m)});setTimeout(()=>{if(rooms.has(R.code)){R.state='lobby';R.players.forEach(p=>p.ready=false);bcRoom(R)}},4000)}
function col(e,r,W){for(const w of W){const cx=Math.max(w[0],Math.min(e.x,w[0]+w[2])),cy=Math.max(w[1],Math.min(e.y,w[1]+w[3])),dx=e.x-cx,dy=e.y-cy,d2=dx*dx+dy*dy;if(d2<r*r){if(d2<1e-6){e.y=w[1]-r;continue}const d=Math.sqrt(d2),k=(r-d)/d;e.x+=dx*k;e.y+=dy*k}}e.x=Math.max(r,Math.min(WW-r,e.x));e.y=Math.max(r,Math.min(WH-r,e.y))}
function rayRect(x,y,dx,dy,w){let t0=0,t1=1e9;for(const[o,d,a,b]of[[x,dx,w[0],w[0]+w[2]],[y,dy,w[1],w[1]+w[3]]]){if(Math.abs(d)<1e-9){if(o<a||o>b)return 1e9}else{let u=(a-o)/d,v=(b-o)/d;if(u>v){const t=u;u=v;v=t}t0=Math.max(t0,u);t1=Math.min(t1,v);if(t0>t1)return 1e9}}return t0}
function rayCirc(x,y,dx,dy,cx,cy,r){const fx=cx-x,fy=cy-y,t=fx*dx+fy*dy;if(t<0)return 1e9;const d2=fx*fx+fy*fy-t*t;if(d2>r*r)return 1e9;return t-Math.sqrt(r*r-d2)}
function hurt(R,p,d){if(p.st)return;p.hp-=d;R.ev.push(['p',p.id,p.x|0,p.y|0]);if(p.hp<=0){p.hp=0;p.st=1;p.dt=20;p.rv=0;if(!aliveAny(R))finish(R,false)}}
function dmgZ(R,z,d,p){if(z.dead)return;z.hp-=d;R.ev.push(['h',z.x|0,z.y|0,d|0]);if(z.hp<=0){z.dead=1;const T=ZT[z.k];if(p){p.kills++;p.sc+=T.pt;p.coins+=T.pt/5}R.ev.push(['d',z.x|0,z.y|0,z.k]);if(z.k===3)explode(R,z.x,z.y,85,50,true);if(Math.random()<(z.k>=2?.5:.13)){const r=Math.random(),k=r<.4?'a':r<.7?'m':'w';R.drops.push({id:R.did++,k,x:z.x,y:z.y,life:30,wp:1+(Math.random()*4|0)})}}}
function explode(R,x,y,r,d,hitP){R.ev.push(['x',x|0,y|0,r]);for(const z of R.zs){const q=Math.hypot(z.x-x,z.y-y);if(q<r+ZT[z.k].r&&!(hitP&&z.k===3&&q<1))dmgZ(R,z,d*2.2*(1-q/(r+30)),hitP?null:R.gp)}
if(hitP)R.players.forEach(p=>{const q=Math.hypot(p.x-x,p.y-y);if(q<r)hurt(R,p,d*(1-q/(r+20)))})}
function spawnZ(R){let k=0;const w=R.wave,r=Math.random();if(R.boss){k=4;R.boss=0}else if(w>=4&&r<.12)k=3;else if(w>=3&&r<.25)k=2;else if(w>=2&&r<.45)k=1;
let x,y,W=MAPS[R.map].walls;for(let i=0;i<12;i++){const s=Math.random()*4|0;x=s<2?Math.random()*WW:s===2?20:WW-20;y=s<2?(s?WH-20:20):Math.random()*WH;if(!W.some(q=>x>q[0]-30&&x<q[0]+q[2]+30&&y>q[1]-30&&y<q[1]+q[3]+30))break}
const T=ZT[k],h=T.hp*(1+w*.12);R.zs.push({id:R.zid++,k,x,y,a:0,hp:h,mhp:h,cd:1,sf:.9+Math.random()*.2})}
function startWave(R){R.ph='wave';R.sq=4+R.wave*3+(R.wave%5===0?0:0);R.boss=R.wave%5===0;if(R.boss)R.sq++;R.sp=0;R.ev.push(['w',R.wave])}
function tick(R){const dt=1/TICK,ps=[...R.players.values()],W=MAPS[R.map].walls;R.ev=[];R.tk++;
if(R.ph==='prep'){R.pt-=dt;if(R.pt<=0)startWave(R)}
else{if(R.sq>0){R.sp-=dt;if(R.sp<=0&&R.zs.length<45){spawnZ(R);R.sq--;R.sp=Math.max(.25,.7-R.wave*.04)}}
else if(!R.zs.length){const a=ps.filter(p=>p.st===0);a.forEach(p=>{p.sc+=R.wave*50;p.coins+=R.wave*10;p.hp=Math.min(p.mhp,p.hp+25)});if(R.wave>=10){return finish(R,true)}R.wave++;R.ph='prep';R.pt=9}}
for(const p of ps){const i=p.in;p.cd-=dt;p.gcd-=dt;
if(p.st===1){p.dt-=dt;if(p.dt<=0){p.st=2;if(!aliveAny(R))return finish(R,false)}i.r=i.s=i.g=0;continue}if(p.st===2||p.dis&&p.dis>1&&0)continue;
let dx=i.dx||0,dy=i.dy||0;const m=Math.hypot(dx,dy);if(m>1){dx/=m;dy/=m}const sp=CH[p.ch].sp*(p.rl>0?.85:1);p.x+=dx*sp*dt;p.y+=dy*sp*dt;col(p,12,W);if(i.a!==undefined)p.a=i.a;
const w=WP[p.w];
if(i.s){i.s=0;let n=p.w;for(let k=1;k<=5;k++){const q=(p.w+k)%5;if(p.wp[q]){n=q;break}}if(n!==p.w){p.w=n;p.rl=0;p.cd=.25}}
if(p.rl>0){p.rl-=dt;if(p.rl<=0){const need=w.mag-p.mag[p.w],take=p.w===0?need:Math.min(need,p.res[p.w]);p.mag[p.w]+=take;if(p.w)p.res[p.w]-=take}}
if(i.r){i.r=0;if(p.rl<=0&&p.mag[p.w]<w.mag&&(p.w===0||p.res[p.w]>0)){p.rl=w.rel;R.ev.push(['r',p.id,p.w])}}
if(i.f&&p.cd<=0&&p.rl<=0){if(p.mag[p.w]>0){p.mag[p.w]--;p.cd=w.rate;fire(R,p,w,W);if(!p.mag[p.w]&&(p.w===0||p.res[p.w]>0)){p.rl=w.rel;R.ev.push(['r',p.id,p.w])}}else if(p.w===0||p.res[p.w]>0){p.rl=w.rel;R.ev.push(['r',p.id,p.w])}}
if(i.g){i.g=0;if(p.gren>0&&p.gcd<=0){p.gren--;p.gcd=.8;const d=Math.min(260,200+60),tx=p.x+Math.cos(p.a)*d,ty=p.y+Math.sin(p.a)*d;R.gr.push({x:tx,y:ty,t:1.1,p:p.id});R.ev.push(['g',p.x|0,p.y|0,tx|0,ty|0])}}
if(i.u){let t=null,bd=2500;for(const q of ps)if(q.st===1&&q!==p){const d=(q.x-p.x)**2+(q.y-p.y)**2;if(d<bd){bd=d;t=q}}if(t){t.rv+=dt;p.revving=1;if(t.rv>=2){t.st=0;t.hp=Math.ceil(t.mhp*.4);t.rv=0;p.sc+=100;R.ev.push(['v',t.id])}}}
for(let k=R.drops.length-1;k>=0;k--){const d=R.drops[k];if((d.x-p.x)**2+(d.y-p.y)**2<676){let ok=true;if(d.k==='m'){if(p.hp>=p.mhp)ok=false;else p.hp=Math.min(p.mhp,p.hp+40)}else if(d.k==='a'){for(let q=1;q<5;q++)p.res[q]=Math.min(WP[q].res*2,p.res[q]+Math.ceil(WP[q].mag*(q===1?1:1.5)));p.gren=Math.min(6,p.gren+1)}else{if(p.wp[d.wp]){p.res[d.wp]+=WP[d.wp].mag*2}else{p.wp[d.wp]=1;p.res[d.wp]+=WP[d.wp].mag*2}}
if(ok){R.drops.splice(k,1);R.ev.push(['u',p.id,d.k])}}}}
for(const p of ps){if(p.st===1&&p.rv>0&&!ps.some(q=>q.in&&q.in.u&&q.st===0&&(q.x-p.x)**2+(q.y-p.y)**2<2500))p.rv=Math.max(0,p.rv-dt)}
for(const z of R.zs){const T=ZT[z.k];let t=null,bd=1e12;for(const p of ps)if(p.st===0){const d=(p.x-z.x)**2+(p.y-z.y)**2;if(d<bd){bd=d;t=p}}if(!t)continue;const d=Math.sqrt(bd)||1,dx=(t.x-z.x)/d,dy=(t.y-z.y)/d;z.a=Math.atan2(dy,dx);z.cd-=dt;
if(z.k===3&&d<44){z.hp=0;z.dead=1;explode(R,z.x,z.y,85,50,true);R.ev.push(['d',z.x|0,z.y|0,3]);continue}
if(d>T.r+14){z.x+=dx*T.sp*z.sf*dt*(1+R.wave*.01);z.y+=dy*T.sp*z.sf*dt*(1+R.wave*.01)}else if(z.cd<=0){hurt(R,t,T.dm*(1+R.wave*.05));z.cd=T.cd}}
for(let a=0;a<R.zs.length;a++)for(let b=a+1;b<R.zs.length;b++){const A=R.zs[a],B=R.zs[b],dx=B.x-A.x,dy=B.y-A.y,m=ZT[A.k].r+ZT[B.k].r-4,d2=dx*dx+dy*dy;if(d2<m*m&&d2>.01){const d=Math.sqrt(d2),k=(m-d)/d*.25;A.x-=dx*k;A.y-=dy*k;B.x+=dx*k;B.y+=dy*k}}
for(const z of R.zs)col(z,ZT[z.k].r,W);R.zs=R.zs.filter(z=>!z.dead);
for(let k=R.gr.length-1;k>=0;k--){const g=R.gr[k];g.t-=dt;if(g.t<=0){R.gp=[...R.players.values()].find(p=>p.id===g.p);explode(R,g.x,g.y,95,110,false);R.gr.splice(k,1)}}
for(let k=R.drops.length-1;k>=0;k--){R.drops[k].life-=dt;if(R.drops[k].life<=0)R.drops.splice(k,1)}
if(R.tk%2===0)snap(R)}
function fire(R,p,w,W){const n=w.pel;R.ev.push(['s',p.x|0,p.y|0,+p.a.toFixed(2),p.w,p.id]);
for(let i=0;i<n;i++){const a=p.a+(Math.random()-.5)*2*w.spr,dx=Math.cos(a),dy=Math.sin(a),ox=p.x+dx*14,oy=p.y+dy*14;let best=w.rng,hit=null;
for(const q of W){const t=rayRect(ox,oy,dx,dy,q);if(t<best&&t>=0)best=t}
for(const z of R.zs){const t=rayCirc(ox,oy,dx,dy,z.x,z.y,ZT[z.k].r);if(t<best){best=t;hit=z}}
if(hit)dmgZ(R,hit,w.dmg,p)}}
function snap(R){const ps=[...R.players.values()].map(p=>[p.id,p.x|0,p.y|0,+p.a.toFixed(2),p.hp|0,p.st,p.w,p.mag[p.w],p.res[p.w],p.gren,p.sc|0,p.coins|0,p.kills,+(p.rv||0).toFixed(1),p.dt|0,p.rl>0?1:0,p.dis?1:0,p.mhp,p.wp.join('')]);
const m=JSON.stringify({t:'s',w:R.wave,ph:R.ph,pt:Math.ceil(R.pt),zl:R.zs.length+R.sq,p:ps,z:R.zs.map(z=>[z.id,z.k,z.x|0,z.y|0,+z.a.toFixed(2),Math.ceil(z.hp),Math.ceil(z.mhp)]),d:R.drops.map(d=>[d.id,d.k,d.x|0,d.y|0,d.wp]),g:R.gr.map(g=>[g.x|0,g.y|0]),ev:R.ev});
R.players.forEach(p=>{if(!p.dis)wsSend(p.c,m)})}
srv.listen(PORT,()=>console.log('DEAD ZONE server listening on '+PORT));
module.exports={srv};
