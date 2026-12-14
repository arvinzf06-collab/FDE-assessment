'use strict';

const profiles = {
  quality: { name:'制造业质量 AI FDE', short:'质量 AI', description:'SQE／IQC、8D 审核、QMS 数据与 AI 质量验证', weights:[8,6,14,10,11,8,4,10,10,6,7,6], gates:['D03','D05','D09','D10','D11'] },
  industrial: { name:'工业集成 FDE', short:'工业集成', description:'MES、设备联网、工业视觉与边缘部署', weights:[6,5,7,10,12,15,16,3,3,10,7,6], gates:['D05','D06','D07','D10','D11'] },
  enterprise: { name:'企业级 AI FDE', short:'企业 AI', description:'企业知识库、Agent、全栈集成与生产部署', weights:[9,7,3,8,17,8,2,14,12,8,6,6], gates:['D05','D08','D09','D10','D11'] }
};

const modes = {
  quick:{name:'基础初筛',count:12,description:'每个维度 1 道场景题 · 45–60 分钟'},
  standard:{name:'标准评测',count:36,description:'场景分析、条件变化与实操 · 支持分阶段完成'},
  full:{name:'全量评测',count:156,description:'144 道计分题与 12 道职业访谈 · 可分多次完成'}
};

const questionById = new Map(questions.map(q=>[q.id,q]));

function buildPaper(mode, variant) {
  if (mode==='full') return questions.map(q=>q.id);
  return dimensions.flatMap(d=>{
    const scenario = d.id+'-'+(variant+1);
    return mode==='quick' ? [scenario+'A'] : [scenario+'A',scenario+'B','P'+d.id.slice(1)];
  });
}

function responseScore(response) {
  if (!response?.text.trim() || !response.review) return null;
  return response.review.checks.filter(Boolean).length*25;
}

function average(values) {
  if (!values.length || values.includes(null)) return null;
  return values.reduce((sum,n)=>sum+n,0)/values.length;
}

function level(score) {
  if (score>=90) return ['L5','进一步验证复杂项目'];
  if (score>=80) return ['L4','可尝试独立负责试点'];
  if (score>=65) return ['L3','可在指导下承担项目'];
  if (score>=45) return ['L2','开展小型训练项目'];
  return ['L1','优先补齐基础能力'];
}

function evaluate(session, profileKey=session.profile) {
  const profile = profiles[profileKey];
  const paper = session.paper.map(id=>questionById.get(id));
  const scored = paper.filter(q=>q.type!=='I');
  const answered = paper.filter(q=>session.answers[q.id]?.text.trim()).length;
  const reviewed = scored.filter(q=>responseScore(session.answers[q.id])!==null).length;
  const complete = reviewed===scored.length;
  const rows = dimensions.map((dimension,index)=>{
    const group = scored.filter(q=>q.dimension===dimension.id);
    const mean = type=>average(group.filter(q=>q.type===type).map(q=>responseScore(session.answers[q.id])));
    const a = mean('A'), b = mean('B'), p = mean('P');
    const quick = session.mode==='quick';
    const score = quick ? a : [a,b,p].includes(null) ? null : a*.25+b*.25+p*.5;
    const key = profile.gates.includes(dimension.id);
    const failed = !quick && key && ((score!==null && score<60) || (p!==null && p<50));
    const pending = !quick && key && (score===null || p===null) && !failed;
    const weight = profile.weights[index];
    const gap = score===null ? null : weight/100*(100-score);
    return {dimension,score,a,b,p,c:mean('C'),transfer:mean('T'),experience:mean('E'),key,failed,pending,weight,gap};
  });
  const weighted = complete ? rows.reduce((sum,row)=>sum+row.score*row.weight,0)/100 : null;
  const risks = Object.entries(session.answers)
    .filter(([,answer])=>answer.review?.risk && !answer.review.resolution)
    .map(([id,answer])=>({id,note:answer.review.note}));
  const needsRetest = rows.some(row=>row.failed);
  const overall = session.mode==='quick' ? null : weighted;
  const screen = session.mode==='quick' ? weighted : null;
  const grade = overall!==null && !risks.length && !needsRetest ? level(overall) : null;
  const priority = rows.filter(row=>row.failed || (row.gap!==null && row.gap>0))
    .sort((a,b)=>Number(b.failed)-Number(a.failed)||(b.gap??-1)-(a.gap??-1));
  return {rows,scoreCount:scored.length,answered,reviewed,complete,overall,screen,risks,needsRetest,grade,priority};
}
