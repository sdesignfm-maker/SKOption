'use strict';
const express = require('express');
const path = require('node:path');
const {openStore,token,digest,DAY,dataPath,matches,windowFor,passwordHash} = require('./db');
const {encrypt,LIMIT} = require('./scripts/encrypt');
const {videoRoutes} = require('./video');

function createApp(options={}) {
  const dir = options.dir || dataPath();
  const now = options.now || (() => Math.floor(Date.now()/1000));
  const origin = options.origin || process.env.APP_ORIGIN || 'http://localhost:' + (process.env.PORT || 3000);
  const secure = origin.startsWith('https://');
  if (new URL(origin).origin !== origin || (process.env.NODE_ENV==='production' && !secure)) {
    throw Error('Set APP_ORIGIN to the exact HTTPS origin without a trailing slash.');
  }
  if (path.resolve(dir).startsWith(path.join(__dirname,'public'))) throw Error('Keep DATA_DIR outside public.');
  const secret = options.secret ?? process.env.VDOCIPHER_API_SECRET;
  const store = openStore(dir);
  const {run,get,all,transaction} = store;
  const app = express();
  app.locals.store = store;
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY==='loopback') app.set('trust proxy','loopback');
  const fail = (res,status,error)=>res.status(status).json({error});
  const clean = (x,max) => typeof x==='string' && x.trim().length<=max ? x.trim() : '';
  const cookie = {httpOnly:true,secure,sameSite:'strict',path:'/'};
  const sessionId = req => digest(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1] || '');
  app.use((req,res,next)=>{
    res.set({
      'Cache-Control':'private, no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'strict-origin','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; frame-src https://player.vdocipher.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
    });
    if (req.method==='POST' && req.get('origin')!==origin) return fail(res,403,'Open this site at its configured address.');
    next();
  });
  app.use(express.json({limit:'16kb'}));
  app.use((req,res,next)=>{
    if(req.method==='POST' && !req.is('video/mp4') && (!req.is('application/json') || !req.body || Array.isArray(req.body)))
      return fail(res,400,'Send a JSON object.');
    if (req.method==='POST' && req.is('video/mp4') && !/^\/api\/admin\/courses\/\d+\/video$/.test(req.path))
      return fail(res,415,'Invalid upload destination.');
    next();
  });
  function auth(req,res,next) {
    req.sid = sessionId(req);
    req.user = get(`SELECT u.id,email,name,phone,admin,logins,s.expires FROM sessions s JOIN users u ON s.user=u.id
      WHERE s.sid=? AND expires>?`,req.sid,now());
    if (!req.user) return fail(res,401,'Sign in to continue.');
    next();
  }
  function limit(bucket,max) {
    run('DELETE FROM attempts WHERE until<=?',now());
    return get(`INSERT INTO attempts(bucket,count,until) VALUES(?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`,digest(bucket),now()+900).count>max;
  }
  const fields = 'id, title, description, minutes, fee';
  app.get('/api/session',(req,res)=>res.json({
    signedIn:!!get('SELECT 1 FROM sessions WHERE sid=? AND expires>?',sessionId(req),now())
  }));
  app.get('/api/courses',(req,res)=>res.json(all('SELECT '+fields+' FROM courses ORDER BY id')));
  app.post('/api/enquiries',(req,res)=>{
    if (limit('form:'+req.ip,15)) return fail(res,429,'Please try again in 15 minutes.');
    const email = clean(req.body.email,160).toLowerCase(), name = clean(req.body.name,80);
    const phone = clean(req.body.phone,22).replace(/[\s()-]/g,'');
    const course = Number(req.body.course);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?\d{8,15}$/.test(phone) ||
        req.body.consent!==true || ![1,2].includes(course)) return fail(res,400,'Check your name, email, phone and contact consent.');
    if (!get("SELECT id FROM enquiries WHERE email=? AND course=? AND status IN ('New','Contacted')",email,course))
      run('INSERT INTO enquiries(course,created,name,email,phone) VALUES(?,?,?,?,?)',course,now(),name,email,phone);
    res.status(201).json({ok:true});
  });
  app.post('/api/login',async(req,res)=>{
    const email=clean(req.body.email,160).toLowerCase();
    const password=req.body.password;
    if (limit('ip:'+req.ip,50) || limit('login:'+req.ip+'|'+email,10)) return fail(res,429,'Please wait up to 15 minutes before retrying.');
    const user=get('SELECT * FROM users WHERE email=?',email);
    if(typeof password!=='string' || password.length>128 || !await matches(password,user?.password)
       || !get('SELECT id FROM users WHERE id=? AND password=?',user.id,user.password))
      return fail(res,401,'Check your email or username and password.');
    const sid=token(), t=now();
    transaction(()=>{
      run('DELETE FROM attempts WHERE bucket=?',digest('login:'+req.ip+'|'+email));
      run('DELETE FROM sessions WHERE expires<=? OR sid=?',t,sessionId(req));
      run('INSERT INTO sessions(sid,user,expires) VALUES(?,?,?)',digest(sid),user.id,t+7*DAY);
      run('DELETE FROM sessions WHERE user=? AND id NOT IN (SELECT id FROM sessions WHERE user=? ORDER BY id DESC LIMIT 2)',user.id,user.id);
      run('INSERT INTO history(user,time) VALUES(?,?)',user.id,t);
      run('UPDATE users SET logins=logins+1 WHERE id=?',user.id);
    });
    res.cookie('sid',sid,{...cookie,maxAge:7*DAY*1000}).json({ok:true});
  });
  app.post('/api/logout',(req,res)=>{
    run('DELETE FROM sessions WHERE sid=?',sessionId(req));
    res.clearCookie('sid',cookie).json({ok:true});
  });
  app.get('/api/me',auth,(req,res)=>{
    const {id,email,name,admin,logins}=req.user;
    const courses=all(`SELECT c.id,title,minutes,description,a.start,a.end,p.position,p.duration,
        (c.asset IS NOT NULL OR c.provider IS NOT NULL) AS ready,c.published
        FROM courses c LEFT JOIN access a ON a.course=c.id AND a.user=?
        LEFT JOIN progress p ON p.user=? AND p.course=c.id
        WHERE ?=1 OR a.revoked=0 ORDER BY c.id`,id,id,admin);
    for(const c of courses) {
      c.state=!admin && now()<c.start?'Scheduled':!admin && now()>=c.end?'Expired':
        (!c.ready || (!c.published && !admin))?'Unpublished':'Available';
    }
    res.json({id,email,name,admin,logins,courses,now:now(),
      history:all('SELECT time FROM history WHERE user=? ORDER BY id DESC LIMIT 10',id)});
  });
  videoRoutes(app,{auth,get,run,now,dir,secret,request:options.request||fetch,fail});

  app.use('/api/admin',auth,(req,res,next)=>req.user.admin?next():fail(res,403,'Administrator access required.'));
  app.get('/api/admin',(req,res)=>{
    res.json({
      next:windowFor(now()),drmEnabled:!!secret,
      enquiries:all('SELECT * FROM enquiries ORDER BY id DESC'),
      courses:all('SELECT '+fields+', published, provider, asset IS NOT NULL AS uploaded FROM courses ORDER BY id'),
      students:all(`SELECT u.id,u.name,u.email,u.phone,u.logins,a.course,a.start,a.end,a.revoked,
        (SELECT max(time) FROM history WHERE user=u.id) AS last FROM users u JOIN access a ON u.id=a.user ORDER BY u.id DESC`)
    });
  });
  app.post('/api/admin/enquiries/:id/contact',(req,res)=>{
    const result=run("UPDATE enquiries SET status='Contacted',note=? WHERE id=? AND granted IS NULL",clean(req.body.note,300),req.params.id);
    result.changes ? res.json({ok:true}) : fail(res,409,'Enquiry unavailable.');
  });
  app.post('/api/admin/enquiries/:id/grant',async(req,res)=>{
    const enq=get('SELECT * FROM enquiries WHERE id=?',req.params.id);
    if(!enq || enq.granted) return fail(res,409,'Enquiry already processed or missing.');
    const amount=Number(req.body.amount);
    if(req.body.paid!==true || req.body.amount==='' || req.body.amount==null ||
       !Number.isSafeInteger(amount) || amount<0 || amount>9999999) return fail(res,400,'Confirm the manual payment amount in whole rupees.');
    const existing=get('SELECT id FROM users WHERE email=?',enq.email);
    const password=req.body.password || token().slice(0,18);
    if(!existing && (typeof password!=='string'||password.length<12||password.length>128))
      return fail(res,400,'Choose a password of 12 to 128 characters or leave it blank.');
    const hash=existing ? null:await passwordHash(password);
    const {start,end}=windowFor(now());
    const conflict = message=>{throw Object.assign(Error(message),{status:409});};
    const id=transaction(()=>{
      const current=get('SELECT id FROM users WHERE email=?',enq.email);
      if (current?.id !== existing?.id || !run(`UPDATE enquiries SET granted=?,status='Granted',amount=? WHERE id=? AND granted IS NULL`,now(),amount,enq.id).changes)
        conflict('This account changed. Refresh and check the enquiry.');
      const uid=existing?.id ?? run('INSERT INTO users(email,name,phone,password) VALUES(?,?,?,?)',
        enq.email,enq.name,enq.phone,hash).lastInsertRowid;
      if(get('SELECT 1 FROM access WHERE user=? AND course=? AND end>? AND revoked=0',uid,enq.course,now()))
        conflict('This student already has access. Existing dates have been kept.');
      run('INSERT OR REPLACE INTO access(user,course,start,end,revoked) VALUES(?,?,?,?,0)',uid,enq.course,start,end);
      return uid;
    });
    res.json({id,email:enq.email,password:existing?null:password,start,end});
  });
  app.post('/api/admin/students/:id/reset',async(req,res)=>{
    const password=token().slice(0,18);
    const hash=await passwordHash(password);
    if (!run('UPDATE users SET password=? WHERE id=? AND admin=0',hash,req.params.id).changes) return fail(res,404,'Student missing.');
    run('DELETE FROM sessions WHERE user=?',req.params.id);
    res.json({password});
  });
  app.post('/api/admin/students/:id/revoke',(req,res)=>{
    const id=req.params.id, course=Number(req.body.course);
    if(!run('UPDATE access SET revoked=1 WHERE user=? AND course=?',id,course).changes) return fail(res,404,'Access unavailable.');
    run('DELETE FROM streams WHERE user=? AND course=?',id,course);
    res.json({ok:true});
  });
  let uploading=false;
  app.post('/api/admin/courses/:id/video',async(req,res)=>{
    const id=req.params.id;
    if (!get('SELECT id FROM courses WHERE id=?',id)) return fail(res,404,'No such course.');
    if(!req.is('video/mp4') || !Number(req.get('content-length')) || Number(req.get('content-length'))>LIMIT)
      return fail(res,413,'Select an MP4 file up to 2 GiB.');
    if(uploading) return fail(res,409,'Wait for the current upload to finish.');
    uploading=true;
    try {
      const media=await encrypt(req,dir);
      if(!get('SELECT sid FROM sessions WHERE sid=? AND expires>?',req.sid,now())) return fail(res,401,'Session expired. Sign in again.');
      transaction(()=>{
        run('UPDATE courses SET asset=?, provider=NULL,minutes=?,published=0 WHERE id=?',media.asset,media.minutes,id);
        run('DELETE FROM streams WHERE course=?',id);
        run('DELETE FROM progress WHERE course=?',id);
      });
      res.json({minutes:media.minutes});
    } finally { uploading=false; }
  });
  app.post('/api/admin/courses/:id',(req,res)=>{
    const id=req.params.id, course=get('SELECT * FROM courses WHERE id=?',id);
    if(!course) return fail(res,404,'No such course.');
    const title=clean(req.body.title,80), description=clean(req.body.description,600);
    const fee=req.body.fee==='' || req.body.fee==null ? null:Number(req.body.fee);
    const published=req.body.published===true?1:0;
    const provider=req.body.provider || null;
    if(!title || !description || (fee!=null && (!Number.isSafeInteger(fee)||fee<0||fee>9999999)))
      return fail(res,400,'Check title, description and fee.');
    if(provider && (!secret || typeof provider!=='string'||!/^[A-Za-z0-9_-]{6,80}$/.test(provider)))
      return fail(res,400,'Check the DRM configuration and video ID.');
    if(published && !course.asset && !provider) return fail(res,400,'Upload a lesson before publishing.');
    transaction(()=>{
      run('UPDATE courses SET title=?,description=?,fee=?,published=?,provider=? WHERE id=?',title,description,fee,published,provider,id);
      if (!published || provider!==course.provider) run('DELETE FROM streams WHERE course=?',id);
      if (provider!==course.provider) run('DELETE FROM progress WHERE course=?',id);
    });
    res.json({ok:true});
  });
  app.get('/vendor/hls.js',(_,res)=>res.sendFile(path.join(__dirname,'node_modules/hls.js/dist/hls.min.js')));
  app.use(express.static(path.join(__dirname,'public'),{cacheControl:false}));
  app.use((_,res)=>fail(res,404,'Not found.'));
  app.use((err,req,res,next)=>{
    if (res.headersSent) return next(err);
    if(err.type==='entity.parse.failed') return fail(res,400,'Invalid request.');
    if(err.code==='ENOENT'||err.status===404) return fail(res,404,'File unavailable.');
    if([400,409,413,422,503].includes(err.status)) return fail(res,err.status,err.message);
    console.error('Request failed:',err.code||err.name);
    fail(res,500,'An internal error occurred.');
  });
  return app;
}

if (require.main===module) {
  const app=createApp(), port=Number(process.env.PORT||3000);
  const server=app.listen(port,process.env.HOST||'127.0.0.1',()=>{
    console.log('SKOption running at ' + (process.env.APP_ORIGIN||'http://localhost:'+port));
    if(!app.locals.store.get('SELECT id FROM users WHERE admin=1')) console.log('Run npm run setup to create Webadmin.');
  });
  server.requestTimeout=60*60*1000;
}
module.exports = {createApp};
