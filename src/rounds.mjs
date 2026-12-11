import { choice, same, shuffle, need, fail, text } from './model.mjs';

// Keep the current item small, even when a round contains thousands of entries.
const roundItem = "WITH picked AS MATERIALIZED (SELECT id,pos,size,mode,active,user_id,CASE WHEN active=1 THEN json_extract(items,'$['||pos||']') END AS item FROM rounds WHERE ";

export async function handleRound({p,m,b,u,access,st,one,batch,random,now,response,ID}) {
  const byId='id=? AND user_id=?', active='user_id=? AND active=1';
  const current=(where,...params)=>st(roundItem+where+") "+
    "SELECT r.id,r.pos,r.size,r.mode,r.active,r.item,b.id AS bank,b.title,b.document,pp.patch AS personal,sp.patch AS shared, "+
    "a.selected,a.correct AS is_correct,a.answer,f.qid IS NOT NULL AS favorite, "+
    "(SELECT count(*) FROM attempts WHERE round_id=r.id) AS answered, "+
    "(SELECT COALESCE(sum(correct),0) FROM attempts WHERE round_id=r.id) AS correct "+
    "FROM picked r LEFT JOIN banks b ON b.id=json_extract(r.item,'$.bank') AND "+access+" "+
    "LEFT JOIN attempts a ON a.round_id=r.id AND a.seq=r.pos "+
    "LEFT JOIN personal_patches pp ON pp.user_id=r.user_id AND pp.bank_id=b.id AND pp.qid=json_extract(r.item,'$.qid') "+
    "LEFT JOIN public_patches sp ON sp.bank_id=b.id AND sp.qid=json_extract(r.item,'$.qid') "+
    "LEFT JOIN favorites f ON f.user_id=r.user_id AND f.bank_id=b.id AND f.qid=json_extract(r.item,'$.qid')",...params,u.id);
  const decode=JSON.parse, encode=JSON.stringify;
  function question(r,item){
    const d=decode(r.document), base=d.entries.find(x=>x.id===item.qid);if(!base)fail(404,'题目不存在。');
    const q={...base,...(r.shared?decode(r.shared):null),...(r.personal?decode(r.personal):null)};
    const source=base.refs.flatMap(ref=>ref.loc.map(loc=>d.sources[ref.s].name+' · '+loc));
    return {q,source,options:item.order.map(i=>q.options.find(o=>o.i===i))};
  }
  function view(r){
    if(!r)return null;
    const {id,pos,size,mode,answered,correct}=r;
    if(!r.active)return {done:true,size,answered,correct};
    const h={id,pos,size,mode,answered,correct};
    if(!r.bank)return {...h,unavailable:true};
    const {q,source,options}=question(r,decode(r.item));
    const result=r.answer===null?null:{correct:!!r.is_correct,selected:decode(r.selected),...decode(r.answer)};
    return {...h,bank:r.bank,title:r.title,question:{id:q.id,type:q.type,tag:q.tag,q:q.q,options,source},favorite:!!r.favorite,result};
  }
  const send=row=>response({round:view(row)});
  if(p==='/api/round'&&m==='GET')return send(await current(active,u.id).first());
  if(p==='/api/round'){
    const modes=['normal','mistakes','favorites'];need(modes.includes(b.mode),'练习模式无效。');
    const ids=b.banks;need(Array.isArray(ids)&&ids.length>=1&&ids.length<=20&&ids.every(i=>typeof i==='string'&&ID.test(i))&&new Set(ids).size===ids.length,'请选择 1–20 个不同题库。');
    const max=b.count;need(Number.isInteger(max)&&max>=0&&max<=10000,'题量须为 0–10000（0 表示整个题库）。');
    const tag=text(b.tag,60,'分类',false), docs=[];
    // Use the LEFT JOIN to retain accessible banks with no matching questions.
    const collection=b.mode==='normal'?'':' AND EXISTS(SELECT 1 FROM '+b.mode+" c WHERE c.user_id=? AND c.bank_id=b.id AND c.qid=json_extract(e.value,'$.id'))";
    const rows=(await st("SELECT b.id,e.key AS ordinal,json_extract(e.value,'$.id') AS qid,json_extract(e.value,'$.fixed') AS fixed, "+
      "(SELECT json_group_array(json_extract(o.value,'$.i')) FROM json_each(e.value,'$.options') o) AS choices "+
      "FROM banks b LEFT JOIN json_each(b.document,'$.entries') e ON (?='' OR json_extract(e.value,'$.tag')=?)"+collection+
      ' WHERE b.id IN ('+ids.map(()=>'?').join(',')+') AND '+access+' ORDER BY b.id,e.key',tag,tag,...(collection?[u.id]:[]),...ids,u.id).all()).results;
    const banks=new Map();
    for(const row of rows){if(!banks.has(row.id))banks.set(row.id,[]);if(row.qid!==null)banks.get(row.id).push(row);}
    for(const id of ids){if(!banks.has(id))fail(404,'题库不存在或不可访问。');docs.push(...banks.get(id));}
    const items=(max?shuffle(docs).slice(0,max):shuffle(docs)).map(({id,qid,fixed,choices})=>({bank:id,qid,order:fixed?decode(choices):shuffle(decode(choices))}));
    need(items.length,'所选题库与模式没有可练习的题。');const id=random(12);
    const [, ,result]=await batch(st('UPDATE rounds SET active=0 WHERE user_id=? AND active=1',u.id),st('INSERT INTO rounds(id,user_id,mode,items,size,created) VALUES(?,?,?,?,?,?)',id,u.id,b.mode,encode(items),items.length,now()),current(byId,id,u.id));
    return send(result.results[0]);
  }
  const next=p.endsWith('/next');
  const r=next?await one(roundItem+active+") SELECT r.id,r.pos,b.id AS bank,a.seq IS NOT NULL AS attempted FROM picked r "+
    "LEFT JOIN banks b ON b.id=json_extract(r.item,'$.bank') AND "+access+" LEFT JOIN attempts a ON a.round_id=r.id AND a.seq=r.pos",u.id,u.id):await current(active,u.id).first();
  if(!r||r.id!==b.id||r.pos!==b.pos)fail(409,'练习进度已变化，请刷新或继续云端进度。');
  if(next){
    if(r.bank&&!r.attempted)fail(409,'请先提交本题。');
    const [res,out]=await batch(st('UPDATE rounds SET active=CASE WHEN pos+1>=size THEN 0 ELSE 1 END,pos=pos+1 WHERE id=? AND user_id=? AND pos=? AND active=1',r.id,u.id,r.pos),current(byId,r.id,u.id));
    if(!res.meta.changes)fail(409,'练习进度已变化。');
    return send(out.results[0]);
  }
  if(!r.bank)fail(404,'题库已撤回或删除。');
  if(r.answer!==null)return send(r);
  const {q,source,options}=question(r,decode(r.item)), selected=choice(q,b.selected), correct=same(q.a,selected);
  const snapshot={keys:q.a,why:q.why,note:q.note,source,prompt:q.q,options};
  const save=st('INSERT OR IGNORE INTO attempts SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rounds WHERE id=? AND pos=? AND active=1) AND EXISTS(SELECT 1 FROM banks b WHERE b.id=? AND '+access+')',r.id,r.pos,u.id,r.bank,q.id,+correct,encode(selected),encode(snapshot),q.q,now(),r.id,r.pos,r.bank,u.id);
  const mark=correct?st('DELETE FROM mistakes WHERE user_id=? AND bank_id=? AND qid=? AND changes()=1',u.id,r.bank,q.id):st('INSERT OR IGNORE INTO mistakes SELECT ?,?,? WHERE changes()=1',u.id,r.bank,q.id);
  const [,,out]=await batch(save,mark,current(byId,r.id,u.id));
  return send(out.results[0]);
}
