export class Problem extends Error { constructor(code,message){super(message);this.code=code;} }
export const fail=(c,m)=>{throw new Problem(c,m);};
export const need=(check,msg)=>{if(!check) fail(400,msg);};
export const plain=x=>x!==null && typeof x==='object' && !Array.isArray(x);
export const text=(v,n,label,required=true)=>{
  if(v===undefined && !required) return '';
  need(typeof v==='string' && v.length<=n,`${label}须为不超过 ${n} 字的文本。`);
  const s=v.trim(); need(!required||s,`请填写${label}。`); return s;
};
const key=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export function realName(v) {
  const name=text(v,50,'真实姓名').normalize('NFC').replace(/[\p{Zs}]+/gu,' ');
  need(/^[\p{L}][\p{L}\p{M}]*(?:[ ·・.'’\-][\p{L}][\p{L}\p{M}]*)*\.?$/u.test(name) && (name.match(/\p{L}/gu)||[]).length>=2,'姓名请填写 2–50 字的真实姓名，可使用常见姓名分隔符。');
  return name;
}
export function choice(q,v){
  const a=typeof v==='string'?[v]:v;
  need(Array.isArray(a)&&a.length>0&&a.length<=q.options.length&&new Set(a).size===a.length&&a.every(x=>q.options.some(o=>o.i===x)), '答案必须使用有效且不重复的选项 ID。');
  need(q.type==='multiple'||a.length===1,'单选或判断题只能选择一个答案。'); return a;
}
export function bankDoc(d){
  need(plain(d),'题库文件须为 JSON 对象。');
  need(Array.isArray(d.entries)&&d.entries.length>0&&d.entries.length<=500,'每个题库须有 1–500 题。');
  need(d.sources===undefined||plain(d.sources),'sources 须为对象。');
  const sources=Object.create(null), ids=new Set();
  need(Object.keys(d.sources||{}).length<=100,'来源不能超过 100 项。');
  for(const [k,s] of Object.entries(d.sources||{})){need(key.test(k)&&plain(s),'来源标识无效。');sources[k]={name:text(s.name,160,'来源名称'),summary:text(s.summary,500,'来源说明',false)};}
  const entries=d.entries.map((x,i)=>{
    const at=`第 ${i+1} 题`;
    need(plain(x)&&typeof x.id==='string'&&key.test(x.id)&&!ids.has(x.id),`${at} ID 无效或重复。`); ids.add(x.id);
    need(x.figure===undefined,`${at} 包含图片；当前上传仅支持纯文本题。`);
    const type=x.type||'single'; need(['single','multiple','boolean'].includes(type),`${at}题型无效。`);
    need(Array.isArray(x.options)&&x.options.length>=(2)&&x.options.length<=(type==='boolean'?2:8),`${at}选项数量无效。`);
    const keys=new Set();
    const options=x.options.map(o=>{need(plain(o)&&typeof o.i==='string'&&key.test(o.i)&&!keys.has(o.i),`${at}选项 ID 无效或重复。`);need(o.figure===undefined,`${at}包含图片选项；当前仅支持纯文本。`);keys.add(o.i);return {i:o.i,t:text(o.t,600,`${at}选项`)};});
    const a=choice({type,options},x.a); if(type==='multiple') need(a.length>=2,`${at}多选题至少要有两个正确项。`);
    const kind=x.kind||'original'; need(['original','recalled','adapted'].includes(kind),`${at}来源类型无效。`);
    const q={id:x.id,type,q:text(x.q,2000,`${at}题干`),tag:text(x.tag,60,'分类',false)||'未分类',kind,options,a,fixed:type==='boolean'||x.fixed===true,why:text(x.why,2000,'解析',false),note:text(x.note,1000,'校勘说明',kind!=='original'),refs:[]};
    need(x.refs===undefined||Array.isArray(x.refs)&&x.refs.length<=12,`${at}出处无效。`);
    for(const r of x.refs||[]){need(plain(r)&&Object.hasOwn(sources,r.s)&&Array.isArray(r.loc)&&r.loc.length>0&&r.loc.length<=10,`${at}出处未声明或缺少定位。`); q.refs.push({s:r.s,loc:r.loc.map(l=>text(l,140,'出处定位'))});}
    return q;
  });
  return {title:text(d.title,100,'题库名称'),intro:text(d.intro,800,'个人题库简介',false),sources,entries};
}
export function patchDoc(q,p){
  need(plain(p),'勘误格式无效。'); const out={};
  for(const [k,v] of Object.entries(p)){
    if(k==='a'){out.a=choice(q,v);if(q.type==='multiple')need(out.a.length>=2,'多选题至少要有两个正确项。');}
    else if(k==='q')out.q=text(v,2000,'题干');
    else if(k==='why')out.why=text(v,2000,'解析',false);
    else if(k==='options'){
      need(Array.isArray(v)&&v.length===q.options.length,'勘误须保留全部原选项 ID。');
      out.options=q.options.map((o,i)=>{need(v[i]?.i===o.i,'勘误须保留原选项 ID 和输入顺序。');return {i:o.i,t:text(v[i].t,600,'选项')};});
    } else fail(400,'不支持此勘误字段。');
  }
  need(Object.keys(out).length,'至少填写一处勘误。');return out;
}
export const shuffle=xs=>{const a=[...xs];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
export const same=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));

