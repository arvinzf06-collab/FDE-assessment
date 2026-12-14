'use strict';

const STORAGE_KEY = 'manufacturing-fde-workspace-v1';
const labels = {home:'评测概览',work:'作答与评阅',report:'能力报告',history:'历史与复测'};
const content = document.querySelector('#content');
const importFile = document.querySelector('#import-file');
const notice = document.querySelector('#notice');
const date = new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'});
let state = {version:1,active:null,sessions:[]};
let view = 'home';
let filter = '';
let reportProfile = null;
let messageTimer;
let storageAvailable = true;

function escapeHtml(value) {
  return String(value??'').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
}

const active = ()=>state.sessions.find(session=>session.id===state.active);
const formatScore = value=>value===null ? '—' : Number(value.toFixed(2)).toString();
const has = (object,key)=>Object.hasOwn(object,key);

function notify(message) {
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(()=>{notice.hidden=true;},4600);
}

function save() {
  const label = document.querySelector('#save-state');
  try {
    localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
    storageAvailable = true;
    label.textContent = '● 已保存到本机';
  } catch {
    storageAvailable = false;
    label.textContent = '本地保存失败，请导出记录';
  }
}

function status(answer,question) {
  if (!answer?.text.trim()) return ['未作答','',''];
  if (question.type==='I') return ['访谈已记录','good','reviewed'];
  const score = responseScore(answer);
  if (score===null) return ['待评阅','wait','answered'];
  return ['已评阅 · '+score+' 分','good','reviewed'];
}

function pageHeading(title,detail) {
  return '<header class="page-head"><h1 tabindex="-1">'+title+'</h1><p>'+detail+'</p></header>';
}

function tag(label,kind='') {
  return '<span class="tag '+kind+'">'+label+'</span>';
}

function button(label,action,kind='secondary') {
  return '<button type="button" class="'+kind+'" data-action="'+action+'">'+label+'</button>';
}

function choices(items,name,selected) {
  return '<div class="choices">'+Object.entries(items).map(([key,item])=>[
    '<label class="choice"><strong><input type="radio" name="'+name+'" value="'+key+'" '+(key===selected?'checked':'')+'>'+item.name+'</strong>',
    '<small>'+item.description+'</small></label>'
  ].join('')).join('')+'</div>';
}

function home() {
  const session = active();
  const resumed = session ? evaluate(session) : null;
  return `
    <header class="hero"><div><h1 tabindex="-1">制造业 FDE 能力评测</h1><p>从现场问题、工程实操到项目交付，用证据定位能力差距。</p></div>${tag('个人评测')}</header>
    <div class="stats">
      <div class="stat"><strong>3</strong><span>岗位方向</span></div>
      <div class="stat"><strong>12</strong><span>能力维度</span></div>
      <div class="stat"><strong>${questions.length}</strong><span>题库题目</span></div>
    </div>
    ${session ? `<div class="status-info between"><div><strong>${escapeHtml(session.name)} · ${modes[session.mode].name}</strong><p class="muted">已作答 ${resumed.answered}/${session.paper.length} · 已评阅 ${resumed.reviewed}/${resumed.scoreCount}</p></div>${button('继续评测','resume','primary')}</div>` : ''}
    <section class="card">
      <div class="section-head"><h2>创建评测</h2></div>
      <form id="setup">
        <label class="field-title" for="candidate">评测名称</label>
        <input id="candidate" name="candidate" type="text" class="name" maxlength="80" placeholder="例如：个人能力基线">
        <div class="field-title">目标岗位</div>${choices(profiles,'profile','quality')}
        <div class="field-title">评测模式</div>${choices(modes,'mode','quick')}
        <div class="actions start"><button class="primary" type="submit">开始评测 <span aria-hidden="true">→</span></button>${button('导入评测记录','import')}</div>
      </form>
    </section>
    <section class="card section-gap">
      <div class="section-head"><h2>评阅与实操资料</h2></div>
      <p class="muted">开放题按实际证据人工评阅。实操可使用 AI 辅助，请记录独立完成的工作和验证过程。</p>
      <div class="actions start">
        ${button('下载题库与评分依据 CSV','bank')}
        <a class="button-link" href="samples/incoming_inspections.csv" download>检验批次</a>
        <a class="button-link" href="samples/defect_details.csv" download>不良明细</a>
        <a class="button-link" href="samples/material_usage.csv" download>工单领料</a>
      </div>
    </section>`;
}

