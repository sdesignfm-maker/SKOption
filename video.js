'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {token,digest} = require('./db');

function watermark(user) {
  const [name,domain] = user.email.split('@');
  const id = 'SK-' + String(user.id).padStart(5,'0');
  if (!domain) return id + '  /  Admin preview';
  return id + '  /  ' + name.slice(0,1) + '***@' + domain + '  /  ***' + user.phone.slice(-4);
}

// Disabled unless an operator configures both a secret and a course ID.
async function drmUrl(provider, label, secret, request) {
  if (!secret) return null;
  const response = await request('https://dev.vdocipher.com/api/videos/' + encodeURIComponent(provider) + '/otp',{
    method:'POST', headers:{Authorization:'Apisecret ' + secret, 'Content-Type':'application/json'},
    body:JSON.stringify({ttl:120,annotate:JSON.stringify([
      {type:'rtext',text:label,alpha:'0.60',color:'0xFFFFFF',size:'15',interval:'5000'}
    ])}), signal:AbortSignal.timeout(10000), redirect:'error'
  });
  if (!response.ok) return null;
  const {otp,playbackInfo} = await response.json();
  if (!otp || !playbackInfo) return null;
  return 'https://player.vdocipher.com/v2/?' + new URLSearchParams({otp,playbackInfo});
}

function videoRoutes(app, { auth, get, run, now, dir, secret, request, fail }) {
  const idle = 45;
  function allowed(req, course) {
    const item = get(`SELECT c.*, a.start, a.end, a.revoked, p.position
     FROM courses c LEFT JOIN access a ON a.course=c.id AND a.user=?
     LEFT JOIN progress p ON p.course=c.id AND p.user=?
     WHERE c.id=?`,req.user.id,req.user.id,course);
    if (!item || (!item.asset && !item.provider)) return;
    if (req.user.admin || (item.published && !item.revoked && item.start <= now() && now() < item.end)) return item;
  }
  function lease(req, value) {
    const stream = get('SELECT * FROM streams WHERE sid=? AND ticket=? AND expires>? AND seen>?',
      req.sid,digest(String(value)),now(),now()-idle);
    if (!stream) return;
    return allowed(req,stream.course);
  }

  app.post('/api/play/:id',auth,async(req,res)=>{
    const item = allowed(req,req.params.id);
    if (!item) return fail(res,403,'This lesson is not available to your account right now.');
    const key = token();
    const until = Math.min(now()+7200,req.user.expires,req.user.admin ? Infinity : item.end);
    const result = run(`INSERT INTO streams(user,sid,ticket,course,seen,expires) VALUES(?,?,?,?,?,?)
      ON CONFLICT(user) DO UPDATE SET sid=excluded.sid,ticket=excluded.ticket,course=excluded.course,
      seen=excluded.seen,expires=excluded.expires WHERE streams.seen<=? OR streams.expires<=?`,
      req.user.id,req.sid,digest(key),item.id,now(),until,now()-idle,now());
    if (!result.changes) return fail(res,409,'A lesson is already open. Close it there or wait 45 seconds after leaving.');
    const label = watermark(req.user);
    if (item.provider) {
      const url = await drmUrl(item.provider,label,secret,request).catch(()=>null);
      if (!url || !lease(req,key)) {
        run('DELETE FROM streams WHERE ticket=?',digest(key));
        return fail(res,502,'Protected playback is unavailable. Contact the course administrator.');
      }
      return res.json({mode:'drm',ticket:key,url});
    }
    res.json({mode:'aes',ticket:key,watermark:label,position:item.position||0,
      url:`/hls/${item.id}/index.m3u8?t=${key}`});
  });

  function saveProgress(req,item){
    const {position,duration} = req.body;
    if (item.asset && Number.isFinite(position) && Number.isFinite(duration) &&
        duration>0 && duration<86400 && position>=0 && position<=duration) {
      run('INSERT OR REPLACE INTO progress(user,course,position,duration) VALUES(?,?,?,?)',
        req.user.id,item.id,Math.floor(position),Math.ceil(duration));
    }
  }
  app.post('/api/heartbeat',auth,(req,res)=>{
    const item = lease(req,req.body?.ticket);
    if (!item) return fail(res,409,'Playback ended. Check your access and open the lesson again.');
    saveProgress(req,item);
    run('UPDATE streams SET seen=? WHERE sid=?',now(),req.sid);
    res.json({ok:true});
  });
  app.post('/api/stop',auth,(req,res)=>{
    const item = lease(req,req.body?.ticket);
    if (item) saveProgress(req,item);
    run('DELETE FROM streams WHERE sid=? AND ticket=?',req.sid,digest(String(req.body?.ticket)));
    res.json({ok:true});
  });

  // Check the session, ticket, lease, time window and course on every file.
  app.get('/hls/:id/:file',auth,async (req,res)=>{
    const item = lease(req,req.query.t);
    if (!item || !item.asset || String(item.id)!==req.params.id) return fail(res,403,'Playback unavailable.');
    const file = req.params.file;
    const folder = path.join(dir,'video',item.asset);
    if (file === 'index.m3u8') {
      const list = await fs.readFile(path.join(folder,file),'utf8');
      const q = '?t=' + encodeURIComponent(req.query.t);
      const signed = list.replace(/URI="key"/g, 'URI="key'+q+'"').replace(/^(seg\d+\.ts)(?=\r?$)/gm,'$1'+q);
      return res.type('application/vnd.apple.mpegurl').send(signed);
    }
    if (file === 'key') return res.type('application/octet-stream').send(await fs.readFile(path.join(folder,'secret')));
    if (!/^seg\d+\.ts$/.test(file)) return fail(res,404,'No such file.');
    res.type('video/mp2t').sendFile(file,{root:folder,cacheControl:false});
  });
}
module.exports = {videoRoutes};
