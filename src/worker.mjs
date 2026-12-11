import {handleRound} from './rounds.mjs';
import {scrypt} from 'node:crypto';
import {bankDoc, patchDoc, realName, text, plain, same, choice, shuffle, need, fail, Problem} from './model.mjs';
const json=JSON.stringify, parse=JSON.parse, now=()=>Date.now(), day=86400000;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const equal=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const resetTime=15*60000;
const passwordHash=(password,salt)=>new Promise((resolve,reject)=>scrypt(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024},(err,key)=>err?reject(err):resolve(hex(key.buffer.slice(key.byteOffset,key.byteOffset+key.byteLength)))));
function newPassword(v){need(typeof v==='string'&&v.length>=8&&v.length<=128&&v.trim(),'密码须为 8–128 个字符，且不能全为空白。');return v;}
const ID=/^[0-9a-f]{24}$/;
const secure={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
const response=(v,status=200,cookie)=>new Response(json(v),{status,headers:{...secure,'Content-Type':'application/json; charset=utf-8',...(cookie?{'Set-Cookie':cookie}:{})}});
const staff=u=>u.role!=='Neuron';
async function body(req){
  need(/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''),'仅接受 JSON。');
  const max=550000, reader=req.body?.getReader();need(reader,'缺少请求内容。');
  const data=new Uint8Array(max);let size=0;
  while(true){const {value,done}=await reader.read();if(done)break;if(size+value.length>max){await reader.cancel();fail(413,'文件或请求超过 550 KB。');}data.set(value,size);size+=value.length;}
  let v;try{v=parse(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,size)));}catch{fail(400,'JSON 格式无效。');}need(plain(v),'JSON 须为对象。');return v;
}
async function api(req,env){
  const url=new URL(req.url), p=url.pathname, m=req.method;
  const st=(s,...a)=>env.DB.prepare(s).bind(...a), one=(...a)=>st(...a).first(), all=async(...a)=>(await st(...a).all()).results, run=(...a)=>st(...a).run(), batch=(...xs)=>env.DB.batch(xs);
  const isRound=p==='/api/round'&&(m==='GET'||m==='POST')||m==='POST'&&(p==='/api/round/answer'||p==='/api/round/next');
  let dbCalls=0,dbMs=0;
  async function track(fn){const start=performance.now();dbCalls++;try{return await fn();}finally{dbMs+=performance.now()-start;}}
  const changes=r=>r.meta.changes;
  if(!['GET','POST','DELETE'].includes(m))fail(405,'不支持此操作。');
  if(m!=='GET'&&req.headers.get('origin')!==url.origin)fail(403,'请从网站内发起操作。');
  const b=m==='POST'?await body(req):{};
  const local=url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname), cn=local?'quiz_session':'__Host-quiz_session';
  const cookie=(t,age)=>`${cn}=${t}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Lax${local?'':'; Secure'}`;
  const t=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cn+'='))?.slice(cn.length+1);
  const token=/^[a-f0-9]{64}$/.test(t||'')?await hash(t):null;
  const profile=u=>({id:u.id,name:u.name,role:u.role,...(!u.password_salt||u.reset_expires?{mustChange:true}:{})});
  const config=()=>one('SELECT registration_open,initialized FROM site_settings WHERE id=1');
  async function limit(label,k,max,interval=600000){
    const slot=Math.floor(now()/interval), id=await hash(`${label}:${k}`);
    const row=await one('INSERT INTO throttle VALUES(?,?,1) ON CONFLICT(k) DO UPDATE SET hits=CASE WHEN bucket=excluded.bucket THEN hits+1 ELSE 1 END,bucket=excluded.bucket RETURNING hits',id,slot);
    if(row.hits>max)fail(429,'尝试过多，请稍后再试。');
  }
  const ip=req.headers.get('cf-connecting-ip')||'local';
  if(p==='/api/registration'&&m==='GET'){const v=await config();return response({open:!!v.registration_open,canSetup:!!env.GENOME_BOOTSTRAP&&!v.initialized});}
  if(p==='/api/register'&&m==='POST'){
    const settings=await config(), setup=text(b.setup,256,'初始化密钥',false);
    if(!setup&&!settings.registration_open)fail(403,'当前未开放注册，请联系 Genome。');
    await limit('register',ip,20);
    if(setup){if(settings.initialized)fail(409,'Genome 已初始化。');if(!env.GENOME_BOOTSTRAP||!equal(await hash(setup),await hash(env.GENOME_BOOTSTRAP)))fail(403,'初始化密钥无效。');}
    const name=realName(b.name), id=random(12), stamp=now(), salt=random(16), raw=random();
    const credential=await passwordHash(newPassword(b.password),salt), role=setup?'Genome':'Neuron';
    const result=await batch(st(`INSERT INTO users(id,name,hash,role,notice,created,password_salt) SELECT ?,?,?,?,(SELECT COALESCE(MAX(id),0) FROM events),?,? WHERE EXISTS(SELECT 1 FROM site_settings WHERE id=1 AND ${setup?'initialized=0':'registration_open=1'})`,id,name,credential,role,stamp,salt),...(setup?[st('UPDATE site_settings SET initialized=1 WHERE id=1 AND changes()=1')]:[]),st('INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=?',await hash(raw),stamp+30*day,id));
    if(!changes(result[0]))fail(409,'注册状态已变更，请刷新页面。');
    return response({user:{id,name,role}},201,cookie(raw,2592000));
  }
  if(p==='/api/login'&&m==='POST'){
    await limit('login',ip,40);
    const name=realName(b.name), pw=b.password;
    need(typeof pw==='string'&&pw.length>0&&pw.length<=128,'请填写密码。');
    const supplied=text(b.accountId,24,'账号编号',false).toLowerCase();
    need(!supplied||ID.test(supplied),'账号编号格式无效。');
    const legacy=/^[a-f0-9]{24}\.[a-f0-9]{48}$/.test(pw), lookup=supplied;
    await limit('login-account',lookup||name,12);
    const legacyAccount=!lookup&&legacy?await one('SELECT * FROM users WHERE name=? AND id=? AND password_salt IS NULL',name,pw.slice(0,24)):null;
    const rows=legacyAccount?[legacyAccount]:lookup?await all('SELECT * FROM users WHERE name=? AND id=?',name,lookup):await all('SELECT * FROM users WHERE name=? LIMIT 2',name);
    if(rows.length>1)fail(409,'请输入账号编号以区分同名账号；忘记编号请联系 Genome。');
    const a=rows[0], stamp=now();
    if(!a)fail(401,'姓名、账号编号或密码不匹配。');
    if(a.reset_expires&&(a.reset_expires<=stamp||a.reset_used))fail(401,'临时密码已失效，请联系 Genome 重新重置。');
    const check=a.password_salt?await passwordHash(pw,a.password_salt):legacy?await hash(pw):'';
    if(!equal(a.hash,check))fail(401,'姓名、账号编号或密码不匹配。');
    const raw=random(), h=await hash(raw), expiry=a.reset_expires||stamp+30*day;
    const result=await batch(st('INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND hash=? AND (reset_expires IS NULL OR (reset_used=0 AND reset_expires>?))',h,expiry,a.id,a.hash,now()),st('UPDATE users SET reset_used=1 WHERE id=? AND reset_expires IS NOT NULL AND changes()=1',a.id),...(token?[st('DELETE FROM sessions WHERE token=? AND EXISTS(SELECT 1 FROM sessions WHERE token=?)',token,h)]:[]));
    if(!changes(result[0]))fail(401,'登录状态已变化，请重新登录。');
    return response({user:profile(a)},200,cookie(raw,a.reset_expires?Math.max(1,Math.ceil((expiry-now())/1000)):2592000));
  }
  const lookupUser=()=>one('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',token,now());
  const u=token?await (isRound?track(lookupUser):lookupUser()):null;
  if(p==='/api/me'&&m==='GET')return response({user:u?profile(u):null});
  if(!u)fail(401,'请先登录。');
  if(p==='/api/logout'&&m==='POST'){await run('DELETE FROM sessions WHERE token=?',token);return response({},200,cookie('',0));}
  if(p==='/api/password'&&m==='POST'){
    await limit('password',u.id,12);
    const pw=newPassword(b.password), salt=random(16), raw=random(), h=await hash(raw);
    if(u.password_salt){
      if(!u.reset_expires){need(typeof b.current==='string'&&b.current.length<=128,'请填写当前密码。');if(!equal(u.hash,await passwordHash(b.current,u.password_salt)))fail(403,'当前密码不正确。');}
      if(equal(u.hash,await passwordHash(pw,u.password_salt)))fail(400,'新密码不能与当前密码相同。');
    }
    const credential=await passwordHash(pw,salt), n=now();
    const result=await batch(st('UPDATE users SET hash=?,password_salt=?,reset_expires=NULL,reset_used=0 WHERE id=? AND hash=? AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?)',credential,salt,u.id,u.hash,token,n),st('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND hash=?)',u.id,u.id,credential),st('INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND hash=?',h,n+30*day,u.id,credential));
    if(!changes(result[0]))fail(401,'改密期限已过或账号状态已变化，请重新登录。');
    return response({user:profile({...u,password_salt:salt,reset_expires:null})},200,cookie(raw,2592000));
  }
  if(profile(u).mustChange)fail(403,'请先设置新密码。');
  if(p==='/api/notices/history'&&m==='GET')return response({events:await all('SELECT id,label,detail,created FROM events WHERE id<=? AND created>=(SELECT created FROM users WHERE id=?) ORDER BY id DESC LIMIT 100',u.notice,u.id)});
  if(p==='/api/notices'&&m==='GET')return response({events:await all('SELECT id,label,detail,created FROM events WHERE id>? ORDER BY id LIMIT 50',u.notice)});
  if(p==='/api/notices'&&m==='POST'){
    need(Number.isSafeInteger(b.id)&&b.id>=0,'通知编号无效。');
    await run('UPDATE users SET notice=MAX(notice,MIN(?,(SELECT COALESCE(MAX(id),0) FROM events))) WHERE id=?',b.id,u.id);return response({});
  }
  if(p==='/api/threshold'&&m==='POST'){
    await limit('threshold',u.id,8);
    const correct=b.answer==='-55';
    if(!correct||u.role!=='Neuron')fail(403,'无法完成此操作。');
    const n=now();
    const out=await batch(st("UPDATE grants SET redeemed=? WHERE user_id=? AND redeemed IS NULL AND expires>? AND EXISTS(SELECT 1 FROM users WHERE id=? AND role='Neuron')",n,u.id,n,u.id),st("UPDATE users SET role='Synapse' WHERE id=? AND role='Neuron' AND changes()=1",u.id),st("INSERT INTO audit(actor,target,action,created) SELECT ?,?,'redeem-grant',? WHERE changes()=1",u.id,u.id,n));
    if(!changes(out[1]))fail(403,'无法完成此操作。'); return response({user:{...profile(u),role:'Synapse'}});
  }
  if(p==='/api/admin'&&m==='GET'){
    if(u.role!=='Genome')fail(403,'只有 Genome 可以查看账号名单。');
    const q=text(url.searchParams.get('q')||'',50,'搜索词',false), cursor=url.searchParams.get('after')||'';need(!cursor||ID.test(cursor),'分页编号无效。');
    const rows=await all("SELECT u.id,u.name,u.role,u.created,CASE WHEN g.redeemed IS NULL AND g.expires>? THEN g.expires END AS grantExpires FROM users u LEFT JOIN grants g ON u.id=g.user_id WHERE u.id>? AND (instr(u.name,?)>0 OR instr(u.id,?)>0 OR ?='') ORDER BY u.id LIMIT 51",now(),cursor,q,q,q);return response({registrationOpen:!!(await config()).registration_open,users:rows.slice(0,50),after:rows.length>50?rows[49].id:null});
  }
  if(p==='/api/admin'&&m==='POST'){
    if(u.role!=='Genome')fail(403,'只有 Genome 可以管理账号。');
    if(b.op==='registration'){
      need(typeof b.open==='boolean','注册开关无效。');
      const result=await run("UPDATE site_settings SET registration_open=? WHERE id=1 AND EXISTS(SELECT 1 FROM users WHERE id=? AND role='Genome' AND password_salt IS NOT NULL AND reset_expires IS NULL)",+b.open,u.id);
      if(!changes(result))fail(403,'无权更改注册状态。');return response({open:b.open});
    }
    need(typeof b.id==='string'&&ID.test(b.id),'账号编号无效。');
    const target=await one('SELECT id,role FROM users WHERE id=?',b.id);if(!target)fail(404,'找不到账号。');
    const stamp=now(), actor="EXISTS(SELECT 1 FROM users WHERE id=? AND role='Genome')"; let s,action;
    const adminGuard="EXISTS(SELECT 1 FROM users WHERE id=? AND role='Genome' AND password_salt IS NOT NULL AND reset_expires IS NULL)";
    if(b.op==='reset'){
      need(b.confirm===true,'请确认重置。');need(u.id!==b.id,'你可以在账号页直接改自己的密码。');
      const temporary=random(10), salt=random(16), credential=await passwordHash(temporary,salt), expires=now()+resetTime;
      const result=await batch(st(`UPDATE users SET hash=?,password_salt=?,reset_expires=?,reset_used=0 WHERE id=? AND ${adminGuard}`,credential,salt,expires,b.id,u.id),st('DELETE FROM sessions WHERE user_id=? AND changes()=1',b.id),st('INSERT INTO audit(actor,target,action,created) SELECT ?,?,\'password-reset\',? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND hash=?)',u.id,b.id,now(),b.id,credential));
      if(!changes(result[0]))fail(403,'账号或管理权限已变化。');return response({temporary,expires});
    }
    if(b.op==='delete'){
      need(b.confirm===true,'请确认删除。');need(u.id!==b.id,'不能删除自己的账号。');
      const condition=`id=? AND ${adminGuard} AND (role<>'Genome' OR (SELECT count(*) FROM users WHERE role='Genome')>1)`;
      const result=await batch(st(`INSERT INTO events(label,detail,created) SELECT '有公开题库或勘误因账号删除而移除。','',? WHERE EXISTS(SELECT 1 FROM users WHERE ${condition}) AND (EXISTS(SELECT 1 FROM banks WHERE owner=? AND state='public') OR EXISTS(SELECT 1 FROM public_patches JOIN banks ON bank_id=banks.id WHERE by_user=? AND banks.state='public'))`,stamp,b.id,u.id,b.id,b.id),st(`DELETE FROM users WHERE ${condition}`,b.id,u.id));
      if(!changes(result[1]))fail(409,'不能删除该账号，或管理权限已变化。');return response({});
    }
    if(b.op==='grant'){
      s=st(`INSERT INTO grants(user_id,issuer,created,expires,redeemed) SELECT id,?,?,?,NULL FROM users WHERE id=? AND role='Neuron' AND ${actor} ON CONFLICT(user_id) DO UPDATE SET issuer=excluded.issuer,created=excluded.created,expires=excluded.expires,redeemed=NULL`,u.id,stamp,stamp+7*day,b.id,u.id);action='grant';
    }else if(b.op==='revoke'){
      s=st(`DELETE FROM grants WHERE user_id=? AND redeemed IS NULL AND ${actor}`,b.id,u.id);action='revoke-grant';
    }else if(b.op==='role'){
      need(['Genome','Synapse','Neuron'].includes(b.role),'等级无效。');
      s=st(`UPDATE users SET role=? WHERE id=? AND ${actor} AND (role<>'Genome' OR ?='Genome' OR (SELECT COUNT(*) FROM users WHERE role='Genome')>1)`,b.role,b.id,u.id,b.role);action='role:'+b.role;
    }else fail(400,'管理操作无效。');
    const out=await batch(s,st('INSERT INTO audit(actor,target,action,created) SELECT ?,?,?,? WHERE changes()=1',u.id,b.id,action,stamp),...(b.op==='role'?[st('DELETE FROM grants WHERE user_id=? AND changes()=1',b.id)]:[]));
    if(!changes(out[0]))fail(409,'无可用名额、当前账号不可发放，或不能降级最后一位 Genome。');return response({});
  }
  const access="(b.owner=? OR b.state='public') AND b.state<>'deleted'";
  async function getBank(id){const bank=await one(`SELECT b.*, uploader.name AS uploader_name FROM banks b JOIN users uploader ON uploader.id=b.owner WHERE b.id=? AND ${access}`,id,u.id);if(!bank)fail(404,'题库不存在或不可访问。');return bank;}
  async function getQuestion(bank,qid){
    const d=parse(bank.document), base=d.entries.find(x=>x.id===qid);if(!base)fail(404,'题目不存在。');
    const mine=await one('SELECT patch FROM personal_patches WHERE user_id=? AND bank_id=? AND qid=?',u.id,bank.id,qid);
    const pub=await one('SELECT patch,reason FROM public_patches WHERE bank_id=? AND qid=?',bank.id,qid);
    const personal=mine?parse(mine.patch):null, shared=pub?parse(pub.patch):null;
    return {base,shared,personal,reason:pub?.reason||'',source:base.refs.flatMap(r=>r.loc.map(l=>`${d.sources[r.s].name} · ${l}`)),q:{...base,...shared,...personal}};
  }
  if(p==='/api/banks'&&m==='GET'){
    const rows=await all(`SELECT b.id,b.slug,b.title,b.question_count,b.state,b.description,b.owner=? AS mine,uploader.name AS uploader_name,
      (SELECT json_group_array(DISTINCT json_extract(entry.value,'$.tag')) FROM json_each(b.document,'$.entries') entry WHERE json_extract(entry.value,'$.tag')<>'') AS tags
      FROM banks b JOIN users uploader ON uploader.id=b.owner WHERE ${access} ORDER BY b.title`,u.id,u.id);
    return response({banks:rows.map(b=>({...b,tags:parse(b.tags)}))});
  }
  if(p==='/api/banks'&&m==='POST'){
    await limit('upload',u.id,40);const id=random(12), d={...bankDoc(b),id};
    if(new TextEncoder().encode(json(d)).length>700000)fail(413,'规范化后的题库过大。');
    const res=await run("INSERT OR IGNORE INTO banks VALUES(?,?,?,?,?,?,'private','',?)",id,u.id,id,d.title,d.entries.length,json(d),now());
    if(!changes(res))fail(409,'未能生成题库编号，请重新上传。');return response({id},201);
  }
  let match=p.match(/^\/api\/banks\/([a-f0-9]{24})(?:\/(publish|withdraw|questions))?$/);
  if(match){
    const [,id,action]=match, bank=await getBank(id);
    if(m==='GET'&&action==='questions'){const d=parse(bank.document);return response({title:bank.title,uploader_name:bank.uploader_name,intro:bank.owner===u.id?d.intro:bank.description,questions:d.entries.map(({id,q,tag,type})=>({id,q,tag,type}))});}
    if((m==='POST'&&['publish','withdraw'].includes(action))||(m==='DELETE'&&!action)){
      const del=m==='DELETE', publish=action==='publish';
      const allowed=bank.owner===u.id&&(staff(u)||del&&bank.state==='private')||del&&bank.state==='public'&&u.role==='Genome';
      if(!allowed)fail(403,'无权管理此题库。');
      const state=del?'deleted':publish?'public':'private', desc=publish?text(b.description,800,'公开简介',false):'';
      const announce=publish||bank.state==='public', n=now();
      const permission=`EXISTS(SELECT 1 FROM users x WHERE x.id=? AND ((banks.owner=x.id AND (x.role<>'Neuron' OR (?=1 AND banks.state='private'))) OR (?=1 AND banks.state='public' AND x.role='Genome')))`;
      const result=await batch(st(`UPDATE banks SET state=?,description=?,document=CASE WHEN ?=1 THEN '{}' ELSE document END WHERE id=? AND state=? AND ${permission}`,state,desc,+del,id,bank.state,u.id,+del,+del),...(announce?[st('INSERT INTO events(label,detail,created,actor,bank_id) SELECT ?,?,?,?,? WHERE changes()=1',`${publish?(bank.state==='public'?'更新公开题库':'公开题库'):del?'删除公开题库':'撤回公开题库'}：${bank.title}`,desc,n,u.id,id)]:[]));
      if(!changes(result[0]))fail(409,'题库状态或你的权限已变更。'); return response({});
    }
  }
  match=p.match(/^\/api\/questions\/([a-f0-9]{24})\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})(?:\/(public|favorite))?$/);
  if(match){
    const [,id,qid,op]=match, bank=await getBank(id), q=await getQuestion(bank,qid);
    if(m==='GET'&&!op)return response(q);
    if(m==='POST'&&op==='favorite'){
      need(typeof b.value==='boolean','收藏值无效。');
      if(b.value)await run('INSERT OR IGNORE INTO favorites VALUES(?,?,?)',u.id,id,qid);else await run('DELETE FROM favorites WHERE user_id=? AND bank_id=? AND qid=?',u.id,id,qid);
      return response({});
    }
    if(m==='DELETE'&&!op){await run('DELETE FROM personal_patches WHERE user_id=? AND bank_id=? AND qid=?',u.id,id,qid);return response({});}
    if(m==='POST'&&!op){const patch=patchDoc(q.base,b.patch);await run('INSERT INTO personal_patches VALUES(?,?,?,?) ON CONFLICT(user_id,bank_id,qid) DO UPDATE SET patch=excluded.patch',u.id,id,qid,json(patch));return response({});}
    if((m==='POST'||m==='DELETE')&&op==='public'){
      if(!staff(u)||bank.state!=='public')fail(403,'只有 Synapse 或 Genome 可发布公开题库的勘误。');
      const guard="EXISTS(SELECT 1 FROM banks JOIN users ON users.id=? WHERE banks.id=? AND banks.state='public' AND users.role<>'Neuron')";
      const reason=m==='POST'?text(b.reason,800,'公开勘误理由',false):'';
      const s=m==='POST'?st(`INSERT INTO public_patches SELECT ?,?,?,?,? WHERE ${guard} ON CONFLICT(bank_id,qid) DO UPDATE SET patch=CASE WHEN public_patches.by_user=excluded.by_user THEN json_patch(public_patches.patch,excluded.patch) ELSE excluded.patch END,reason=excluded.reason,by_user=excluded.by_user`,id,qid,json(patchDoc(q.base,b.patch)),reason,u.id,u.id,id):st(`DELETE FROM public_patches WHERE bank_id=? AND qid=? AND (by_user=? OR EXISTS(SELECT 1 FROM users WHERE id=? AND role='Genome')) AND ${guard}`,id,qid,u.id,u.id,u.id,id);
      const result=await batch(s,st('INSERT INTO events(label,detail,created,actor,bank_id) SELECT ?,?,?,?,? WHERE changes()=1',`${m==='POST'?'公开勘误':'撤回公开勘误'}：${bank.title} · ${qid}`,reason,now(),u.id,id));
      if(!changes(result[0]))fail(403,'务必确认当前拥有操作权限。');return response({});
    }
  }
  if(p==='/api/stats'&&m==='GET'){
    const collection=async kind=>all(`SELECT c.bank_id,c.qid,b.title FROM ${kind} c JOIN banks b ON b.id=c.bank_id WHERE c.user_id=? AND ${access} ORDER BY b.title,c.qid LIMIT 200`,u.id,u.id);
    return response({total:await one('SELECT count(*) AS n,COALESCE(sum(correct),0) AS correct FROM attempts WHERE user_id=?',u.id),history:(await all('SELECT a.*,b.title FROM attempts a JOIN banks b ON b.id=a.bank_id WHERE a.user_id=? ORDER BY a.created DESC LIMIT 100',u.id)).map(a=>({...a,selected:parse(a.selected),answer:parse(a.answer)})),mistakes:await collection('mistakes'),favorites:await collection('favorites')});
  }
  if(isRound){
    const stmt=(...args)=>{const query=st(...args);return {query,first:()=>track(()=>query.first()),all:()=>track(()=>query.all())};};
    const reply=await handleRound({p,m,b,u,access,st:stmt,one:(...args)=>stmt(...args).first(),batch:(...xs)=>track(()=>batch(...xs.map(x=>x.query))),random,now,response,ID});
    reply.headers.set('Server-Timing','d1;dur='+dbMs.toFixed(1)+';desc="'+dbCalls+' round trips"');
    return reply;
  }
  fail(404,'找不到此操作。');
}
export default {async fetch(req,env){
  try{
    if(new URL(req.url).pathname.startsWith('/api/'))return await api(req,env);
    const asset=await env.ASSETS.fetch(req), headers=new Headers(asset.headers);for(const [k,v] of Object.entries(secure))headers.set(k,v);
    headers.set('X-Robots-Tag','noindex, nofollow');return new Response(asset.body,{status:asset.status,headers});
  }catch(e){if(e instanceof Problem)return response({error:e.message},e.code);console.error(e?.name||'Error');return response({error:'服务暂不可用，请稍后再试。'},500);}
}};