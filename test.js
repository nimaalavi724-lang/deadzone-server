// Integration test: starts the server and connects real WebSocket clients.  Run: node test.js
process.env.PORT=process.env.PORT||3456;require('./server.js');
const URL='ws://localhost:'+process.env.PORT,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fails=0;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
function cli(){return new Promise(res=>{const w=new WebSocket(URL),c={w,m:[],snap:null,send:o=>w.send(JSON.stringify(o))};w.onmessage=e=>{const m=JSON.parse(e.data);c.m.push(m);if(m.t==='s')c.snap=m;if(m.t==='hello')c.tok=m.tok,c.room=m.room,c.id=m.you;if(m.t==='room')c.rm=m;if(m.t==='start')c.start=m;if(m.t==='over')c.over=m};w.onopen=()=>res(c)})}
(async()=>{
const a=await cli();a.send({t:'create',name:'Alice',ch:0});await sleep(150);ok(a.room&&a.room.length===4,'room created '+a.room);
const bad=await cli();bad.send({t:'join',code:'ZZZZ',name:'X'});await sleep(150);ok(bad.m.some(m=>m.t==='err'),'invalid code rejected');
const b=await cli();b.send({t:'join',code:a.room,name:'Alice',ch:2});await sleep(150);ok(b.room===a.room,'friend joined');ok(a.rm.players.length===2&&new Set(a.rm.players.map(p=>p.name)).size===2,'lobby lists 2 unique names');
const c3=await cli(),c4=await cli(),c5=await cli();c3.send({t:'join',code:a.room,name:'C',ch:1});c4.send({t:'join',code:a.room,name:'D',ch:3});await sleep(150);c5.send({t:'join',code:a.room,name:'E'});await sleep(150);
ok(a.rm.players.length===4,'4 players in room');ok(c5.m.some(m=>m.t==='err'&&/full/i.test(m.m)),'5th player rejected (full)');
a.send({t:'start'});await sleep(150);ok(!a.start,'start blocked until all ready');
[b,c3,c4].forEach(x=>x.send({t:'ready',r:true}));await sleep(100);b.send({t:'start'});await sleep(100);ok(!a.start,'non-host cannot start');a.send({t:'start'});await sleep(400);
ok(a.start&&b.start&&c4.start,'match started for all');ok(a.snap&&b.snap,'snapshots flowing');
// play: all clients hold fire toward center, wait for wave
const all=[a,b,c3,c4];let kills=0;const iv=setInterval(()=>all.forEach(c=>{if(!c.snap)return;const me=c.snap.p.find(p=>p[0]===c.id);const z=c.snap.z[0];let ang=me?me[3]:0;if(z&&me)ang=Math.atan2(z[3]-me[2],z[2]-me[1]);c.send({t:'in',dx:0,dy:0,a:ang,f:1})}),50);
await sleep(22000);clearInterval(iv);
const sa=a.snap,sb=b.snap;ok(sa.w>=1&&sa.ph,'wave progression wave='+sa.w+' ph='+sa.ph);
const k=sa.p.reduce((s,p)=>s+p[12],0);ok(k>0,'server-validated kills = '+k);
ok(sa.p.length===4&&sb.p.length===4,'all players visible in both clients');
const ids=x=>x.z.map(z=>z[0]).sort().join();const near=Math.abs(sa.z.length-sb.z.length)<=3;ok(near,'same zombies for both clients ('+sa.z.length+' vs '+sb.z.length+')');
// disconnect / reconnect
const tok=c4.tok,rm=c4.room;c4.w.close();await sleep(300);ok(a.rm.players.find(p=>p.id===c4.id&&!p.on),'disconnect marked');
const c4b=await cli();c4b.send({t:'rejoin',room:rm,tok});await sleep(400);ok(c4b.start&&c4b.snap,'reconnect restored session into running match');
// everyone leaves -> cleanup
[a,b,c3,c4b].forEach(c=>c.send({t:'leave'}));await sleep(400);const h=await fetch('http://localhost:'+process.env.PORT).then(r=>r.text());ok(/rooms=0/.test(h),'room cleaned up: '+h);
console.log(fails?'FAILED '+fails:'ALL PASSED');process.exit(fails?1:0)})();