function emptyState(title, detail) {
  return pageHeading(title,detail)+'<section class="card">'+button('创建评测','home','primary')+'</section>';
}

function questionNav(session,question,result) {
  const available = session.paper.map(id=>questionById.get(id));
  const options = [['','全部维度'],...dimensions.map(d=>[d.id,d.id+' '+d.name])];
  const visible = available.filter(q=>!filter || q.dimension===filter);
  return `<aside class="card question-nav" aria-label="题目导航">
    <strong>答题进度</strong>
    <progress class="progress" id="answer-progress" max="${session.paper.length}" value="${result.answered}" aria-label="答题进度"></progress>
    <small id="progress-caption">${result.answered} / ${session.paper.length} 已作答</small>
    <label class="field-title" for="dimension-filter">能力维度</label>
    <select id="dimension-filter">${options.map(([value,label])=>'<option value="'+value+'" '+(filter===value?'selected':'')+'>'+label+'</option>').join('')}</select>
    <div class="question-list">${visible.map(q=>{
      const [caption,,dot] = status(session.answers[q.id],q);
      return `<button type="button" data-question="${q.id}" ${q.id===question.id?'aria-current="step"':''} title="${caption}"><span>${q.id} · ${typeLabels[q.type]}</span><span class="dot ${dot}" aria-label="${caption}"></span></button>`;
    }).join('')}</div>
  </aside>`;
}

function reviewEditor(answer,question,open) {
  if (question.type==='I') return '';
  const review = answer?.review;
  return `<details class="review" ${open?'open':''}>
    <summary>评阅证据</summary>
    <form id="review-form">
      <p class="muted">每满足一项证据计 25 分。允许确认所有证据均未满足。</p>
      ${question.checks.map((check,index)=>`<label class="check"><input type="checkbox" name="check-${index}" ${review?.checks[index]?'checked':''}> ${escapeHtml(check)}</label>`).join('')}
      <label class="field-title" for="review-note">评语与作答证据</label>
      <textarea id="review-note" name="note" maxlength="5000" placeholder="可记录原文、文件位置或不足之处">${escapeHtml(review?.note)}</textarea>
      <label class="check"><input type="checkbox" name="risk" ${review?.risk?'checked':''}> 标记重大风险</label>
      <label class="field-title" for="resolution">风险复核结论</label>
      <textarea id="resolution" name="resolution" maxlength="2000" placeholder="完成复核后填写依据与处理结果">${escapeHtml(review?.resolution)}</textarea>
      <div class="actions start"><button class="primary" id="review-save" type="submit" ${answer?.text.trim()?'':'disabled'}>确认评阅</button></div>
    </form>
  </details>`;
}

function work(openReview=false) {
  const session = active();
  if (!session) return emptyState('作答与评阅','创建或导入评测后开始作答。');
  const question = questionById.get(session.paper[session.index]);
  const answer = session.answers[question.id];
  const [caption,kind] = status(answer,question);
  const dimension = dimensions.find(d=>d.id===question.dimension);
  return `${pageHeading('作答与评阅',escapeHtml(session.name)+' · '+profiles[session.profile].name+' · '+modes[session.mode].name)}
    <div class="workspace">
      ${questionNav(session,question,evaluate(session))}
      <section class="card question">
        <div class="between"><span class="muted">${question.id} · ${dimension.name}</span>${tag(typeLabels[question.type])}</div>
        <h2 class="section-gap" tabindex="-1" id="question-title">${escapeHtml(question.title)}</h2>
        <p class="prompt">${escapeHtml(question.prompt)}</p>
        <details><summary>查看补充追问</summary><p>${escapeHtml(question.probe)}</p></details>
        <div id="answer-state" class="state">${tag(caption,kind)}</div>
        <label for="answer"><strong>${question.type==='P'?'实操成果与验证记录':'作答内容'}</strong></label>
        <textarea id="answer" aria-label="作答内容" maxlength="30000" placeholder="${question.type==='P'?'可粘贴代码、运行结果与证据路径。':'写下你的思路、判断依据和验证方式。'}">${escapeHtml(answer?.text)}</textarea>
        ${reviewEditor(answer,question,openReview)}
        <div class="actions">
          <button type="button" class="secondary" data-action="prev" ${session.index===0?'disabled':''}>← 上一题</button>
          ${session.index<session.paper.length-1 ? button('下一题 →','next','primary') : button('查看报告 →','report','primary')}
        </div>
      </section>
    </div>`;
}

