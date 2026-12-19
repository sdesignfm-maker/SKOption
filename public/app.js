import {player} from './player.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=(s,time=false)=>s?new Date(s*1000).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:time?'short':undefined,timeZone:'Asia/Kolkata'}):'—';
const fee=x=> x==null?'Fee on enquiry':x===0?'Free':'₹'+x.toLocaleString('en-IN');
const values=form=>Object.fromEntries(new FormData(form));
let me,admin,tab='My courses',timeout;
function tell(text){
  $('notice').hidden=false;
  $('notice').textContent=text;
  clearTimeout(timeout);
  timeout=setTimeout(()=>$('notice').hidden=true,5000);
}
async function api(url,body,keepalive=false){
  const r=await fetch(url,body===undefined?{}:{method:'POST',keepalive,
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await r.json().catch(()=>({error:'Server unavailable. Try again.'}));
  if(!r.ok) throw Object.assign(Error(result.error),{status:r.status});
  return result;
}
function upload(url,file,btn){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',url);
    xhr.setRequestHeader('Content-Type','video/mp4');
    xhr.responseType='json';
    xhr.upload.onprogress=event=>{
      if(event.lengthComputable)btn.textContent='Uploading · '+Math.floor(event.loaded/event.total*100)+'%';
    };
    xhr.upload.onload=()=>{btn.textContent='Encrypting video… Keep this tab open.';};
    xhr.onerror=()=>reject(Error('Connection interrupted. Check course status before retrying.'));
    xhr.onload=()=>xhr.status===200?resolve():reject(Error(xhr.response?.error||'Upload failed. Check proxy limits and server status.'));
    xhr.send(file);
  });
}
function submit(form,fn){
  form.onsubmit=async e=>{
    e.preventDefault();
    const btn=form.querySelector('button[type=submit],button:not([type])');
    const msg=form.querySelector('[role=alert]');
    if(msg) msg.textContent='';
    btn.disabled=true;
    try { await fn(values(form),form); }
    catch(err){if(msg)msg.textContent=err.message;else tell(err.message);}
    finally {btn.disabled=false;}
  };
}
function interested(c){
  return `<article class="card course">
    <div class="band"><div class="kicker">Course 0${c.id}</div>
      <h3>${esc(c.title)}</h3>
      <div class="tags"><span>◷ &nbsp;${c.minutes} min</span><span>30 days</span></div>
      <svg class="motif" aria-hidden="true" viewBox="0 0 200 180">${Array.from({length:17},(_,i)=>
        c.id===1 ? `<path d="M5 ${195-i*5} Q90 ${140-i*8} 98 ${95-i*4} T222 ${25+i*6}" />` :
        `<ellipse cx="134" cy="99" rx="48" ry="91" transform="rotate(${i*9} 134 99)"/>`).join('')}</svg>
    </div>
    <div class="body"><p>${esc(c.description)}</p>
      <div class="row price"><b>${fee(c.fee)}</b><span>Recorded video</span></div>
      <form data-course="${c.id}">
        <h4>Interested in joining?</h4>
        <label>Full name<input name="name" required autocomplete="name" maxlength="80" placeholder="Your name"></label>
        <div class="pair">
          <label>Email address<input type="email" name="email" required autocomplete="email" maxlength="160" placeholder="you@example.com"></label>
          <label>Mobile number<input type="tel" name="phone" required autocomplete="tel" minlength="8" maxlength="22" placeholder="+91"></label>
        </div>
        <label class="check"><input type="checkbox" name="consent" required> I agree to be contacted about this course.</label>
        <button class="btn">Interested to join <span>↗</span></button><div role="alert"></div>
      </form>
    </div>
  </article>`;
}
async function home(){
  me=admin=null;
  tab='My courses';
  $('notice').hidden=true;
  $('portal').hidden=true;
  $('panel').replaceChildren();
  $('home').hidden=false;
  $('account').textContent='Sign in ↗';
  try {
    const [courses,session]=await Promise.all([api('/api/courses'),api('/api/session')]);
    if (session.signedIn) $('account').textContent='My courses';
    $('catalog').innerHTML=courses.map(interested).join('');
    document.querySelectorAll('[data-course]').forEach(form=>submit(form,async data=>{
      await api('/api/enquiries',{...data,consent:true,course:Number(form.dataset.course)});
      form.innerHTML='<h4>Thanks for your enquiry.</h4><p>Our team will contact you about this course.</p>';
    }));
  }catch{ $('catalog').textContent='Could not load courses. Refresh to try again.'; }
}
function login(){
  $('signin').showModal();
  $('login').querySelector('[name=email]').focus();
}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('account').onclick=()=>$('account').textContent==='My courses'?show('My courses'):login();
$('logout').onclick=async()=>{
  try { await api('/api/logout',{});await home();window.scrollTo(0,0); }
  catch(e){tell(e.message);}
};
submit($('login'),async data=>{
  await api('/api/login',data);
  $('login').reset();
  $('signin').close();
  await show('My courses');
});
const play=player(api,()=>{if(me)show(tab,false);});
function library(){
  const {courses,history,logins}=me;
  $('panel').innerHTML=`<div class="grid">${courses.map(c=>{
    const pct=c.duration?Math.min(100,Math.round(c.position/c.duration*100)):0;
    const dates=me.admin?(c.published?'Published':'Draft for preview'):
      `${date(c.start)} – ${date(c.end-1)} IST`;
    const days=(!me.admin&&c.state==='Available')?` · ${Math.ceil((c.end-me.now)/86400)} days left`:'';
    return `<article class="card body"><div class="row"><span class="kicker">Course 0${c.id} · ${c.minutes} min</span><span class="pill">${c.state}</span></div>
      <h3>${esc(c.title)}</h3><p>${esc(c.description)}</p><p>${dates}${days}</p>
      ${c.duration?`<progress max="100" value="${pct}"></progress><small>${pct}% · Last position</small>`:''}
      ${c.state==='Available'?`<button class="btn" data-play="${c.id}">${pct>0&&pct<100?'Resume':'Watch lesson'} <span>▶</span></button>`:''}
    </article>`;
  }).join('')}</div>${courses.length?'':'<p>No assigned courses. Contact the administrator for access.</p>'}
    <details class="card body"><summary>Sign-in history · ${logins} successful sign-in${logins===1?'':'s'}</summary>
    <p>Most recent sign-ins, India time</p>${history.map(h=>`<div>${date(h.time,true)}</div>`).join('')}</details>`;
  document.querySelectorAll('[data-play]').forEach(b=>b.onclick=()=>play(courses.find(c=>c.id===+b.dataset.play)));
}
const title=id=>esc(admin.courses.find(c=>c.id===id).title);
function modal(html){
  $('details').innerHTML=html;
  if(!$('manage').open)$('manage').showModal();
}
$('manage').onclose=()=>{$('details').replaceChildren();};
function enquiry(e){
  const existing=admin.students.some(s=>s.email===e.email);
  const {start,end}=admin.next;
  modal(`<div class="kicker">Enquiry · ${esc(e.status)}</div><h3>${esc(e.name)}</h3>
    <p>${esc(e.email)}<br>${esc(e.phone)}<br>${title(e.course)}</p>
    <form id="contact"><label>Follow-up notes<textarea name="note" maxlength="300">${esc(e.note)}</textarea></label>
    <button class="quiet">Save as contacted</button><div role="alert"></div></form>
    <hr><h4>Grant access after manual payment</h4>
    <p>${date(start)} – ${date(end-1)} · 30 days IST</p>
    <form id="grant"><label>Amount received (₹)<input type="number" name="amount" min="0" max="9999999" required value="${admin.courses.find(c=>c.id===e.course).fee??''}"></label>
    ${existing?'<p>Existing login and password will be kept.</p>':'<label>Student password (optional)<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" placeholder="Leave blank to generate"></label>'}
    <label class="check"><input name="paid" type="checkbox" required> Payment confirmed and student details verified</label>
    <button class="btn">Grant this course</button><div role="alert"></div></form>`);
  submit($('contact'),async data=>{
    await api('/api/admin/enquiries/'+e.id+'/contact',data);
    $('manage').close();await show(tab,false);tell('Contact note saved.');
  });
  submit($('grant'),async data=>{
    const result=await api('/api/admin/enquiries/'+e.id+'/grant',{...data,paid:true});
    credentials(result.email,result.password,`Access from ${date(result.start)} through ${date(result.end-1)} IST.`);
    await show(tab,false);
  });
}
function credentials(email,password,info){
  modal(`<div class="kicker">Student access</div><h3>${esc(email)}</h3><p>${esc(info)}</p>
    ${password?`<p>Share this password privately. It is shown only once.</p><code>${esc(password)}</code>`:'<p>Existing password unchanged.</p>'}
    <p>No email has been sent.</p><button class="btn" id="done">Done</button>`);
  $('done').onclick=()=>$('manage').close();
}
function inbox(){
  $('panel').innerHTML=admin.enquiries.map(e=>`<div class="card body row entry">
    <div><strong>${esc(e.name)}</strong><p>${esc(e.email)} · ${esc(e.phone)}</p></div>
    <div>${title(e.course)}<p>${date(e.created,true)} IST · ${esc(e.status)}</p></div>
    ${e.granted?`<div>${fee(e.amount)} received<p>${date(e.granted)} · ${esc(e.note)}</p></div>`:`<button class="quiet" data-review="${e.id}">Review →</button>`}
    </div>`).join('')||'<p>No enquiries yet.</p>';
  document.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>enquiry(admin.enquiries.find(e=>e.id===+b.dataset.review)));
}
function students(){
  $('panel').innerHTML=admin.students.map((s,i)=>`<section class="card body entry row">
    <div><div class="kicker">SK-${String(s.id).padStart(5,'0')}</div><strong>${esc(s.name)}</strong><p>${esc(s.email)} · ${esc(s.phone)}</p></div>
    <div>${title(s.course)}<p>${date(s.start)} – ${date(s.end-1)} IST · ${s.revoked?'Revoked':s.end<=me.now?'Expired':s.start>me.now?'Scheduled':'Active'}</p></div>
    <div>${s.logins} sign-ins<p>Last · ${date(s.last,true)}</p></div><div class="actions">
    ${!s.revoked?`<button class="quiet" data-action="revoke" data-n="${i}">Revoke access</button>`:''}
    <button class="quiet" data-action="reset" data-n="${i}">Reset password</button></div></section>`).join('')||'<p>No students yet.</p>';
  document.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{
    const s=admin.students[+b.dataset.n], action=b.dataset.action;
    if(!confirm(action==='reset'?'Reset the password and sign out all sessions for '+s.email+'?':'Revoke this course for '+s.email+'?'))return;
    try{
      const result=await api('/api/admin/students/'+s.id+'/'+action,{course:s.course});
      if(result.password)credentials(s.email,result.password,'All previous sessions are closed.');
      await show(tab,false);
    }catch(e){tell(e.message);}
  });
}
function courses(){
  $('panel').innerHTML='<div class="grid">'+admin.courses.map(c=>`<div class="card body">
    <div class="row"><div class="kicker">Course 0${c.id}</div><span class="pill">${c.published?'Published':'Draft'}</span></div>
    <h3>${esc(c.title)}</h3>
    <form id="course${c.id}">
      <label>Course title<input name="title" required maxlength="80" value="${esc(c.title)}"></label>
      <label>Description<textarea name="description" required maxlength="600">${esc(c.description)}</textarea></label>
      <label>Course fee (₹)<input type="number" min="0" max="9999999" name="fee" value="${c.fee??''}" placeholder="Fee on enquiry"></label>
      ${admin.drmEnabled||c.provider?`<label>Optional VdoCipher video ID<input name="provider" value="${esc(c.provider)}" maxlength="80" placeholder="Leave blank for local video"></label>`:''}
      <label class="check"><input type="checkbox" name="published" ${c.published?'checked':''}> Publish lesson for enrolled students</label>
      <button class="btn">Save course</button><div role="alert"></div>
    </form>
    <hr><h4>Lesson video</h4><p>${c.provider?'VdoCipher':c.uploaded?`Encrypted HLS · ${c.minutes} min`:'No lesson uploaded'}</p>
    <form id="upload${c.id}">
      <label>MP4 · up to 2 GiB<input type="file" name="video" accept=".mp4,video/mp4" required></label>
      <small>Save edits first. A successful upload replaces the lesson and returns it to draft for preview.</small>
      <button class="quiet">Upload &amp; encrypt video</button><div role="alert"></div>
    </form>
  </div>`).join('')+'</div>';
  for(const c of admin.courses){
    const url='/api/admin/courses/'+c.id;
    submit($('course'+c.id),async data=>{
      await api(url,{...data,published:!!data.published});
      await show(tab,false);tell('Course saved.');
    });
    submit($('upload'+c.id),async ({video},form)=>{
      if(!video.size||video.size>2*1024**3)throw Error('Choose an MP4 up to 2 GiB.');
      if((c.provider||c.uploaded)&&!confirm('Replace this video and reset viewing progress? The new video will be a draft.'))return;
      const btn=form.querySelector('button');
      btn.textContent='Uploading and encrypting… Keep this tab open.';
      try {
        await upload(url+'/video',video,btn);
        await show(tab,false);tell('Video ready. Preview in My courses before publishing.');
      }finally {btn.textContent='Upload & encrypt video';}
    });
  }
}
async function show(selected,scroll=true){
  try{
    me=await api('/api/me');
    if(me.admin)admin=await api('/api/admin');
    $('home').hidden=true;
    $('portal').hidden=false;
    $('account').textContent='My courses';
    $('role').textContent=me.admin?'Administrator':'Student portal';
    $('greeting').textContent='Welcome, '+me.name;
    const pages={'My courses':library};
    if(me.admin)Object.assign(pages,{'Enquiries':inbox,'Students':students,'Course management':courses});
    tab=Object.hasOwn(pages,selected)?selected:'My courses';
    $('tabs').replaceChildren(...Object.keys(pages).map(name=>{
      const b=document.createElement('button');
      b.textContent=name;b.setAttribute('aria-pressed',String(name===tab));
      b.onclick=()=>show(name);return b;
    }));
    pages[tab]();
    if(scroll)window.scrollTo(0,0);
  }catch(err){
    if(err.status===401){$('manage').close();await home();login();}
    else tell(err.message);
  }
}
document.querySelectorAll('nav a').forEach(a=>a.onclick=async e=>{
  if(!me)return;
  e.preventDefault();await home();
  document.querySelector(a.hash).scrollIntoView();
});
home();
