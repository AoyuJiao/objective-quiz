const $=s=>document.querySelector(s), main=$('#main'), popup=$('#popup'), nav=$('#nav');
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={home:'首页',banks:'题库',practice:'练习',mistakes:'错题',favorites:'收藏',history:'记录',notices:'通知',admin:'管理'};
const marks={home:'home',banks:'grid',practice:'play',mistakes:'reset',favorites:'star',history:'clipboard',notices:'info',admin:'lock'};
const typeName={single:'单选题',multiple:'多选题',boolean:'判断题'};
const icon=id=>`<svg class="icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const btn=(act,label,style='',data='')=>`<button type="button" class="btn ${style}" data-act="${act}" ${data}>${label}</button>`;
const attr=(id,qid)=>`data-id="${e(id)}"${qid?` data-qid="${e(qid)}"`:''}`;
const date=x=>new Date(x).toLocaleString('zh-CN');
let registration={open:false,canSetup:false}, user=null, banks=[], round=null, stats=null, page='home', authMode='register', search='', after=null, stateBusy=false, toastTimer, taps=[], correction, visibleBank, selected=new Set();
const staff=()=>user?.role==='Genome'||user?.role==='Synapse';
const brief=(title,detail,kicker='学习空间')=>`<header class="page-head"><div class="quiet-label">${kicker}</div><h1>${title}</h1><p class="minor">${detail}</p></header>`;
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3500);}
async function api(path,method='GET',data){
  $('#cloud').textContent='正在连接';
  try{const res=await fetch('/api'+path,{method,credentials:'same-origin',...(data!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const v=await res.json();if(!res.ok){if(res.status===401&&user){clear();authMode='login';await auth();}throw new Error(v.error||'连接失败。');}$('#cloud').textContent=user?'已连接云端':'云端在线';return v;}
  catch(err){$('#cloud').textContent='操作未完成';throw err;}
}
function clear(){user=null;banks=[];round=null;stats=null;correction=null;visibleBank=null;if(popup.open)popup.close();}
function show(title,body){popup.innerHTML=`<div class="pad stack"><header class="flow spaced"><h2 id="pop-title">${title}</h2>${btn('close','关闭','small ghost')}</header>${body}</div>`;if(!popup.open)popup.showModal();}
function closed(){if(popup.open)popup.close();}
function chrome(){const p=$('#profile');p.hidden=!user;$('#side').hidden=!user;if(user){p.textContent=`${user.name} · ${user.role}`;nav.innerHTML=Object.entries(labels).filter(([k])=>k!=='admin'||user.role==='Genome').map(([k,v])=>`<button type="button" class="nav-item" data-act="${k}" ${k===page?'aria-current="page"':''}>${icon(marks[k])}${v}</button>`).join('');}}
async function auth(){
  registration=await api('/registration');
  if(authMode==='register'&&!registration.open||authMode==='setup'&&!registration.canSetup)authMode='login';
  chrome();const login=authMode==='login', setup=authMode==='setup';
  main.innerHTML=`<div class="auth pad stack panel"><div class="quiet-label">CLASSROOM ACCESS</div>${brief(login?'登录练习室':setup?'初始化 Genome':'注册练习室','请填写真实姓名。系统只校验姓名格式，不核实身份。','账号')}<form id="auth" class="stack"><label class="field-label">真实姓名<input class="field" name="name" autocomplete="name" maxlength="50" required></label><label class="field-label">${login?'密码':'设置密码'}<input class="field" type="password" name="password" maxlength="128" ${login?'autocomplete="current-password"':'autocomplete="new-password" minlength="8"'} required></label>${login?'<details id="auth-id"><summary>同名账号？填写账号编号</summary><label class="field-label gap-top">账号编号<input class="field mono" name="accountId" maxlength="24" autocomplete="off" autocapitalize="none"></label></details>':'<label class="field-label">再次输入密码<input class="field" type="password" name="repeat" minlength="8" maxlength="128" autocomplete="new-password" required></label>'}${setup?'<label class="field-label">初始化密钥<input class="field" type="password" name="setup" maxlength="256" required></label>':''}<button class="btn primary">${login?'登录':'注册'}</button><p class="minor">${login?'正常登录后，此浏览器可在 30 天内自动登录。忘记密码请联系 Genome 重置。':'密码至少 8 个字符。请保管好密码；网站没有自助找回功能。'}</p></form><div class="flow">${(!login||registration.open)?btn('auth-toggle',login?'首次使用，去注册':'已有账号，去登录','small ghost'):btn('refresh-auth','刷新注册状态','small ghost')}${registration.canSetup&&!setup?btn('setup','Genome 首次配置','small ghost'):''}</div>${login&&!registration.open?'<p class="minor">当前未开放注册。</p>':''}</div>`;
}
async function enter(){chrome();if(user.mustChange){page='password';$('#side').hidden=true;$('#profile').hidden=true;passwordForm(true);return;}await go('home');await notices();}
function passwordForm(force=false){
  const form=`<form id="password" class="stack">${force?'':'<label class="field-label">当前密码<input class="field" type="password" name="current" maxlength="128" autocomplete="current-password" required></label>'}<label class="field-label">新密码<input class="field" type="password" name="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><label class="field-label">再次输入新密码<input class="field" type="password" name="repeat" minlength="8" maxlength="128" autocomplete="new-password" required></label><button class="btn primary">保存新密码</button></form>`;
  if(force){main.innerHTML=`<div class="auth panel pad stack">${brief('设置新密码','完成改密前无法访问题库或管理后台。临时会话失效后，需要请 Genome 重新重置。','账号')}${form}${btn('logout','退出登录','small ghost')}</div>`;main.focus();}
  else show('修改密码',`${form}<p class="minor">改密后，其他设备需要重新登录。</p>`);
}
function account(){show('账号',`<div class="stack"><p><strong>${e(user.name)}</strong> · <span class="lozenge">${e(user.role)}</span></p><p class="minor">账号编号（同名时可提供给 Genome 核对）</p><p class="mono">${e(user.id)}</p><div class="flow">${btn('change-password','修改密码','soft')}${btn('logout','退出此设备','danger')}</div></div>`);}
function resetDialog(out){show('临时密码已生成',`<p class="callout">仅在此处显示一次。请私聊发给该同学，必须在 <strong>${e(date(out.expires))}</strong> 前登录并改密；过期需要重新重置。</p><label class="field-label">临时密码<input id="issued-key" class="field mono" readonly value="${e(out.temporary)}"></label><div class="flow">${btn('copy-key','复制临时密码')}${btn('close','关闭','primary')}</div>`);}
async function notices(){const {events}=await api('/notices');if(!events.length)return;show('公开内容更新',`<p class="minor">这是上次确认后发生的公开题库和勘误变更。</p><div class="notice-scroll">${events.map(v=>`<article class="rowline"><strong>${e(v.label)}</strong><div class="minor">${e(date(v.created))}</div><div class="pre">${e(v.detail)}</div></article>`).join('')}</div>${btn('ack','标为已读','primary',`data-id="${events.at(-1).id}"`)}`);}
async function renderNotices(){
  const {events}=await api('/notices/history');
  const rows=events.map(v=>`<article class="rowline"><strong>${e(v.label)}</strong><div class="minor">${e(date(v.created))}</div><div class="pre">${e(v.detail)}</div></article>`).join('');
  main.innerHTML=`<div class="stack">${brief('通知','最近 100 条已读的公开题库和勘误变更。')}<section class="panel pad stack">${rows||'<p class="minor">暂时没有已读的通知。</p>'}</section></div>`;
}
function categoryOptions(ids,current=''){
  const tags=[...new Set(banks.filter(b=>ids.has(b.id)).flatMap(b=>b.tags||[]))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  return '<option value="">不限分类</option>'+tags.map(tag=>`<option value="${e(tag)}"${tag===current?' selected':''}>${e(tag)}</option>`).join('');
}
function bankFilters(mode){const refs=mode==='normal'?null:new Set(stats?.[mode]?.map(x=>x.bank_id));const vis=banks.filter(b=>!refs||refs.has(b.id));return vis.length?`<form id="round-start" class="panel pad stack"><input type="hidden" name="mode" value="${mode}"><fieldset class="choice-box stack"><legend>选择一个或多个题库</legend><div class="flow"><label class="flow"><input type="checkbox" data-select-all-banks ${vis.length===1?'checked':''}>全选题库</label><span class="minor" data-bank-count aria-live="polite">已选 ${vis.length===1?1:0} 个 · 每轮最多 20 个</span></div><div class="two-up">${vis.map(b=>`<label class="choice"><input type="checkbox" name="bank" value="${e(b.id)}" ${vis.length===1?'checked':''}><span><strong>${e(b.title)}</strong><br><small>${b.question_count} 题 · ${b.state==='public'?'公开':'私有'} · 上传者：${e(b.uploader_name||'未知')}</small></span></label>`).join('')}</div></fieldset><div class="two-up"><label class="field-label">本轮最多题数（0 = 整个题库）<input class="field" type="number" min="0" max="10000" name="count" value="0" required></label>${mode==='normal'?`<label class="field-label">分类<select class="field" name="tag">${categoryOptions(new Set(vis.length===1?[vis[0].id]:[]))}</select></label>`:''}</div>${round?.id?'<label class="flow"><input type="checkbox" name="replace" required>结束当前轮，已提交的记录仍保留</label>':''}<div><button class="btn primary">开始本轮</button></div></form>`:`<p class="panel pad minor">${mode==='normal'?'还没有可练习的题库。':'当前没有可练习的条目。'}</p>`;}
function renderHome(){main.innerHTML=`<div class="stack"><section class="hero"><div class="hero-copy"><div class="eyebrow">班级云端题库</div><h1 class="cloud-title">练一题，懂一处。</h1><p>混合多个题库，无放回随机组题。提交即判分，错题和进度可跨设备继续。</p><div class="hero-meta">${btn(round?.id?'practice':'banks',round?.id?'继续云端进度':'选择题库','primary')}${btn('practice-setup','新建练习','hero-pill glass-label')}</div></div><svg class="cloud-art" viewBox="0 0 320 260" aria-hidden="true"><circle cx="176" cy="130" r="112"/><circle cx="176" cy="130" r="83"/><circle cx="176" cy="130" r="54"/><path d="M20 130h290M176 10v240M65 66l222 128M65 194 287 66"/><circle class="dot" cx="103" cy="89" r="5"/><circle class="dot" cx="249" cy="171" r="4"/><circle class="dot" cx="176" cy="130" r="8"/></svg></section><div class="two-up"><section class="panel pad tile"><div class="quiet-label">01 / DISCOVER</div><h2>浏览题库</h2><p class="minor">可访问 ${banks.length} 个题库。上传的文件默认只有本人可见。</p><div>${btn('banks','打开题库','soft')}</div></section><section class="panel pad tile"><div class="quiet-label">02 / REVIEW</div><h2>回顾学习</h2><p class="minor">错题重练，或者查看个人收藏与答题记录。</p><div class="flow">${btn('mistakes','错题重练','soft')}${btn('history','答题记录')}</div></section></div></div>`;}
const bankGuidePrompt=`请把我提供的题目资料整理成客观题练习室可直接导入的题库，题库名称为「我的题库」。我同时提供了网站下载的 JSON 格式示例，请以它为格式标准。请直接交付文件。

1. 只整理单选、多选和判断题。保留原题干、选项和原标答，不要自行补题或猜答案。答案缺失、相互矛盾、题面看不清，或者必须看图才能作答的题，先不导入；在文件外单独列出原题号和原因，方便我核对。
2. 每道题沿用资料里的章节或主题作为分类，同一类题用相同的分类名。资料里已有解析或页码时尽量保留，不要编造出处。
3. 按示例生成 title 和 entries。每道题的 id 在本文件内唯一；选项用 i 和 t，答案 a 必须引用本题选项的 i。题型用 single、multiple、boolean；多选答案用数组，至少两个正确项；判断题用两个选项。凡是含“以上都对”“A 和 B”等依赖原选项顺序的题，设置 fixed 为 true。
4. 输出严格有效的 UTF-8 JSON。每个文件 1～500 题，且不超过 525 KB；超过就拆成多个可单独上传的文件。只导入纯文本，不要嵌入图片。输出前检查题号是否重复、答案是否对应实际选项。
5. 如果能生成附件，请直接给我可下载的 .json 文件；如果不能，请把每份完整 JSON 分别放在代码块里，方便我复制保存。题数和待核对清单另写，不要混进 JSON。`;
function showBankGuide(){
  show('制作并上传自己的题库',`<div class="bank-guide stack">
    <section class="stack">
      <h3>第一步：下载模板，准备题目</h3>
      <p>点击「下载题库示例」。把下载的模板和你的题目资料一起发给 AI。</p>
      <div><a class="action-link" href="/sample.json" download>下载题库示例</a></div>
    </section>
    <section class="stack">
      <h3>第二步：复制提示词，让 AI 生成文件</h3>
      <p>把下面整段发给 AI，把「我的题库」换成你想要的名字。</p>
      <label class="field-label">AI 提示词<textarea id="bank-guide-prompt" class="field" rows="9" readonly>${e(bankGuidePrompt)}</textarea></label>
      <div class="flow">${btn('copy-bank-guide','复制 AI 提示词','soft small')}<span class="minor" data-guide-copy-status role="status"></span></div>
      <p class="minor">建议题库取名简单直接，例如“上课ppt选择题”、“精神病学学习通章节测验与考试题”等。</p>
      <p>如果 AI 提供了下载文件，直接下载。如果它只给了代码块，把<strong>代码块里面的内容</strong>复制到记事本，选择「另存为」，文件名填 <code>我的题库.json</code>，保存类型选「所有文件」，编码选「UTF-8」。保存后确认文件名不是 <code>我的题库.json.txt</code>。</p>
    </section>
    <section class="stack">
      <h3>第三步：上传并试做</h3>
      <ol>
        <li>回到网站，打开<strong>「题库」→「上传 JSON 题库」</strong>，选择文件并提交。拆成多份的，就逐份上传。</li>
        <li>上传成功后，点<strong>「查看题目 / 勘误」</strong>，抽查题干、选项和答案是否与原资料一致。</li>
        <li>点<strong>「混合练习」</strong>，勾选刚上传的题库，试做几道，确认判分和解析是否正确。</li>
      </ol>
      <p class="callout"><strong>如果上传失败：</strong>把网站显示的完整报错和刚生成的文件一起发回 AI，告诉它：「请按网站示例修复这个报错，只修格式，不要改原题或答案，重新给我可上传的 <code>.json</code> 文件。」如果报错说是「第 N 题」，把这句也一并发过去。</p>
    </section>
    <section class="stack">
      <h3>第四步：公开题库（可选）</h3>
      <ol>
        <li>查看网页右上角，确保账户已处于 Synapse 或 Genome 权限组。Neuron 权限组请联系网站管理员提权。</li>
        <li>打开左侧<strong>「题库」</strong>，点击欲公开题库下的<strong>「公开」</strong>按钮。</li>
        <li>填写题库的简介，如“从上课的PPT中提取出的现成的选择题”，点击「确认公开」即可完成。</li>
      </ol>
    </section>
  </div>`);
}
function renderBanks(){main.innerHTML=`<div class="stack">${brief('题库','个人上传和公开题库分开管理，可在练习页合并多个题库。')}<div class="flow">${btn('upload','上传 JSON 题库','primary')}${btn('practice-setup','混合练习','soft')}${btn('bank-guide','制作教程','soft')}</div><div class="two-up">${banks.map(b=>`<article class="panel pad tile"><div class="flow"><span class="lozenge ${b.state==='public'?'':'gray'}">${b.state==='public'?'公开':'私有'}</span>${b.mine?'<span class="lozenge gold">我上传的</span>':''}<span class="minor">${b.question_count} 题</span></div><h3>${e(b.title)}</h3><p class="minor pre">上传者：${e(b.uploader_name||"未知")}</p>${b.description?`<p class="minor">${e(b.description)}</p>`:''}<div class="flow">${btn('bank-open','查看题目 / 勘误','small soft',attr(b.id))}${b.mine&&staff()?btn('publish',b.state==='public'?'修改简介':'公开','small',attr(b.id)):''}${b.mine&&staff()&&b.state==='public'?btn('withdraw','撤回','small',attr(b.id)):''}${(b.mine&&(staff()||b.state==='private'))||(user.role==='Genome'&&b.state==='public')?btn('delete-bank','删除','small danger',attr(b.id)):''}</div></article>`).join('')||'<p class="panel pad minor">还没有题库。可以打开「制作教程」，或直接上传自己的题库。</p>'}</div></div>`;}
function renderPractice(){const r=round;main.innerHTML=`<div class="stack compact">${brief('练习','单选、多选和判断题 · 本轮不重复 · 提交后即时反馈')}${r?.done?`<section class="panel pad stack"><h2>本轮完成</h2><p>答对 ${r.correct} / 已答 ${r.answered}（共 ${r.size} 题）。</p>${btn('practice-setup','再练一轮','primary')}</section>`:r?.id?`<section class="panel pad stack"><div class="flow spaced"><strong>第 ${r.pos+1} / ${r.size} 题</strong><p class="minor">已答 ${r.answered} · 答对 ${r.correct}</p></div><progress max="${r.size}" value="${r.answered}"></progress>${r.unavailable?`<p>这道题的题库已不可访问，仍可继续本轮。</p>${btn('next','跳过并继续','primary')}`:practiceQuestion(r)}</section><div>${btn('practice-setup','设置新一轮','small ghost')}</div>`:bankFilters('normal')}</div>`;}
function practiceQuestion(r){const q=r.question,x=r.result,opts=x?.options||q.options;return `<div class="flow"><span class="lozenge type-pill">${typeName[q.type]}</span><span class="minor">${e(r.title)} · ${e(q.tag)}</span><span class="grow"></span>${btn('favorite',r.favorite?'取消收藏':'收藏','small')}${btn('edit','勘误','small',attr(r.bank,q.id))}</div>${(x?.source||q.source).length?`<div class="minor pre">（${e((x?.source||q.source).join('；'))}）</div>`:''}<h2 class="q-text pre">${e(x?.prompt||q.q)}</h2><form id="answer" class="stack"><fieldset class="choice-box stack" ${x?'disabled':''}><legend>${q.type==='multiple'?'请选出所有正确选项':'请选择一个答案'}</legend>${opts.map((o,i)=>`<label class="choice ${x?.keys.includes(o.i)?'ok':x?.selected.includes(o.i)?'wrong':''}"><input type="${q.type==='multiple'?'checkbox':'radio'}" name="option" value="${e(o.i)}" ${(x?.selected||[...selected]).includes(o.i)?'checked':''}><span class="letter">${'ABCDEFGH'[i]}</span><span class="pre">${e(o.t)}</span></label>`).join('')}</fieldset>${x?`<div class="${x.correct?'mint':'status-error'}"><strong>${x.correct?'回答正确':'回答错误'} · 正确选项：${opts.map((o,i)=>x.keys.includes(o.i)?'ABCDEFGH'[i]:'').filter(Boolean).join('、')}</strong></div>${x.why?`<p class="pre">${e(x.why)}</p>`:''}${x.note?`<p class="minor pre">校勘：${e(x.note)}</p>`:''}<div>${btn('next',r.pos+1===r.size?'完成本轮':'下一题','primary')}</div>`:'<div><button class="btn primary">提交答案</button></div>'}</form>`;}
function renderStats(){const s=stats, kind=page;main.innerHTML=`<div class="stack">${brief(labels[kind],kind==='history'?'只显示自己的作答。题目更新时，旧成绩仍按作答当时的版本保存。':'可以按题库组合进行专项练习。')}${kind==='history'?`<div class="two-up"><div class="panel pad"><span class="quiet-label">累计作答</span><h2>${s.total.n}</h2></div><div class="panel pad"><span class="quiet-label">累计答对</span><h2>${s.total.correct}</h2></div></div><div class="panel pad"><h2>最近 100 条</h2>${s.history.map(a=>`<details class="rowline"><summary>${a.correct?'✓':'×'} ${e(a.title)} · ${e(a.prompt)}</summary><div class="minor">${e(date(a.created))}</div>${a.answer.options.map((o,i)=>`<div class="pre">${'ABCDEFGH'[i]} · ${e(o.t)} ${a.selected.includes(o.i)?'【你的选择】':''}${a.answer.keys.includes(o.i)?'【正确】':''}</div>`).join('')}<div class="pre">${e(a.answer.why)}</div></details>`).join('')||'<p class="minor">暂无答题记录。</p>'}</div>`:bankFilters(kind)+`<div class="panel pad"><h2>${labels[kind]}清单</h2>${s[kind].map(x=>`<div class="rowline flow spaced"><span>${e(x.title)} · ${e(x.qid)}</span>${btn('edit','查看题目','small',attr(x.bank_id,x.qid))}</div>`).join('')||'<p class="minor">暂无条目。</p>'}</div>`}</div>`;}
async function renderAdmin(cursor=''){
  const res=await api('/admin?q='+encodeURIComponent(search)+'&after='+encodeURIComponent(cursor));after=res.after;
  const rows=res.users.map(a=>{const tag=`${attr(a.id)} data-name="${e(a.name)}"`;return `<article class="rowline stack"><div class="flow"><strong>${e(a.name)}</strong><span class="lozenge">${e(a.role)}</span>${a.id===user.id?'<span class="lozenge gray">我</span>':''}</div><div class="minor mono">${e(a.id)} · 注册于 ${e(date(a.created))}</div>${a.grantExpires?`<div class="minor">已发名额，有效至 ${e(date(a.grantExpires))}</div>`:''}<div class="flow">${a.role==='Neuron'?btn('grant',a.grantExpires?'续期名额':'发放名额','small soft',attr(a.id)):''}${a.grantExpires?btn('revoke','撤销名额','small',attr(a.id)):''}${btn('role','调整等级','small',`${tag} data-role="${e(a.role)}"`)}${a.id===user.id?'':btn('reset-password','重置密码','small',tag)+btn('delete-user','删除账号','small danger',tag)}</div></article>`;}).join('');
  main.innerHTML=`<div class="stack">${brief('账号管理','同名账号请核对账号编号。发放或撤销名额不通知对方。','Genome / 管理')}<div class="panel pad flow spaced"><div><h2>新账号注册</h2><p class="minor">目前${res.registrationOpen?'开放':'关闭'}注册；不影响已有账号登录。</p></div>${btn('registration',res.registrationOpen?'关闭注册':'开放注册','small soft',`data-open="${!res.registrationOpen}"`)}</div><form id="search" class="flow tab-form"><input class="field grow" name="q" type="search" maxlength="50" placeholder="搜索真实姓名或账号编号" value="${e(search)}"><button class="btn primary">搜索</button></form><div class="panel pad"><h2>姓名列表</h2>${rows||'<p class="minor">没有匹配的账号。</p>'}<div class="flow">${cursor?btn('admin-reset','返回首批','small'):''}${after?btn('admin-more','下一批','small'):''}</div></div></div>`;
}
async function go(dest){if(user?.mustChange)return;page=dest;chrome();if(dest==='banks'||dest==='home'||dest==='practice'||dest==='practice-setup'||dest==='favorites'||dest==='mistakes')banks=(await api('/banks')).banks;if(dest==='home'||dest==='practice'||dest==='practice-setup'||dest==='favorites'||dest==='mistakes'){round=(await api('/round')).round;selected.clear();}if(dest==='home')renderHome();if(dest==='banks')renderBanks();if(dest==='practice')renderPractice();if(dest==='practice-setup')main.innerHTML=`<div class="stack">${brief('设置练习','选择题库、分类和本轮题数。')}${bankFilters('normal')}</div>`;if(['mistakes','favorites','history'].includes(dest)){stats=await api('/stats');renderStats();}if(dest==='admin')await renderAdmin();if(dest==='notices')await renderNotices();main.focus();}

async function browse(id){visibleBank=id;const v=await api(`/banks/${id}/questions`);show(e(v.title),`<p class="minor pre">上传者：${e(v.uploader_name||"未知")}</p><p class="minor pre">${e(v.intro||'选择一道题查看来源和勘误。')}</p><div class="notice-scroll">${v.questions.map(q=>`<div class="rowline flow spaced"><span class="grow pre"><span class="lozenge type-pill">${typeName[q.type]}</span>${e(q.q)}</span>${btn('edit','查看 / 勘误','small',attr(id,q.id))}</div>`).join('')}</div>`);}
const qpath=(id,qid)=>`/questions/${id}/${qid}`;
async function edit(id,qid){const v=await api(qpath(id,qid));correction={id,qid,...v};const q=v.q, pub=banks.some(b=>b.id===id&&b.state==='public')&&staff();show('题目与勘误',`<div class="stack"><p class="minor pre">${e(v.source.join('；')||'此题未提供出处。')}</p><div class="flow">${v.shared?'<span class="lozenge">有公开勘误</span>':''}${v.personal?'<span class="lozenge gold">有个人勘误（同字段优先）</span>':''}${v.reason?`<span class="minor">公开理由：${e(v.reason)}</span>`:''}</div><form id="fix" class="stack fix-form"><label class="field-label">题干<textarea class="field" name="q" maxlength="2000" required>${e(q.q)}</textarea></label>${q.options.map((o,i)=>`<label class="field-label">选项 ${'ABCDEFGH'[i]}<input class="field edit-opt" name="option_${i}" maxlength="600" required value="${e(o.t)}"></label>`).join('')}<fieldset class="choice-box"><legend>正确答案</legend><div class="flow">${q.options.map((o,i)=>`<label class="choice"><input name="answer" value="${e(o.i)}" type="${q.type==='multiple'?'checkbox':'radio'}" ${q.a.includes(o.i)?'checked':''}>${'ABCDEFGH'[i]}</label>`).join('')}</div></fieldset><label class="field-label">解析<textarea class="field" name="why" maxlength="2000">${e(q.why)}</textarea></label>${pub?'<label class="field-label">公开勘误理由（可选）<input name="reason" class="field" maxlength="800"></label>':''}<p class="minor">保存时只记录改动字段。公开时不会自动带上其他个人改动；可用下方按钮明确公开现有个人勘误。</p><div class="flow"><button class="btn primary" value="private">仅为我保存</button>${pub?'<button class="btn soft" value="public">保存并公开此勘误</button>':''}</div></form><div class="flow">${v.personal?btn('remove-fix','撤销个人勘误','small'):''}${pub&&v.personal?btn('share-fix','公开现有个人勘误','small'):''}${pub&&v.shared?btn('remove-public-fix','撤回公开勘误','small'):''}${visibleBank?btn('bank-open','返回题目列表','small',attr(visibleBank)):''}</div></div>`);}
function confirmation(title,message,act,id){show(title,`<p class="pre">${e(message)}</p>${btn(act,'确认','danger',attr(id))}`);}
async function syncAfterQuestion(){closed();if(page==='practice'){round=(await api('/round')).round;renderPractice();}else if(visibleBank){await browse(visibleBank);}else if(['favorites','mistakes'].includes(page)){stats=await api('/stats');renderStats();}}
async function action(el){const a=el.dataset.act,id=el.dataset.id,qid=el.dataset.qid;
  if(a==='close'){closed();return;}
  if(a==='auth-toggle'){authMode=authMode==='login'?'register':'login';await auth();return;}
  if(a==='refresh-auth'){authMode='register';await auth();return;}
  if(a==='setup'){authMode='setup';await auth();return;}
  if(!user)return;
  if(user.mustChange&&a!=='logout')return;
  if(a==='change-password'){passwordForm();return;}
  if(a==='account'){account();return;}
  if(a==='copy-key'){try{await navigator.clipboard.writeText($('#issued-key').value);toast('已复制，请私下保存。');}catch{$('#issued-key').select();toast('请选择并手动复制。');}return;}
  if(a==='ack'){await api('/notices','POST',{id:Number(id)});closed();await notices();if(page==='notices')await renderNotices();return;}
  if(a==='logout'){await api('/logout','POST',{});clear();authMode='login';await auth();return;}
  if(a==='home'&&el.classList.contains('brand')&&user.role==='Neuron'){
    const n=Date.now();taps=taps.filter(t=>n-t<1800);taps.push(n);if(taps.length>=5){taps=[];show('Threshold？','<form id="threshold" class="stack"><label class="field-label">回应<input type="password" class="field" name="answer" required maxlength="12" autocomplete="off"></label><button class="btn primary">确认</button></form>');return;}
    if(page==='home')return;
  }
  if(Object.hasOwn(labels,a)||a==='practice-setup'){closed();visibleBank=null;await go(a);return;}
  if(a==='bank-guide'){showBankGuide();return;}
  if(a==='copy-bank-guide'){
    const input=popup.querySelector('#bank-guide-prompt'), status=popup.querySelector('[data-guide-copy-status]');
    try{await navigator.clipboard.writeText(bankGuidePrompt);status.textContent='提示词已复制。';}
    catch{input.focus();input.select();status.textContent='已选中提示词，请手动复制。';}
    return;
  }
  if(a==='upload'){show('上传私有题库',`<form id="upload" class="stack"><p class="minor">UTF-8 JSON，最多 500 题；所选文件默认仅本人可见。</p><input type="file" class="field" name="file" accept=".json,application/json" required>${btn('bank-guide','制作教程','small ghost')}<button class="btn primary">上传题库</button></form>`);return;}
  if(a==='bank-open'){await browse(id);return;}
  if(a==='edit'){await edit(id,qid);return;}
  if(a==='publish'){const b=banks.find(x=>x.id===id);show('公开题库',`<form id="publish" class="stack"><input name="bank" type="hidden" value="${e(id)}"><p class="minor pre">所有已注册账号都能访问「${e(b.title)}」，并看到你的注册姓名。请确认可向班级分享，且题库不含不应公开的个人信息。</p><label class="field-label">公开简介（可选）<textarea class="field" name="description" maxlength="800">${e(b.description)}</textarea></label><button class="btn primary">确认公开</button></form>`);return;}
  if(a==='withdraw'){confirmation('撤回公开题库','其他账号将不再看到题库。你仍可私下使用，并可以再次公开。','do-withdraw',id);return;}
  if(a==='delete-bank'){confirmation('删除题库','此操作不可撤销。已经产生的个人答题历史不会清空。','do-delete-bank',id);return;}
  if(a==='do-withdraw'||a==='do-delete-bank'){if(a==='do-withdraw')await api(`/banks/${id}/withdraw`,'POST',{});else await api(`/banks/${id}`,'DELETE');closed();await go('banks');toast(a==='do-withdraw'?'已撤回。':'已删除。');return;}
  if(a==='remove-fix'||a==='remove-public-fix'||a==='share-fix'){
    const x=correction,p=qpath(x.id,x.qid);
    if(a==='share-fix'){const reason=popup.querySelector('[name=reason]')?.value||'';show('公开个人勘误',`<form class="stack" id="share-fix"><p class="minor">只公开你已保存的个人改动字段，不公开你的练习记录。</p><label class="field-label">公开理由（可选）<input class="field" name="reason" maxlength="800" value="${e(reason)}"></label><button class="btn primary">确认公开</button></form>`);return;}
    await api(p+(a==='remove-public-fix'?'/public':''),'DELETE');await syncAfterQuestion();toast('已撤销勘误。');return;
  }
  if(a==='favorite'){await api(qpath(round.bank,round.question.id)+'/favorite','POST',{value:!round.favorite});round.favorite=!round.favorite;renderPractice();return;}
  if(a==='next'){round=(await api('/round/next','POST',{id:round.id,pos:round.pos})).round;selected.clear();renderPractice();main.focus();return;}
  if(a==='admin-more'||a==='admin-reset'){await renderAdmin(a==='admin-more'?after:'');return;}
  if(a==='registration'){const {open}=await api('/admin','POST',{op:'registration',open:el.dataset.open==='true'});await renderAdmin();toast(open?'已开放注册。':'已关闭注册。');return;}
  if(a==='reset-password'){confirmation('重置密码',`确定为 ${el.dataset.name}（${id}）重置密码？该用户将在所有设备退出，临时密码只可使用一次，15 分钟后过期。`,'do-reset-password',id);return;}
  if(a==='do-reset-password'){const out=await api('/admin','POST',{op:'reset',id,confirm:true});resetDialog(out);return;}
  if(a==='delete-user'){confirmation('永久删除账号',`确定删除 ${el.dataset.name}（${id}）？将同时删除其私有及公开题库、勘误、练习记录、会话和名额，不可撤销。`,'do-delete-user',id);return;}
  if(a==='do-delete-user'){await api('/admin','POST',{op:'delete',id,confirm:true});closed();await renderAdmin();toast('账号及关联数据已删除。');return;}
  if(a==='grant'||a==='revoke'){await api('/admin','POST',{op:a,id});await renderAdmin();toast(a==='grant'?'已静默发放名额。':'已撤销名额。');return;}
  if(a==='role'){show('调整等级',`<form id="role" class="stack"><input type="hidden" name="user" value="${e(id)}"><p>${e(el.dataset.name)} · <span class="mono">${e(id)}</span></p><label class="field-label">账号等级<select class="field" name="role">${['Neuron','Synapse','Genome'].map(r=>`<option ${r===el.dataset.role?'selected':''}>${r}</option>`).join('')}</select></label><p class="minor">直接调级会清除该账号未使用的名额，不生成公告。</p><button class="btn primary">确认调整</button></form>`);return;}
}
async function submit(form,submitter){const d=new FormData(form), v=k=>String(d.get(k)||'');
  if(form.id==='auth'){
    const login=authMode==='login';if(!login&&v('password')!==v('repeat'))throw new Error('两次输入的密码不同。');
    let out;try{out=await api(login?'/login':'/register','POST',{name:v('name'),password:v('password'),...(login?{accountId:v('accountId')}:authMode==='setup'?{setup:v('setup')}:{})});}
    catch(err){if(login&&String(err.message).includes('同名账号')&&$('#auth-id'))$('#auth-id').open=true;throw err;}
    user=out.user;await enter();return;
  }
  if(!user)return;
  if(form.id==='password'){
    if(v('password')!==v('repeat'))throw new Error('两次输入的密码不同。');
    const force=!!user.mustChange;user=(await api('/password','POST',{password:v('password'),current:v('current')})).user;closed();if(force)await enter();toast('已保存新密码。');return;
  }
  if(form.id==='threshold'){const out=await api('/threshold','POST',{answer:v('answer')});user=out.user;closed();chrome();toast('已成为 Synapse。');return;}
  if(form.id==='upload'){const f=d.get('file');if(!f?.size||f.size>525000)throw new Error('请选择不超过 525 KB 的 JSON 文件。');let bank;try{bank=JSON.parse(await f.text());}catch{throw new Error('无法读取 JSON，请检查文件格式。');}await api('/banks','POST',bank);closed();await go('banks');toast('题库已上传，仅本人可见。');return;}
  if(form.id==='publish'){await api(`/banks/${v('bank')}/publish`,'POST',{description:v('description')});closed();await go('banks');toast('已公开。');return;}
  if(form.id==='round-start'){const ids=d.getAll('bank');if(!ids.length)throw new Error('请至少勾选一个题库。');if(ids.length>20)throw new Error('每轮最多选择 20 个题库，请取消部分勾选。');round=(await api('/round','POST',{banks:ids,count:Number(v('count')),tag:v('tag'),mode:v('mode')})).round;page='practice';selected.clear();chrome();renderPractice();main.focus();return;}
  if(form.id==='answer'){const chosen=d.getAll('option');if(!chosen.length)throw new Error('请选择答案再提交。');round=(await api('/round/answer','POST',{id:round.id,pos:round.pos,selected:chosen})).round;renderPractice();return;}
  if(form.id==='fix'){
    const x=correction,q=x.q,a=d.getAll('answer'), pub=submitter?.value==='public', p={};
    for(const k of ['q','why'])if(v(k).trim()!==q[k])p[k]=v(k).trim();
    if(a.length!==q.a.length||a.some(y=>!q.a.includes(y)))p.a=a;
    const opts=q.options.map((o,i)=>({...o,t:v('option_'+i).trim()}));if(opts.some((o,i)=>o.t!==q.options[i].t))p.options=pub?(x.shared?.options||x.base.options).map((o,i)=>opts[i].t===q.options[i].t?o:opts[i]):opts;
    if(!Object.keys(p).length)throw new Error('未检测到改动。');
    await api(qpath(x.id,x.qid)+(pub?'/public':''),'POST',{patch:pub?p:{...x.personal,...p},reason:v('reason')});await syncAfterQuestion();toast(pub?'公开勘误已发布。':'个人勘误已保存。');return;
  }
  if(form.id==='share-fix'){const x=correction;await api(qpath(x.id,x.qid)+'/public','POST',{patch:x.personal,reason:v('reason')});await syncAfterQuestion();toast('公开勘误已发布。');return;}
  if(form.id==='search'){search=v('q').trim();await renderAdmin();return;}
  if(form.id==='role'){await api('/admin','POST',{op:'role',id:v('user'),role:v('role')});closed();if(v('user')===user.id){user=(await api('/me')).user;await go('home');}else await renderAdmin();toast('等级已调整。');return;}
}
async function task(fn){if(stateBusy)return;stateBusy=true;try{await fn();}catch(err){toast(err?.message||'操作失败。');}finally{stateBusy=false;}}
document.addEventListener('click',ev=>{const el=ev.target.closest('button[data-act]');if(el)void task(()=>action(el));});
document.addEventListener('submit',ev=>{ev.preventDefault();void task(()=>submit(ev.target,ev.submitter));});
function updateBankSelection(form, target){
  const master=form.querySelector('[data-select-all-banks]');
  const boxes=[...form.querySelectorAll('input[name=bank]')];
  if(target===master)for(const box of boxes)box.checked=master.checked;
  const ids=new Set(boxes.filter(box=>box.checked).map(box=>box.value));
  master.checked=ids.size===boxes.length;
  master.indeterminate=ids.size>0&&ids.size<boxes.length;
  form.querySelector('[data-bank-count]').textContent=`已选 ${ids.size} 个 · ${ids.size>20?'超过每轮上限，请取消部分勾选':'每轮最多 20 个'}`;
  const select=form.querySelector('select[name=tag]');
  if(select)select.innerHTML=categoryOptions(ids,select.value);
}
main.addEventListener('change',ev=>{
  const target=ev.target;
  if(target.name==='option')selected=new Set(new FormData($('#answer')).getAll('option'));
  if(target.form?.id==='round-start'&&(target.name==='bank'||target.hasAttribute('data-select-all-banks')))updateBankSelection(target.form,target);
});
void task(async()=>{try{user=(await api('/me')).user;if(!user){await auth();return;}await enter();}catch(err){if(!user&&main.textContent.includes('正在连接')){try{await auth();}catch{main.textContent='暂时无法连接练习室，请刷新后重试。';}}throw err;}});