function report() {
  const session = active();
  if (!session) return emptyState('能力报告','完成作答与评阅后查看能力表现及学习优先级。');
  const profileKey = reportProfile ?? session.profile;
  const result = evaluate(session,profileKey);
  const quick = session.mode==='quick';
  let statusLabel = '等待完成计分题评阅';
  if (result.complete) statusLabel = quick ? '基础初筛完成 · 待实操验证' : result.grade?.join(' · ') ?? '关键能力需要专项补测';
  else if (!quick && result.needsRetest) statusLabel = '已发现需要补测的关键能力 · 评阅进行中';
  if (result.risks.length) statusLabel = '重大风险待人工复核';
  const summary = `${result.reviewed} / ${result.scoreCount} 计分题已评阅`;
  const details = result.rows.map(row=>{
    const gate = row.failed ? tag('专项补测','bad') : row.pending ? tag('待验证','wait') : row.key ? tag(quick?'关键维度':'通过','good') : '—';
    const values = [row.a,row.b,row.p,row.score].map(item=>'<td>'+formatScore(item)+'</td>');
    const extra = session.mode==='full' ? [row.c,row.transfer,row.experience].map(item=>'<td>'+formatScore(item)+'</td>').join('') : '';
    return `<tr><td>${row.dimension.id} ${row.dimension.name}</td><td>${row.weight}%</td>${values.join('')}${extra}<td>${gate}</td></tr>`;
  }).join('');
  const matched = Object.entries(profiles).map(([key,profile])=>{
    const assessment = evaluate(session,key);
    const label = assessment.risks.length ? '待复核' : assessment.grade?.[0] ?? (assessment.needsRetest ? '需补测' : '待验证');
    return `<tr><td>${profile.name}</td><td>${formatScore(assessment.overall)}</td><td>${label}</td></tr>`;
  }).join('');
  return `${pageHeading('能力报告',escapeHtml(session.name)+' · '+profiles[profileKey].name+' · '+modes[session.mode].name+' · '+summary)}
    <div class="card">
      <div class="section-head"><h2>${quick?'基础初筛结果':'综合评测结果'}</h2><label class="inline-controls no-print">岗位权重<select id="report-profile">${Object.entries(profiles).map(([key,p])=>'<option value="'+key+'" '+(key===profileKey?'selected':'')+'>'+p.name+'</option>').join('')}</select></label></div>
      <div class="status-info ${result.risks.length||result.needsRetest?'warn':''}">
        <strong>${statusLabel}</strong>
        <p>${quick?'初筛参考分':'综合得分'} ${formatScore(quick?result.screen:result.overall)}<small> · 满分 100</small></p>
        ${result.risks.map(risk=>`<p><button class="plain" type="button" data-question="${risk.id}">${risk.id} 复核</button> ${escapeHtml(risk.note)}</p>`).join('')}
      </div>
      <div class="bars" aria-label="能力分布">
        ${result.rows.map(row=>`<div class="bar-row"><span>${row.dimension.id} ${row.dimension.name}</span><div class="bar-track" aria-hidden="true"><span style="width:${row.score??0}%"></span></div><strong>${formatScore(row.score)}</strong></div>`).join('')}
      </div>
      <div class="actions">${button('打印／另存为 PDF','print')}${button('导出评测记录','export')}</div>
    </div>
    <section class="card section-gap"><h2>维度成绩与关键门槛</h2><p class="muted">${quick?'初筛仅显示场景分析。完成含实操的评测才能验证关键门槛。':'场景分析 25% · 条件变化 25% · 实操 50%。关键维度须达 60 分且实操须达 50 分。'} ${session.mode==='full'?'验收、迁移、行为成绩单独展示，全部计分题评阅后解锁综合分。':''}</p>
      <div class="table-wrap section-gap"><table><thead><tr><th>能力维度</th><th>岗位权重</th><th>场景</th><th>条件</th><th>实操</th><th>维度分</th>${session.mode==='full'?'<th>验收</th><th>迁移</th><th>行为</th>':''}<th>门槛</th></tr></thead><tbody>${details}</tbody></table></div>
    </section>
    ${quick?'':`<section class="card section-gap"><h2>岗位匹配</h2><p class="muted">同一份作答按各岗位权重与关键能力要求计算。</p><div class="table-wrap section-gap"><table><thead><tr><th>岗位</th><th>综合分</th><th>阶段</th></tr></thead><tbody>${matched}</tbody></table></div></section>`}
    <section class="card section-gap"><h2>${quick?'初筛学习建议':'优先学习计划'}</h2><p class="muted">先补关键能力门槛，再按岗位权重 ×（100 − 维度得分）排序。选择靠前项目练习并安排复测。</p>
      ${result.priority.length ? '<ol class="plan">'+result.priority.map((row,index)=>`<li><div class="between"><strong>${index+1}. ${row.dimension.name}</strong>${tag(row.failed?'关键补测':'缺口 '+formatScore(row.gap),row.failed?'bad':'')}</div><p>补学 ${row.dimension.learning}</p><p>练习 ${row.dimension.task}。${escapeHtml(row.dimension.checks[0])}，并保留验证结果。</p></li>`).join('')+'</ol>' : '<p class="section-gap muted">'+(result.complete?'已评阅维度符合当前评分依据。':'完成维度评阅后生成学习任务。')+'</p>'}
    </section>`;
}

