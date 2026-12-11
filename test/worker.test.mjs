import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../src/worker.mjs';
const fixture=JSON.parse(readFileSync(new URL('../examples/sample.json',import.meta.url)));
const schema=['0001_init','0002_account_controls'].map(x=>readFileSync(new URL('../migrations/'+x+'.sql',import.meta.url),'utf8')).join(' ');
const origin='https://quiz.test', secret='integration-fixture-not-a-production-secret';
function setup({open=true}={}){
  const db=new DatabaseSync(':memory:');db.exec(schema);if(open)db.exec("UPDATE site_settings SET registration_open=1");
  let calls=0;
  const DB={prepare(sql){return {bind(...v){
    const p=db.prepare(sql);
    const exec=()=>p.columns().length?{results:p.all(...v),meta:{}}:{results:[],meta:{changes:Number(p.run(...v).changes)}};
    return {exec,async first(){calls++;return p.get(...v)||null;},async all(){calls++;return exec();},run(){calls++;return exec();}};
  }};},async batch(xs){calls++;db.exec('BEGIN');try{const out=xs.map(x=>x.exec());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
  const env={DB,GENOME_BOOTSTRAP:secret};
  async function request(path,{method='GET',actor,data,status=200,cross=false}={}){
    const before=calls;
    const res=await worker.fetch(new Request(`${origin}/api${path}`,{method,headers:{origin:cross?'https://elsewhere.test':origin,...(data===undefined?{}:{'Content-Type':'application/json'}),...(actor?{'Cookie':actor.cookie}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env), v=await res.json();
    assert.equal(res.status,status,`${method} ${path}: ${JSON.stringify(v)}`);
    if(status===200&&/^\/round(?:\/(?:answer|next))?$/.test(path)){
      const measured=calls-before, expected=method==='GET'?2:path==='/round/answer'&&measured===2?2:3;
      assert.equal(measured,expected);
      assert.match(res.headers.get('server-timing'),new RegExp('^d1;dur=[0-9]+[.][0-9];desc="'+measured+' round trips"$'));
    }
    return {...v,cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const post=(path,actor,data,status)=>request(path,{method:'POST',actor,data,status});
  const del=(path,actor,status)=>request(path,{method:'DELETE',actor,status});
  const get=(path,actor,status)=>request(path,{actor,status});
  const password='test-fixture-password';
  const register=(name,key)=>post('/register',null,{name,setup:key,password},201);
  return {db,env,register,request,post,get,del,password};
}
test('真实姓名、独立身份、静默名额、撤回/过期和服务端权限',async()=>{
  const {db,register,request,post,get,password}=setup();
  await post('/register',null,{name:'学生007'},400);
  const g=await register('管理老师',secret), a=await register('李小明'), b=await register('李小明');
  assert.notEqual(a.user.id,b.user.id);
  await post('/register',null,{name:'他人账号',setup:secret},409);
  await post('/register',null,{name:'他人账号',setup:'incorrect'},409);
  await post('/login',null,{name:'李小华',password,accountId:a.user.id},401);
  await post('/login',null,{name:'李小明',password},409); const signed=await post('/login',null,{name:'李小明',password,accountId:a.user.id});assert.equal(signed.user.id,a.user.id);
  await get('/admin',a,403);
  const list=(await get('/admin?q='+encodeURIComponent('李小明'),g)).users;assert.deepEqual(new Set(list.map(x=>x.id)),new Set([a.user.id,b.user.id]));
  await post('/admin',a,{op:'role',id:a.user.id,role:'Synapse'},403);
  await request('/admin',{method:'POST',actor:g,data:{op:'grant',id:a.user.id},status:403,cross:true});
  await post('/threshold',a,{answer:'-55'},403);
  await post('/admin',g,{op:'grant',id:a.user.id});
  const who=await get('/me',a);assert.deepEqual(Object.keys(who.user).sort(),['id','name','role']);assert.equal(who.user.role,'Neuron');
  assert.deepEqual((await get('/notices',a)).events,[]);
  await post('/threshold',b,{answer:'-55'},403);
  await post('/threshold',a,{answer:'wrong'},403);
  await post('/admin',g,{op:'revoke',id:a.user.id});await post('/threshold',a,{answer:'-55'},403);
  await post('/admin',g,{op:'grant',id:a.user.id});db.prepare('UPDATE grants SET expires=0 WHERE user_id=?').run(a.user.id);await post('/threshold',a,{answer:'-55'},403);
  await post('/admin',g,{op:'grant',id:a.user.id});assert.equal((await post('/threshold',a,{answer:'-55'})).user.role,'Synapse');
  await post('/threshold',a,{answer:'-55'},403);assert.equal((await get('/me',a)).user.role,'Synapse');
  await post('/admin',g,{op:'role',id:g.user.id,role:'Neuron'},409);
  await post('/admin',g,{op:'role',id:b.user.id,role:'Synapse'});assert.equal((await get('/me',b)).user.role,'Synapse');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events').get().n,0);
  await post('/logout',a,{});assert.equal((await get('/me',a)).user,null);
});
test('多题库权限、个人勘误优先、公告、云端判分和错题',async()=>{
  const {register,post,get,del}=setup(), g=await register('管理老师',secret), a=await register('发布同学'), b=await register('练习同学');
  const {id}=await post('/banks',a,fixture,201);assert.equal((await get('/banks',b)).banks.length,0);
  await get(`/banks/${id}/questions`,g,404);await post(`/banks/${id}/publish`,a,{},403);
  await post('/admin',g,{op:'role',id:a.user.id,role:'Synapse'});await post(`/banks/${id}/publish`,a,{description:'测试简介'});
  const other=(await post('/banks',b,{...fixture,id:'bank-b'},201)).id;
  const copy=(await post('/banks',b,{...fixture,id:'bank-b'},201)).id;assert.notEqual(other,copy);
  const path=`/questions/${id}/q1`;
  await post(path,b,{patch:{why:'个人解析'}});
  await post(path+'/public',b,{patch:{why:'不得公开'}},403);
  await post(path+'/public',a,{patch:{why:'公开解析',q:'更新题面'},reason:'校订'});
  assert.equal((await get(path,b)).q.why,'个人解析');assert.equal((await get(path,b)).q.q,'更新题面');assert.equal((await get(path,a)).q.why,'公开解析');
  const notices=(await get('/notices',b)).events;assert.equal(notices.length,2);
  await post('/notices',b,{id:notices.at(-1).id});assert.equal((await get('/notices',b)).events.length,0);
  const start=(await post('/round',b,{mode:'normal',banks:[id,other],count:10})).round;assert.equal(start.size,6);
  let r=start;const seen=new Set(), answerFor=q=>fixture.entries.find(x=>x.id===q.id).a;
  for(let i=0;i<6;i++){
    const key=r.bank+'/'+r.question.id;assert.ok(!seen.has(key));seen.add(key);assert.equal(r.question.a,undefined);
    let answer=answerFor(r.question);if(!Array.isArray(answer))answer=[answer];const correct=i!==0;
    if(!correct)answer=[r.question.options.find(o=>!answer.includes(o.i)).i];
    r=(await post('/round/answer',b,{id:r.id,pos:i,selected:answer})).round;assert.equal(r.result.correct,correct);
    if(i===0){const resume=(await get('/round',b)).round;assert.deepEqual(r,resume);await get('/round/next',b,404);}
    r=(await post('/round/next',b,{id:r.id,pos:i})).round;
  }
  assert.equal(r.done,true); assert.equal(r.correct,5);
  const totals=await get('/stats',b);assert.equal(totals.total.n,6);assert.equal(totals.mistakes.length,1);assert.equal((await get('/stats',a)).total.n,0);
  r=(await post('/round',b,{mode:'mistakes',banks:[id,other],count:10})).round;assert.equal(r.size,1);
  await post('/round/answer',b,{id:r.id,pos:0,selected:answerFor(r.question)});assert.equal((await get('/stats',b)).mistakes.length,0);
  await post(`/banks/${id}/withdraw`,a,{});await get(path,b,404);
  await post(`/banks/${id}/publish`,a,{});await del(`/banks/${id}`,g);await get(path,b,404);
  assert.equal((await get('/stats',b)).total.n,7);assert.equal((await get('/notices',b)).events.length,3);
});

test('注册开关、限时密码、强制改密、会话失效、遗忘后无自助入口',async()=>{
  const {db,register,get,post,password}=setup({open:false});
  assert.equal((await get('/registration')).open,false);
  await post('/register',null,{name:'测试同学',password},403);
  const g=await register('管理老师',secret);
  await post('/admin',g,{op:'registration',open:true});assert.equal((await get('/registration')).open,true);
  const a=await register('测试同学');
  await post('/admin',a,{op:'registration',open:false},403);
  await post('/admin',a,{op:'reset',id:g.user.id,confirm:true},403);
  await post('/admin',g,{op:'registration',open:false});assert.equal((await get('/registration')).open,false);
  await post('/login',null,{name:a.user.name,password});
  const first=await post('/admin',g,{op:'reset',id:a.user.id,confirm:true});
  assert.match(first.temporary,/^[a-f0-9]{20}$/);assert.ok(first.expires-Date.now()<=900000);
  assert.equal((await get('/me',a)).user,null);await post('/login',null,{name:a.user.name,password:'0000'},401);
  db.prepare('UPDATE users SET reset_expires=0+1 WHERE id=?').run(a.user.id);
  await post('/login',null,{name:a.user.name,password:first.temporary},401);
  const second=await post('/admin',g,{op:'reset',id:a.user.id,confirm:true});assert.notEqual(first.temporary, second.temporary);
  const restricted=await post('/login',null,{name:a.user.name,password:second.temporary});assert.equal(restricted.user.mustChange,true);
  await get('/banks',restricted,403);await post('/login',null,{name:a.user.name,password:second.temporary},401);
  await post('/password',restricted,{password:second.temporary},400);
  const next='new-fixture-password';const changed=await post('/password',restricted,{password:next});
  assert.equal(changed.user.mustChange,undefined);await get('/banks',changed);
  assert.equal((await get('/me',restricted)).user,null);
  await post('/login',null,{name:a.user.name,password:second.temporary},401);
  await post('/login',null,{name:a.user.name,password:next});
});
test('级联删号、公开变更提示和独立账号保留',async()=>{
  const {db,register,post,get}=setup(), g=await register('班级管理',secret), a=await register('被删同学'), b=await register('正常同学');
  await post('/admin',g,{op:'role',id:a.user.id,role:'Synapse'});
  const own=(await post('/banks',a,fixture,201)).id, priv=(await post('/banks',a,fixture,201)).id, other=(await post('/banks',g,fixture,201)).id;
  assert.notEqual(own,priv); await post(`/banks/${own}/publish`,a,{});await post(`/banks/${other}/publish`,g,{});
  await post(`/questions/${other}/q1/public`,a,{patch:{q:'由删除账号发布'} ,reason:'个人理由'});
  await post(`/questions/${other}/q1`,a,{patch:{q:'个人勘误'}});
  await post(`/questions/${own}/q1`,b,{patch:{q:'别人的私下勘误'}});
  await post(`/questions/${own}/q1/favorite`,b,{value:true});
  const r=(await post('/round',b,{mode:'normal',banks:[own],count:1})).round;
  await post('/round/answer',b,{id:r.id,pos:0,selected:fixture.entries.find(x=>x.id===r.question.id).a});
  await post('/admin',b,{op:'delete',id:a.user.id,confirm:true},403);
  await post('/admin',g,{op:'delete',id:a.user.id},400);
  await post('/admin',g,{op:'delete',id:a.user.id,confirm:true});
  assert.equal((await get('/me',a)).user,null);
  for(const [table,col,k] of [['users','id',a.user.id],['banks','owner',a.user.id],['public_patches','by_user',a.user.id],['personal_patches','bank_id',own],['favorites','bank_id',own],['attempts','bank_id',own],['events','actor',a.user.id]])assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${col}=?`).get(k).n,0);
  assert.equal((await get('/round',b)).round.unavailable,true);
  assert.ok((await get('/notices',b)).events.some(x=>x.label.includes('账号删除')));
  assert.equal((await get(`/questions/${other}/q1`,b)).q.q,fixture.entries[0].q);
});
test('每份题库上限 500 且网站自动分配持久编号',async()=>{
  const {register,post,get}=setup();const a=await register('测试同学');
  const data={title:'临界测试',entries:Array.from({length:500},(_,i)=>({...fixture.entries[0],refs:[],id:'q'+i}))};
  const x=(await post('/banks',a,data,201)).id,y=(await post('/banks',a,{...data,id:'invalid external value'},201)).id;
  assert.notEqual(x,y);assert.equal((await get('/banks',a)).banks.every(b=>b.question_count===500),true);
  await post('/banks',a,{...data,entries:[...data.entries,{...data.entries[0],id:'q500'}]},400);
});

test('round batching preserves access, zero-count selection, correction priority and idempotent grading',async()=>{
  const {db,register,post,get}=setup(), g=await register('练习老师',secret), student=await register('练习同学');
  assert.equal((await get('/round',student)).round,null);
  const b1=(await post('/banks',g,fixture,201)).id, b2=(await post('/banks',g,fixture,201)).id;
  const options={mode:'normal',banks:[b1,b2],count:0};
  await post(`/banks/${b1}/publish`,g,{});
  await post('/round',student,options,404);
  await post(`/banks/${b2}/publish`,g,{});
  assert.equal((await post('/round',student,options)).round.size,fixture.entries.length*2);
  await post(`/questions/${b1}/q1/public`,g,{patch:{q:'公开题干',why:'公开解析'}});
  await post(`/questions/${b1}/q1`,student,{patch:{q:'个人题干'}});
  await post(`/questions/${b1}/q1/favorite`,student,{value:true});
  let r=(await post('/round',student,{...options,mode:'favorites'})).round;
  assert.equal(r.size,1); assert.equal(r.question.q,'个人题干');assert.equal(r.favorite,true);
  assert.equal(r.result,null); assert.equal(r.question.a,undefined);
  await post('/round/next',student,{id:r.id,pos:r.pos},409);
  const data={id:r.id,pos:r.pos,selected:fixture.entries.find(x=>x.id==='q1').a};
  r=(await post('/round/answer',student,data)).round;
  assert.equal(r.result.correct,true);assert.equal(r.result.why,'公开解析');assert.equal(r.result.prompt,'个人题干');
  assert.deepEqual((await post('/round/answer',student,{...data,selected:[]})).round,r);
  assert.equal(db.prepare('SELECT count(*) AS n FROM attempts WHERE round_id=?').get(r.id).n,1);
  assert.deepEqual((await post('/round/next',student,data)).round,{done:true,size:1,answered:1,correct:1});
  await post('/round/next',student,data,409);
  r=(await post('/round',student,{...options,mode:'favorites'})).round;
  await post(`/banks/${b1}/withdraw`,g,{});
  assert.equal((await get('/round',student)).round.unavailable,true);
  await post('/round/answer',student,{id:r.id,pos:r.pos,selected:data.selected},404);
  assert.deepEqual((await post('/round/next',student,{id:r.id,pos:r.pos})).round,{done:true,size:1,answered:0,correct:0});
});

test('题库上传者取自所属账号，沿用私有和公开的可见范围',async()=>{
  const {register,post,get}=setup(), owner=await register('上传老师',secret), reader=await register('查看同学');
  const {id}=await post('/banks',owner,{...fixture,uploader_name:'伪造姓名'},201);
  const path=`/banks/${id}/questions`;
  assert.equal((await get('/banks',owner)).banks[0].uploader_name,'上传老师');
  assert.equal((await get(path,owner)).uploader_name,'上传老师');
  assert.deepEqual((await get('/banks',reader)).banks,[]);
  await get(path,reader,404);
  await post(`/banks/${id}/publish`,owner,{});
  const shared=(await get('/banks',reader)).banks[0];
  assert.equal(shared.uploader_name,'上传老师');
  assert.equal(shared.mine,0);
  assert.equal(shared.owner,undefined);
  assert.equal((await get(path,reader)).uploader_name,'上传老师');
  await post(`/banks/${id}/withdraw`,owner,{});
  assert.deepEqual((await get('/banks',reader)).banks,[]);
  await get(path,reader,404);
});

test('分类选项去重并沿用题库可见范围，练习支持指定分类或不限分类',async()=>{
  const {register,post,get}=setup(), owner=await register('分类老师',secret), reader=await register('分类同学');
  const tagged=(title,tags)=>({...fixture,title,entries:fixture.entries.map((q,i)=>({...q,tag:tags[i]}))});
  const first=(await post('/banks',owner,tagged('公开分类题库',['基础','基础','专项']),201)).id;
  const second=(await post('/banks',owner,tagged('私有分类题库',['私有分类','私有分类','私有分类']),201)).id;
  await post(`/banks/${first}/publish`,owner,{});
  const visible=(await get('/banks',reader)).banks;
  assert.deepEqual(visible.map(b=>b.id),[first]);
  assert.deepEqual([...visible[0].tags].sort(),['专项','基础']);
  assert.deepEqual((await get('/banks',owner)).banks.find(b=>b.id===second).tags,['私有分类']);
  const options={mode:'normal',banks:[first],count:0};
  const filtered=(await post('/round',reader,{...options,tag:'专项'})).round;
  assert.equal(filtered.size,1);assert.equal(filtered.question.tag,'专项');
  assert.equal((await post('/round',reader,{...options,tag:''})).round.size,3);
});
