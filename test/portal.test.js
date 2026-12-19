const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {once} = require('node:events');
const {execFileSync} = require('node:child_process');
const {createApp} = require('../server');
const {initAdmin,windowFor,DAY,token} = require('../db');
const origin='http://localhost:3000';
const pwd=token();
const course = {title:'Foundations',description:'The basics',published:true,fee:200};
test('Access begins at the next IST midnight even across a year boundary',()=>{
  const midnight = Date.parse('2027-01-01T00:00:00+05:30')/1000;
  assert.deepEqual(windowFor(midnight-1),{start:midnight,end:midnight+30*DAY});
  assert.equal(windowFor(midnight).start,midnight+DAY);
});

async function fixture(t,settings={}) {
  const dir=fs.mkdtempSync(path.join(__dirname,'sandbox-'));
  let time=1800000000;
  const opts={dir,origin,secret:'',now:()=>time,...settings};
  let store,server,base;
  async function start(){
    const app=createApp(opts);
    store=app.locals.store;
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    base='http://127.0.0.1:'+server.address().port;
  }
  async function stop(){
    server.closeAllConnections();
    await new Promise(done=>server.close(done));
    store.db.close();
  }
  const client=()=>{
    let cookie='';
    return async (url,body,status=200,from=origin)=>{
      const mp4=Buffer.isBuffer(body);
      const r=await fetch(base+url,{method:body===undefined?'GET':'POST',
        headers:{origin:from,cookie,'content-type':mp4?'video/mp4':'application/json'},
        body:mp4?body:JSON.stringify(body)});
      const data=r.headers.get('content-type')?.includes('application/json')?await r.json():Buffer.from(await r.arrayBuffer());
      assert.equal(r.status,status,url.split('?')[0]+' '+(data.error||r.status));
      if(r.headers.has('set-cookie')) cookie=r.headers.get('set-cookie').split(';')[0];
      assert.match(r.headers.get('cache-control'),/no-store/);
      return data;
    };
  };
  await start();
  t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true});});
  await initAdmin(store,pwd);
  const admin=client(),guest=client();
  await admin('/api/login',{email:'Webadmin',password:pwd});
  const grant=async(course=1)=>{
    await guest('/api/enquiries',{name:'Learner',email:'test@example.org',phone:'9000000001',consent:true,course},201);
    const {enquiries:[row]}=await admin('/api/admin');
    await admin('/api/admin/enquiries/'+row.id+'/contact',{note:'Called'});
    const url='/api/admin/enquiries/'+row.id+'/grant';
    await admin(url,{paid:false,amount:200},400);
    const result=await admin(url,{paid:true,amount:200,password:pwd});
    await admin(url,{paid:true,amount:200},409);
    return result;
  };
  return {admin,guest,grant,client,setTime:x=>time=x,dir,restart:async()=>{await stop();await start();}};
}
const login={email:'test@example.org',password:pwd};
test('Roles, enrolments, persistence, login counts, two sessions, password reset',async t=>{
  const {admin,guest,client,grant,restart}=await fixture(t);
  assert.equal((await guest('/api/courses')).length,2);
  await guest('/api/admin',undefined,401);
  await guest('/api/enquiries',{},400);
  await guest('/api/login',login,403,'https://other.example');
  await guest('/api/login',login,401);
  const first=await grant();
  assert.equal(first.password,pwd);
  await guest('/api/login',login);
  await guest('/api/admin',undefined,403);
  await guest('/api/admin/courses/1',course,403);
  await guest('/api/play/1',{},403);
  assert.equal((await guest('/api/me')).courses.length,1);
  assert.equal((await grant(2)).password,null);
  assert.equal((await guest('/api/me')).courses.length,2);
  await restart();
  assert.equal((await guest('/api/me')).logins,1);
  const second=client(), third=client();
  await second('/api/login',login);
  await third('/api/login',login);
  await guest('/api/me',undefined,401);
  assert.equal((await second('/api/me')).logins,3);
  await admin('/api/admin/students/'+first.id+'/reset',{});
  await third('/api/me',undefined,401);
  await third('/api/login',login,401);
});
test('Real FFmpeg upload and gated HLS, expired leases, revoked access and end date',async t=>{
  const {admin,guest,client,grant,setTime,dir}=await fixture(t);
  const input=path.join(dir,'test.mp4');
  execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=10','-t','7','-c:v','libx264',input],{windowsHide:true});
  await admin('/api/admin/courses/1',course,400);
  await admin('/api/admin/courses/1/video',fs.readFileSync(input));
  const {id,start,end}=await grant();
  setTime(start-1);
  await guest('/api/login',login);
  assert.equal((await guest('/api/me')).courses[0].state,'Scheduled');
  await guest('/api/play/1',{},403);
  setTime(start);
  await guest('/api/play/1',{},403);
  await admin('/api/admin/courses/1',course);
  await admin('/api/admin/courses/1/video',Buffer.from('bad video'),422);
  const first=await guest('/api/play/1',{});
  assert.equal(first.mode,'aes');
  assert.ok(!first.watermark.includes('9000000001'));
  const playlist=(await guest(first.url)).toString();
  assert.match(playlist,/METHOD=AES-128/);
  const key='/hls/1/'+playlist.match(/URI="([^"]+)"/)[1];
  const segment='/hls/1/'+playlist.match(/^seg.+/m)[0];
  const other=client();
  await other(key,undefined,401);
  await other('/api/login',login);
  for(const link of [first.url,key,segment]) await other(link,undefined,403);
  assert.equal((await guest(key)).length,16);
  assert.ok((await guest(segment)).length>100);
  await guest('/api/play/2',{},403);
  await guest('/api/play/1',{},409);
  await other('/api/play/1',{},409);
  await guest('/api/heartbeat',{ticket:first.ticket,position:3,duration:7});
  setTime(start+46);
  await guest(segment,undefined,403);
  const next=await other('/api/play/1',{});
  assert.equal(next.position,3);
  await guest('/api/heartbeat',{ticket:first.ticket},409);
  await other('/api/stop',{ticket:next.ticket});
  await other(next.url,undefined,403);
  setTime(end-1);
  await guest('/api/login',login);
  const final=await guest('/api/play/1',{});
  setTime(end);
  await guest(final.url,undefined,403);
  await guest('/api/play/1',{},403);
  assert.equal((await guest('/api/me')).courses[0].state,'Expired');
  await admin('/api/login',{email:'Webadmin',password:pwd});
  await admin('/api/admin/students/'+id+'/revoke',{course:1});
  assert.equal((await guest('/api/me')).courses.length,0);
});
test('Optional provider fails closed, never sends its secret to the player',async t=>{
  let up=false;
  const {admin,guest,grant,setTime}=await fixture(t,{secret:'mock-server-value',request:async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Apisecret mock-server-value');
    assert.match(JSON.parse(opts.body).annotate,/SK-/);
    return {ok:up,json:async()=>({otp:'abc',playbackInfo:'xyz'})};
  }});
  await admin('/api/admin/courses/1',{...course,provider:'example123'});
  const {start,id}=await grant();
  setTime(start);
  await guest('/api/login',login);
  await guest('/api/play/1',{},502);
  up=true;
  const result=await guest('/api/play/1',{});
  assert.equal(result.mode,'drm');
  assert.ok(!JSON.stringify(result).includes('mock-server-value'));
  await admin('/api/admin/students/'+id+'/revoke',{course:1});
  await guest('/api/heartbeat',{ticket:result.ticket},409);
});