function history() {
  const session = active();
  const previous = session && state.sessions.find(item=>item.id===session.parent);
  let comparison = '';
  if (previous) {
    const baseline = evaluate(previous);
    const current = evaluate(session);
    const rows = current.rows.map((row,index)=>{
      const oldScore = baseline.rows[index].score;
      const delta = row.score===null||oldScore===null?null:row.score-oldScore;
      return `<tr><td>${row.dimension.id} ${row.dimension.name}</td><td>${formatScore(oldScore)}</td><td>${formatScore(row.score)}</td><td>${delta>0?'+':''}${formatScore(delta)}</td></tr>`;
    }).join('');
    comparison = `<section class="card section-gap"><h2>复测对比</h2><p class="muted">${escapeHtml(previous.name)} → ${escapeHtml(session.name)}${session.mode==='full'?' · 同题复测':' · 场景版本 '+(previous.variant+1)+' → '+(session.variant+1)+(session.mode==='standard'?'，实操保持一致':'')}</p><div class="table-wrap section-gap"><table><thead><tr><th>维度</th><th>上轮</th><th>本轮</th><th>差值</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  return `${pageHeading('历史与复测','保留每轮作答和评阅记录，按维度对比改善情况。')}
    <section class="card">
    <div class="section-head"><h2>评测记录</h2><div class="inline-controls">${button('导入','import')}${button('导出','export')}</div></div>
    ${state.sessions.length? [...state.sessions].reverse().map(s=>{
      const evaluation = evaluate(s);
      const score = evaluation.overall ?? evaluation.screen;
      return `<div class="history-row">
        <div><strong>${escapeHtml(s.name)}</strong> ${s.id===state.active?tag('当前'):''}<p class="muted">${profiles[s.profile].name} · ${modes[s.mode].name} · ${date.format(new Date(s.created))}</p><small>已评阅 ${evaluation.reviewed}/${evaluation.scoreCount}${score===null?'':' · '+(s.mode==='quick'?'初筛 ':'')+formatScore(score)+' 分'}</small></div>
        <div class="inline-controls"><button class="secondary" type="button" data-open="${s.id}">打开</button><button class="secondary" type="button" data-retest="${s.id}">创建复测</button></div>
      </div>`;
    }).join(''):'<p class="muted">本机暂无评测记录。</p>'}
    </section>${comparison}`;
}

function render(focus=false,openReview=false) {
  document.querySelector('#breadcrumb').textContent = labels[view];
  document.querySelectorAll('nav [data-view]').forEach(tab=>{
    if (tab.dataset.view===view) tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  });
  content.innerHTML = {home,work:()=>work(openReview),report,history}[view]();
  if (view==='work') content.querySelector('.question-list [aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest',container:'nearest'});
  if (focus) (content.querySelector('#question-title')??content.querySelector('h1'))?.focus({preventScroll:true});
}

function navigate(next,focus=true) {
  view = next;
  if (next!=='report') reportProfile = null;
  render(focus);
  window.scrollTo(0,0);
}

function createSession(name,profile,mode,parent=null) {
  const id = crypto.randomUUID?.() ?? String(crypto.getRandomValues(new Uint32Array(4)).join('-'));
  const variant = parent ? (parent.variant+1)%3 : 0;
  const session = {id,name,profile,mode,variant,parent:parent?.id??null,created:new Date().toISOString(),index:0,paper:buildPaper(mode,variant),answers:{}};
  state.sessions.push(session);
  selectSession(id);
  navigate('work');
}

function selectSession(id) {
  state.active = id;
  filter = '';
  reportProfile = null;
  save();
}

function moveTo(index,showReview=false) {
  const session = active();
  if (!session || index<0 || index>=session.paper.length) return;
  session.index = index;
  if (filter && questionById.get(session.paper[index]).dimension!==filter) filter = '';
  save();
  view = 'work';
  render(true,showReview);
  window.scrollTo(0,0);
}

function download(name, data, mime) {
  const url = URL.createObjectURL(new Blob([data],{type:mime}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function exportBank() {
  const headers = ['ID','能力维度','题型','标题','题干','追问','评分证据1','评分证据2','评分证据3','评分证据4','知识点','来源'];
  const rows = questions.map(q=>[q.id,q.dimension,typeLabels[q.type],q.title,q.prompt,q.probe,...[0,1,2,3].map(i=>q.checks[i]??''),q.learning,q.source]);
  const csv = [headers,...rows].map(row=>row.map(value=>'"'+value.replaceAll('"','""')+'"').join(',')).join('\r\n');
  download('FDE-评测题库.csv','\ufeff'+csv,'text/csv;charset=utf-8');
}

function validSession(s) {
  if (!s || typeof s!=='object' || typeof s.id!=='string' || !/^[a-z0-9-]{1,80}$/i.test(s.id)) return false;
  if (typeof s.name!=='string' || !s.name.trim() || s.name.length>120 || !has(profiles,s.profile) || !has(modes,s.mode)) return false;
  if (!Number.isFinite(Date.parse(s.created)) || !Number.isInteger(s.variant) || s.variant<0 || s.variant>2) return false;
  if (s.parent!==null && (s.parent===s.id || typeof s.parent!=='string' || !/^[a-z0-9-]{1,80}$/i.test(s.parent))) return false;
  const paper = buildPaper(s.mode,s.variant);
  if (!Array.isArray(s.paper) || s.paper.length!==paper.length || paper.some((id,i)=>s.paper[i]!==id)) return false;
  if (!Number.isInteger(s.index) || s.index<0 || s.index>=paper.length) return false;
  if (!s.answers || typeof s.answers!=='object' || Array.isArray(s.answers)) return false;
  return Object.entries(s.answers).every(([id,answer])=>{
    if (!paper.includes(id) || !answer || typeof answer.text!=='string' || answer.text.length>30000) return false;
    const review = answer.review;
    if (review===null) return true;
    return review && questionById.get(id).type!=='I' && answer.text.trim() &&
      Array.isArray(review.checks) && review.checks.length===4 && review.checks.every(check=>typeof check==='boolean') &&
      typeof review.note==='string' && review.note.length<=5000 &&
      typeof review.risk==='boolean' && (!review.risk || review.note.trim()) &&
      typeof review.resolution==='string' && review.resolution.length<=2000 && (review.risk || !review.resolution);
  });
}

function validBackup(backup) {
  return backup?.version===1 && Array.isArray(backup.sessions) &&
    backup.sessions.every(validSession) && new Set(backup.sessions.map(s=>s.id)).size===backup.sessions.length &&
    (backup.active===null || backup.sessions.some(s=>s.id===backup.active));
}

try {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    const backup = JSON.parse(stored);
    if (validBackup(backup)) state = backup;
    else notify('本地记录格式异常，可从 JSON 备份导入。');
  }
} catch {
  document.querySelector('#save-state').textContent = '无法读取本地记录';
}

importFile.addEventListener('change',async ()=>{
  const file = importFile.files[0];
  importFile.value = '';
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    if (!validBackup(backup)) throw new Error('invalid backup');
    const known = new Set(state.sessions.map(s=>s.id));
    const incoming = backup.sessions.filter(s=>!known.has(s.id));
    state.sessions.push(...incoming);
    const requested = incoming.find(s=>s.id===backup.active) ?? incoming.at(-1);
    if (requested) selectSession(requested.id);
    else save();
    navigate('history');
    const duplicates = backup.sessions.length-incoming.length;
    notify('已导入 '+incoming.length+' 份记录'+(duplicates?'，跳过 '+duplicates+' 份已有记录':'')+(storageAvailable?'':'。本机保存失败，请保留原文件。'));
  } catch {
    notify('无法导入。请选择本软件导出的有效 JSON 文件。');
  }
});

document.addEventListener('click',event=>{
  const control = event.target.closest('button');
  if (!control) return;
  const data = control.dataset;
  if (data.view) return navigate(data.view);
  if (data.question) return moveTo(active().paper.indexOf(data.question),view==='report');
  if (data.open) {
    selectSession(data.open);
    return navigate('work');
  }
  if (data.retest) {
    const parent = state.sessions.find(s=>s.id===data.retest);
    return createSession(parent.name.slice(0,80).replace(/ · 复测$/,'')+' · 复测',parent.profile,parent.mode,parent);
  }
  const actions = {
    home:()=>navigate('home'),resume:()=>navigate('work'),report:()=>navigate('report'),
    prev:()=>moveTo(active().index-1),next:()=>moveTo(active().index+1),
    import:()=>importFile.click(),print:()=>window.print(),bank:exportBank,
    export:()=>download('FDE-评测记录.json',JSON.stringify(state,null,2),'application/json')
  };
  if (has(actions,data.action)) actions[data.action]();
});

content.addEventListener('submit',event=>{
  if (event.target.id==='setup') {
    event.preventDefault();
    const data = new FormData(event.target);
    return createSession(data.get('candidate').trim() || '个人能力评测',data.get('profile'),data.get('mode'));
  }
  if (event.target.id!=='review-form') return;
  event.preventDefault();
  const session = active();
  const id = session.paper[session.index];
  const response = session.answers[id];
  if (!response?.text.trim()) return;
  const data = new FormData(event.target);
  const risk = data.has('risk');
  const note = data.get('note').trim();
  if (risk && !note) {
    notify('请在评语中记录重大风险及其依据。');
    document.querySelector('#review-note').focus();
    return;
  }
  response.review = {checks:[0,1,2,3].map(index=>data.has('check-'+index)),note,risk,resolution:risk?data.get('resolution').trim():''};
  save();
  render(false,true);
  document.querySelector('#review-save').focus({preventScroll:true});
  notify('已确认评阅 · '+responseScore(response)+' 分');
});

content.addEventListener('input',event=>{
  if (event.target.id!=='answer') return;
  const session = active();
  const id = session.paper[session.index];
  const question = questionById.get(id);
  const previous = session.answers[id];
  const text = event.target.value;
  const invalidated = Boolean(previous?.review && previous.text!==text);
  session.answers[id] = {text,review:invalidated?null:previous?.review??null};
  if (invalidated) {
    const editor = content.querySelector('.review');
    editor.outerHTML = reviewEditor(session.answers[id],question,editor.open);
    notify('作答已修改，请重新确认评分证据。');
  }
  save();
  const result = evaluate(session);
  const [caption,kind,dot] = status(session.answers[id],question);
  content.querySelector('#answer-state').innerHTML = tag(caption,kind);
  content.querySelector('#answer-progress').value = result.answered;
  content.querySelector('#progress-caption').textContent = result.answered+' / '+session.paper.length+' 已作答';
  const nav = content.querySelector('.question-list [aria-current]');
  if (nav) {
    nav.title = caption;
    nav.lastElementChild.className = 'dot '+dot;
    nav.lastElementChild.setAttribute('aria-label',caption);
  }
  const reviewSave = content.querySelector('#review-save');
  if (reviewSave) reviewSave.disabled = !text.trim();
});

content.addEventListener('change',event=>{
  if (event.target.id==='dimension-filter') {
    filter = event.target.value;
    if (filter) {
      const session = active();
      const index = session.paper.findIndex(id=>questionById.get(id).dimension===filter);
      moveTo(index);
    } else render();
  }
  if (event.target.id==='report-profile') {
    reportProfile = event.target.value;
    render();
    content.querySelector('#report-profile').focus();
  }
});

render();
