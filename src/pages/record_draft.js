(function(){
// 생기부 작성(2단계: 과목별 세특). 앱에 쌓인 관찰 기록·수행평가 + 교사 메모·특성을 근거로 문장을 만들고,
// 문장마다 근거를 붙여 보여 준 뒤 기재요령 점검을 거쳐, 교사가 확인해야 복사·저장할 수 있게 한다.
// 학생 이름·학번은 메인 프로세스에서 PC 안에서 가린 뒤 AI로 나간다.
const R=window.RecordRules;
const TRAITS={
  '학습 태도':['수업 태도 바름','성실함','집중력 좋음','꼼꼼함','끈기 있음'],
  '탐구·사고':['탐구심 강함','질문을 자주 함','논리적임','창의적임','비판적으로 생각함'],
  '표현·협력':['발표에 적극적','글로 잘 정리함','협력적임','모둠을 이끔','친구를 잘 도움'],
  '성장':['꾸준히 향상됨','오개념을 스스로 고침','자기주도적임','피드백을 잘 반영함'],
  '지원 필요':['기초 개념 보완 필요','참여 독려 필요','과제 제출 지도 필요']
};
const AREAS=[{key:'subject',label:'교과 세특'},{key:'autonomy',label:'창체 자율·자치',soon:true},{key:'club',label:'동아리',soon:true},{key:'career',label:'진로',soon:true},{key:'behavior',label:'행동특성',soon:true}];
const S={students:[],observations:[],assessments:[],reports:[],scores:{},cls:'',studentId:null,subject:'',showAll:false,
  sel:new Set(),unsel:new Set(),memo:'',traits:new Set(),target:null,style:'',result:null,finalText:'',confirmed:false,busy:false,engine:null,drafts:{},picks:{},
  classList:[],mode:'one',school:{name:'',terms:[]}};
const NO_CLASS='__none';
// 여러 명 한꺼번에: sel 고른 학생, status 학생별 진행 상태, edits 고쳐 쓰고 아직 저장 안 한 글
const B={sel:new Set(),status:{},edits:{},running:false,stop:false,jobs:[],jobNote:{},poll:null,checking:false,creating:false};

function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));}
const fmt=n=>Number(n).toLocaleString('ko-KR');
const maxChars=()=>R.AREAS.find(a=>a.key==='subject').maxChars;
const maxBytes=()=>maxChars()*3;
// 분량은 NEIS 바이트로 정한다(기본: 한도까지 채움).
const target=()=>S.target||maxBytes();
// 목표 분량에서 맞출 범위(AI 쪽 record_draft.js lengthRange와 같은 계산).
const lenRange=(t=target())=>({min:Math.round(t*0.9),max:Math.min(maxBytes(),Math.round(t*1.1))});
const keyFor=id=>`${id}|subject|${S.subject.trim()}`;
const draftKey=()=>keyFor(S.studentId);
const student=()=>S.students.find(s=>s.id===S.studentId);
const sameSubject=(a,b)=>{a=String(a||'').replace(/\s/g,'');b=String(b||'').replace(/\s/g,'');return !b||!a?false:a.includes(b)||b.includes(a);};
function level(score,max){const r=max>0?score/max:0;return r>=0.9?'매우 높음':r>=0.75?'높음':r>=0.55?'보통':'보완 필요';}

// 학생 한 명의 근거 목록. 과목이 정해져 있으면 그 과목 것만(“다른 과목도 보기”로 전체).
function evidenceFor(sid=S.studentId){
  if(!sid)return [];
  const list=[];
  S.observations.filter(o=>o.student_id===sid&&(S.showAll||!S.subject.trim()||sameSubject(o.subject,S.subject)||!o.subject)).forEach(o=>{
    list.push({ref:'ob:'+o.id,kind:'관찰'+(o.subject?` · ${o.subject}`:''),date:o.date||'',text:o.content||'',sendKind:'관찰 기록'});
  });
  S.assessments.filter(a=>S.showAll||!S.subject.trim()||sameSubject(a.subject,S.subject)).forEach(a=>{
    const sc=(S.scores[a.id]||[]).find(x=>x.student_id===sid);if(!sc)return;
    const parts=[`${a.name}${a.type?`(${a.type})`:''}`,`성취 정도: ${level(sc.score,a.max_score)}`];
    if(a.note)parts.push(`평가 내용: ${a.note}`);if(sc.note)parts.push(`교사 메모: ${sc.note}`);
    list.push({ref:'as:'+a.id,kind:'수행평가'+(a.subject?` · ${a.subject}`:''),date:a.date||'',text:parts.join(' · '),sendKind:'수행평가'});
  });
  S.reports.filter(r=>r.student_id===sid&&(S.showAll||!S.subject.trim()||sameSubject(r.subject,S.subject)||!r.subject)).forEach(r=>{
    // 교사 평가를 앞에 두고, 보고서 본문은 앞부분만 보낸다(길면 AI가 학생 문장을 베끼기 쉽다).
    const body=String(r.content||'').replace(/\s+/g,' ').trim();
    const parts=[];if(r.title)parts.push(`과제: ${r.title}`);if(r.teacher_note)parts.push(`교사 평가: ${r.teacher_note}`);
    parts.push(`보고서 내용(학생 작성): ${body.slice(0,1100)}${body.length>1100?'…':''}`);
    list.push({ref:'rp:'+r.id,kind:'보고서'+(r.subject?` · ${r.subject}`:''),date:r.date||'',text:parts.join(' · '),sendKind:'학생 보고서',report:body,noNote:!r.teacher_note});
  });
  return list.filter(e=>String(e.text).trim()).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
const isSelected=e=>!S.unsel.has(e.ref);

async function render(c){
  c.innerHTML=`<div class="page-wrap">
  <div class="page-header">
    <h1 class="page-header-title">생기부 작성</h1>
    <div class="page-header-desc">쌓아 둔 관찰 기록·수행평가를 근거로 문장을 만들고, 문장마다 근거를 붙여 보여 줍니다</div>
  </div>
  <div class="flex items-center gap-2 mb-3" style="flex-wrap:wrap">
    <div class="seg" id="rd-area">${AREAS.map(a=>`<button data-area="${a.key}" ${a.soon?'disabled title="다음 단계에서 열립니다" style="opacity:.45;cursor:not-allowed"':''}>${a.label}${a.soon?' (준비 중)':''}</button>`).join('')}</div>
    <div class="seg" id="rd-mode"><button data-mode="one">한 명씩</button><button data-mode="many">여러 명 한꺼번에</button></div>
    <div style="flex:1"></div><div id="rd-engine" style="font-size:12.5px;color:var(--text2)"></div>
  </div>
  <div class="card" style="padding:16px;display:none" id="rd-batch"></div>
  <div class="grid gap-4" id="rd-one" style="grid-template-columns:repeat(auto-fit,minmax(400px,1fr));align-items:start">
    <div class="card" style="padding:16px" id="rd-left"></div>
    <div class="card" style="padding:16px" id="rd-right"></div>
  </div>
  </div>`;
}

async function init(){
  const [students,observations,assessments,settings,engine,reports]=await Promise.all([api.getStudents(),api.getObservations({}),api.getAssessments(),api.getAllSettings(),api.recordDraftEngine(),api.getReports?api.getReports({}):[]]);
  S.students=students||[];S.observations=observations||[];S.assessments=assessments||[];S.engine=engine;S.reports=reports||[];
  const scoreLists=await Promise.all(S.assessments.map(a=>api.getAssessmentScores(a.id).catch(()=>[])));
  S.assessments.forEach((a,i)=>{S.scores[a.id]=scoreLists[i]||[];});
  S.style=String(settings.record_style_examples||'');
  try{S.drafts=JSON.parse(settings.record_drafts||'{}')||{};}catch{S.drafts={};}
  try{S.picks=JSON.parse(settings.record_draft_traits||'{}')||{};}catch{S.picks={};}
  let profile={};try{profile=await window.schoolProfile.load();}catch{}
  // 학교 정보에 등록한 수업 학급 + 학생 명단의 학급. 학급이 비어 있는 학생은 "학급 미지정"으로 모은다.
  try{S.classList=await window.schoolProfile.classes(S.students);}catch{S.classList=[...new Set(S.students.map(s=>s.class_group).filter(Boolean))];}
  S.school={name:String(settings.school_name||''),terms:String(settings.record_check_terms||'').split(',').map(x=>x.trim()).filter(Boolean)};
  if(!S.subject)S.subject=String(profile.subject||'').trim();
  if(!S.cls)S.cls=profile.homeroom&&S.students.some(s=>s.class_group===profile.homeroom)?profile.homeroom:'';
  if(!S.cls&&settings.record_draft_class&&(settings.record_draft_class===NO_CLASS||S.classList.includes(settings.record_draft_class)))S.cls=settings.record_draft_class;
  if(settings.record_draft_mode==='many')S.mode='many';
  if(!S.studentId&&classStudents()[0])S.studentId=classStudents()[0].id;
  document.querySelector('#rd-area [data-area="subject"]').classList.add('active');
  document.getElementById('rd-engine').innerHTML=engine&&engine.cloud
    ?`<span class="badge badge-accent">클라우드 AI · ${esc(engine.provider)}</span> 학생 이름·학번은 이 PC에서 가린 뒤 보냅니다`
    :'<span class="badge badge-success">로컬 AI</span> 학생 자료가 이 PC 밖으로 나가지 않습니다';
  try{B.jobs=api.recordDraftBatchList?await api.recordDraftBatchList()||[]:[];}catch{B.jobs=[];}
  document.querySelectorAll('#rd-mode [data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
  loadDraft();setMode(S.mode);
  if(B.jobs.length){checkJobs();startPoll();}
}
function setMode(m){
  S.mode=m;api.setSetting('record_draft_mode',m);
  document.querySelectorAll('#rd-mode [data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));
  document.getElementById('rd-one').style.display=m==='one'?'':'none';
  document.getElementById('rd-batch').style.display=m==='many'?'':'none';
  if(m==='one'){if(!classStudents().some(s=>s.id===S.studentId)){const f=classStudents()[0];S.studentId=f?f.id:null;}loadDraft();drawLeft();drawRight();}
  else{if(!B.running)defaultSel();drawBatch();}
}
// 처음엔 "저장 안 됐고 근거가 있는 학생"을 골라 둔다(이미 만든 학생에 요금을 다시 쓰지 않게).
function defaultSel(){B.sel=new Set(classStudents().filter(s=>!S.drafts[keyFor(s.id)]&&evCount(s.id).total&&!pendingJob(s.id)).map(s=>s.id));}
// 이 과목으로 맡겨 두고 결과를 기다리는 학생이면 그 작업
function pendingJob(id){return B.jobs.find(j=>j.subject===S.subject.trim()&&j.students.includes(id));}
const cheapOK=()=>S.engine&&S.engine.cloud&&['gemini','claude'].includes(S.engine.provider);
function setClass(c){S.cls=c;api.setSetting('record_draft_class',c);}

function classes(){return [...new Set([...S.classList,...S.students.map(s=>s.class_group)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));}
function classStudents(){return S.students.filter(s=>!S.cls||(S.cls===NO_CLASS?!s.class_group:s.class_group===S.cls)).sort((a,b)=>(a.number||0)-(b.number||0));}
function classOptions(){
  const none=S.students.filter(s=>!s.class_group).length;
  const count=c=>S.students.filter(s=>s.class_group===c).length;
  return `<option value="">전체 학급 (${S.students.length}명)</option>${classes().map(c=>`<option value="${esc(c)}" ${c===S.cls?'selected':''}>${esc(c)} (${count(c)}명)</option>`).join('')}${none&&classes().length?`<option value="${NO_CLASS}" ${S.cls===NO_CLASS?'selected':''}>학급 미지정 (${none}명)</option>`:''}`;
}
function emptyClassHint(){
  return S.cls&&!classStudents().length?`<div style="font-size:12.5px;color:var(--warning);margin:-2px 0 8px">이 학급에 등록된 학생이 없습니다. "학생 관리"에서 이 학급 명단을 올려 주세요.</div>`
    :!classes().length&&S.students.length?`<div style="font-size:12.5px;color:var(--text3);margin:-2px 0 8px">학생 명단에 학급이 없어 전체로 보입니다. "학생 관리"에서 학급을 골라 명단(CSV)을 올리면 학급별로 나뉩니다.</div>`:'';
}
function subjects(){return [...new Set([...S.observations.map(o=>o.subject),...S.assessments.map(a=>a.subject)].map(s=>String(s||'').trim()).filter(Boolean))].sort();}

function loadDraft(){
  const d=S.drafts[draftKey()];
  S.result=null;S.confirmed=!!(d&&d.confirmed);S.unsel=new Set();
  S.finalText=d?d.text:'';S.memo=d&&d.memo||'';S.traits=new Set(traitsOf(S.studentId));
}
function saveDrafts(){return api.setSetting('record_drafts',JSON.stringify(S.drafts));}
// 학생·과목별로 고른 특성. 보고서나 관찰 기록이 없는 학생도 특성만 골라 두면 문장을 만들 수 있다.
function traitsOf(id){const k=keyFor(id);return k in S.picks?S.picks[k]:(S.drafts[k]&&S.drafts[k].traits)||[];}
function setTraits(id,list){S.picks[keyFor(id)]=[...list];return api.setSetting('record_draft_traits',JSON.stringify(S.picks));}

// ── 왼쪽: 재료 ──────────────────────────────────────────
function drawLeft(){
  const left=document.getElementById('rd-left');if(!left)return;
  const studs=classStudents();
  const ev=evidenceFor();
  const stu=student();
  left.innerHTML=`
  <div class="flex gap-2 mb-2" style="flex-wrap:wrap">
    <select class="input" id="rd-cls" style="width:auto;min-width:120px">${classOptions()}</select>
    <button class="btn btn-secondary btn-sm" id="rd-prev" title="이전 학생">◀</button>
    <select class="input" id="rd-stu" style="flex:1;min-width:150px">${studs.map(s=>`<option value="${s.id}" ${s.id===S.studentId?'selected':''}>${S.drafts[`${s.id}|subject|${S.subject.trim()}`]?'✓ ':''}${esc(s.number)}번 ${esc(s.name)}</option>`).join('')||'<option>학생 명단이 비어 있습니다</option>'}</select>
    <button class="btn btn-secondary btn-sm" id="rd-next" title="다음 학생">▶</button>
  </div>
  ${emptyClassHint()}
  <div class="flex gap-2 mb-3 items-center">
    <input class="input" id="rd-subject" list="rd-subjects" placeholder="과목 (예: 수학)" value="${esc(S.subject)}" style="flex:1">
    <datalist id="rd-subjects">${subjects().map(s=>`<option value="${esc(s)}">`).join('')}</datalist>
  </div>

  <div class="flex items-center mb-1"><b style="flex:1;font-size:14px">근거 기록 <span style="color:var(--text3);font-weight:400">${ev.filter(isSelected).length}/${ev.length}개 사용</span></b>
    <label style="font-size:12.5px;color:var(--text2)"><input type="checkbox" id="rd-all" ${S.showAll?'checked':''}> 다른 과목도 보기</label></div>
  <div id="rd-ev" style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:10px;padding:4px 8px;margin-bottom:12px">
    ${ev.length?ev.map(e=>`<label style="display:flex;gap:8px;align-items:flex-start;padding:7px 2px;border-bottom:1px solid var(--border);font-size:13.5px;line-height:1.55;cursor:pointer">
      <input type="checkbox" data-ref="${esc(e.ref)}" ${isSelected(e)?'checked':''} style="margin-top:4px">
      <span><span style="color:var(--text3);font-size:12px">${esc(e.kind)}${e.date?' · '+esc(e.date):''}${e.noNote?' · <span style="color:var(--warning)">교사 메모 없음</span>':''}</span><br>${esc(e.report?e.text.slice(0,180)+(e.text.length>180?'…':''):e.text)}</span></label>`).join('')
    :`<div style="padding:12px 4px;font-size:13px;color:var(--text3);line-height:1.6">${stu?`${esc(stu.name)} 학생의 ${S.subject?esc(S.subject)+' ':''}관찰 기록·수행평가·보고서가 아직 없습니다. "관찰 기록", "수행평가", "학생 보고서"에 남겨 두면 여기에 모입니다. 아래 메모나 학생 특성만 골라도 만들 수 있습니다(특성만 고르면 특성 수만큼 짧게 씁니다).`:'학생을 골라 주세요.'}</div>`}
  </div>

  <b style="font-size:14px">수업 중 관찰 메모</b>
  <textarea class="input" id="rd-memo" style="min-height:72px;margin:6px 0 12px;font-size:13.5px" placeholder="예: 이차함수 그래프 탐구 보고서 발표, 꼭짓점 이동을 친구에게 설명함">${esc(S.memo)}</textarea>

  <div class="flex items-center mb-1"><b style="flex:1;font-size:14px">학생 특성 <span style="color:var(--text3);font-weight:400">${S.traits.size?S.traits.size+'개 선택':'누르면 반영돼요'}</span></b></div>
  <div id="rd-traits" style="margin-bottom:8px">${Object.entries(TRAITS).map(([g,list])=>`<div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:4px 0"><span style="font-size:12px;color:var(--text3);width:62px">${g}</span>${list.map(t=>chip(t,g==='지원 필요')).join('')}</div>`).join('')}
    <div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:4px 0"><span style="font-size:12px;color:var(--text3);width:62px">직접 추가</span>${[...S.traits].filter(t=>!Object.values(TRAITS).flat().includes(t)).map(t=>chip(t)).join('')}<input class="input" id="rd-trait-add" placeholder="입력 후 Enter" style="width:140px;min-height:30px;font-size:13px"></div></div>

  <div class="flex items-center gap-2" style="margin:12px 0 4px"><b style="font-size:14px;flex:1">분량</b><span id="rd-target-label" style="font-size:13px;color:var(--text2)"></span></div>
  <input type="range" id="rd-target" min="450" max="${maxBytes()}" step="30" value="${target()}" style="width:100%">

  <details style="margin-top:10px"><summary style="cursor:pointer;font-size:14px;font-weight:600">내 문체 ${S.style?'<span class="badge badge-accent">설정됨</span>':''}</summary>
    <div style="font-size:12.5px;color:var(--text3);margin:6px 0">예전에 직접 쓴 세특 2~3개를 붙여 넣으면 그 말투를 따라 씁니다. 내용은 가져오지 않습니다. 한 번 넣으면 저장됩니다.</div>
    <textarea class="input" id="rd-style" style="min-height:80px;font-size:13px">${esc(S.style)}</textarea></details>

  <div class="flex gap-2" style="margin-top:14px">
    <button class="btn btn-secondary" id="rd-preview" title="AI로 실제로 보내는 글을 미리 봅니다">보낼 내용 보기</button>
    <button class="btn btn-primary" id="rd-gen" style="flex:1" ${S.busy?'disabled':''}>${S.busy?'만드는 중…':(S.finalText?'다시 만들기':'문장 만들기')}</button>
  </div>`;
  bindLeft();updateTargetLabel();
}
function chip(t,warn){
  const on=S.traits.has(t);
  return `<button class="rd-trait" data-t="${esc(t)}" style="border:1px solid ${on?(warn?'var(--warning)':'var(--accent)'):'var(--border-md)'};background:${on?(warn?'var(--warning-l)':'var(--accent-l)'):'var(--card)'};color:${on?(warn?'var(--warning)':'var(--accent-d)'):'var(--text2)'};border-radius:99px;padding:3px 10px;font-size:12.5px;cursor:pointer">${on?'✓ ':''}${esc(t)}</button>`;
}
function updateTargetLabel(){const el=document.getElementById('rd-target-label');if(el){const g=lenRange();el.textContent=`${fmt(g.min)}~${fmt(g.max)}Byte로 맞춤 (약 ${Math.round(g.min/2.55)}~${Math.round(g.max/2.65)}자 · NEIS 최대 ${fmt(maxBytes())}Byte)`;}}
function pickStudent(id){
  if(S.busy)return;
  S.studentId=id;loadDraft();drawLeft();drawRight();
}
function bindLeft(){
  const $=id=>document.getElementById(id);
  $('rd-cls').onchange=e=>{setClass(e.target.value);const f=classStudents()[0];if(S.busy){drawLeft();return;}pickStudent(f?f.id:null);};
  $('rd-stu').onchange=e=>pickStudent(+e.target.value);
  const move=d=>{const list=classStudents();const i=list.findIndex(s=>s.id===S.studentId);const n=list[i+d];if(n)pickStudent(n.id);else toast(d>0?'마지막 학생입니다':'첫 학생입니다');};
  $('rd-prev').onclick=()=>move(-1);$('rd-next').onclick=()=>move(1);
  $('rd-subject').onchange=e=>{S.subject=e.target.value.trim();loadDraft();drawLeft();drawRight();};
  $('rd-all').onchange=e=>{S.showAll=e.target.checked;drawLeft();};
  document.querySelectorAll('#rd-ev input[data-ref]').forEach(cb=>cb.onchange=()=>{if(cb.checked)S.unsel.delete(cb.dataset.ref);else S.unsel.add(cb.dataset.ref);drawLeft();});
  $('rd-memo').oninput=e=>{S.memo=e.target.value;};
  document.querySelectorAll('.rd-trait').forEach(b=>b.onclick=()=>{const t=b.dataset.t;S.traits.has(t)?S.traits.delete(t):S.traits.add(t);setTraits(S.studentId,[...S.traits]);drawLeft();});
  $('rd-trait-add').onkeydown=e=>{if(e.key==='Enter'&&e.target.value.trim()){S.traits.add(e.target.value.trim().slice(0,30));setTraits(S.studentId,[...S.traits]);drawLeft();setTimeout(()=>document.getElementById('rd-trait-add').focus(),0);}};
  $('rd-target').oninput=e=>{S.target=+e.target.value;updateTargetLabel();};
  let t;$('rd-style').oninput=e=>{S.style=e.target.value;clearTimeout(t);t=setTimeout(()=>api.setSetting('record_style_examples',S.style),500);};
  $('rd-preview').onclick=showPreview;
  $('rd-gen').onclick=()=>generate();
}

function payload(tone){
  const ev=evidenceFor().filter(isSelected);
  return {area:'subject',subject:S.subject,evidence:ev.map(e=>({ref:e.ref,kind:e.sendKind,date:e.date,text:e.text})),memo:S.memo,traits:[...S.traits],style:S.style,targetBytes:tone==='shorter'?Math.max(450,target()-300):target(),maxChars:maxChars(),tone};
}
async function showPreview(){
  const r=await api.recordDraftPreview(payload());
  if(r.error){toast(r.error,'error');return;}
  showModal(`<div class="modal-header"><span class="modal-title">AI로 보내는 내용</span><button class="modal-close" data-close>✕</button></div>
  <div class="modal-body" style="max-height:65vh;overflow:auto">
    <p style="font-size:13px;color:var(--text2);margin:0 0 10px">${r.cloud?'학생 이름·학번·반번호·연락처는 이 PC에서 가린 뒤 아래 글만 보냅니다.':'로컬 AI로 처리하므로 이 PC 밖으로 나가지 않습니다.'}</p>
    <pre style="white-space:pre-wrap;font-size:12.5px;line-height:1.6;background:var(--bg);padding:12px;border-radius:8px">${esc(r.user)}</pre>
    <details><summary style="cursor:pointer;font-size:13px">AI에게 주는 작성 지침 보기</summary><pre style="white-space:pre-wrap;font-size:12px;line-height:1.6;background:var(--bg);padding:12px;border-radius:8px">${esc(r.system)}</pre></details>
  </div>
  <div class="modal-footer"><button class="btn btn-secondary" data-close>닫기</button></div>`);
}

async function generate(tone){
  if(S.busy||!S.studentId)return;
  const p=payload(tone);
  if(!p.evidence.length&&!p.memo.trim()&&!p.traits.length){toast('근거 기록을 고르거나 메모·특성을 넣어 주세요','error');return;}
  const forId=S.studentId,forKey=draftKey();
  S.busy=true;drawLeft();drawRight();
  try{
    const r=await api.recordDraftGenerate(p);
    if(S.studentId!==forId||draftKey()!==forKey)return; // 기다리는 사이 다른 학생으로 옮긴 경우
    if(r.error){toast(r.error,'error',4000);return;}
    if(r.lengthNote)toast(r.lengthNote,'warning',5000);
    S.result={...r,evidence:evidenceFor(),memo:S.memo};
    S.result.sentences=S.result.sentences.map(s=>({...s,copied:copiedFrom(s.text,S.result.evidence)}));
    S.finalText=r.text;S.confirmed=false;
    // 만든 문장은 바로 저장해 둔다(다시 만들면 AI 요금이 또 드니까). 확인 전이라 "확인 필요"로 남는다.
    S.drafts[forKey]={text:r.text,memo:S.memo,traits:[...S.traits],subject:S.subject,area:'subject',confirmed:false,savedAt:stamp(),savedTs:Date.now()};
    await saveDrafts();
  }catch(e){toast('만들지 못했습니다: '+e.message,'error');}
  finally{S.busy=false;drawLeft();drawRight();}
}

// 생성 문장이 학생 보고서의 문장을 거의 그대로 옮겼는지 본다(띄어쓰기를 무시하고 16자 이상 겹치면).
function copiedFrom(text,evidence){
  const norm=t=>String(t||'').replace(/[\s.,·'"“”‘’()\[\]]/g,'');
  const s=norm(text);if(s.length<16)return false;
  const reports=(evidence||[]).filter(e=>e.report).map(e=>norm(e.report));
  if(!reports.length)return false;
  for(let i=0;i+16<=s.length;i+=4){const piece=s.slice(i,i+16);if(reports.some(r=>r.includes(piece)))return true;}
  return false;
}

// ── 오른쪽: 결과 ────────────────────────────────────────
function evidenceLabel(id){
  const ref=S.result&&S.result.refs&&S.result.refs[id];
  if(!ref)return {short:id,full:''};
  if(ref==='memo')return {short:'메모',full:S.result.memo};
  if(ref.startsWith('trait:'))return {short:'특성: '+ref.slice(6),full:ref.slice(6)};
  const e=S.result.evidence.find(x=>x.ref===ref);
  return e?{short:`${e.kind.split(' · ')[0]}${e.date?' '+e.date.slice(5).replace('-','/'):''}`,full:e.text}:{short:id,full:''};
}
function drawRight(){
  const right=document.getElementById('rd-right');if(!right)return;
  const stu=student();
  if(S.busy){right.innerHTML=`<div style="padding:40px 10px;text-align:center;color:var(--text2)"><div style="font-size:15px;font-weight:600;margin-bottom:6px">문장을 만드는 중입니다…</div><div style="font-size:13px">근거만으로 쓰도록 지시했습니다. 보통 10~40초 걸립니다.</div></div>`;return;}
  if(!S.finalText&&!S.result){
    right.innerHTML=`<div style="padding:30px 6px;color:var(--text2);font-size:14px;line-height:1.8">
      <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:8px">${stu?esc(stu.number+'번 '+stu.name):'학생'} · ${esc(S.subject||'과목 미정')}</div>
      1. 왼쪽에서 근거 기록을 고르고, 메모와 특성을 더합니다.<br>2. <b>문장 만들기</b>를 누르면 문장마다 어떤 기록에서 왔는지 표시됩니다.<br>3. 기재요령 점검 결과를 보고 고친 뒤, 실제 활동과 맞는지 확인하면 복사·저장할 수 있습니다.</div>`;
    return;
  }
  const sentences=S.result?S.result.sentences:[];
  const noEv=sentences.filter(s=>!s.evidence.length).length;
  right.innerHTML=`
  <div class="flex items-center gap-2 mb-2"><div class="card-title" style="margin:0;flex:1">${stu?esc(stu.number+'번 '+stu.name):''} · ${esc(S.subject||'과목 미정')}</div>
    ${S.drafts[draftKey()]?`<span class="badge ${S.drafts[draftKey()].confirmed?'badge-success':'badge-warning'}">저장됨 ${esc(S.drafts[draftKey()].savedAt||'')}${S.drafts[draftKey()].confirmed?'':' · 확인 필요'}</span>`:''}</div>
  ${sentences.length?`<div style="font-size:13px;color:var(--text2);margin-bottom:6px">문장별 근거 ${noEv?`<span class="badge badge-danger">근거 없는 문장 ${noEv}개</span>`:'<span class="badge badge-success">모든 문장에 근거 있음</span>'}</div>
  <div style="border:1px solid var(--border);border-radius:10px;padding:4px 10px;margin-bottom:12px">${sentences.map(s=>`<div style="padding:7px 0;border-bottom:1px solid var(--border);font-size:13.5px;line-height:1.6">${esc(s.text)}
    <div class="flex gap-2" style="flex-wrap:wrap;margin-top:3px">${s.copied?'<span style="font-size:11.5px;background:var(--warning-l);color:var(--warning);border-radius:5px;padding:1px 7px" title="학생이 쓴 문장을 생기부에 그대로 옮기면 안 됩니다(유의사항 5-나)">보고서 문장과 거의 같음 · 교사 말로 고치세요</span>':''}${s.evidence.length?s.evidence.map(id=>{const l=evidenceLabel(id);return `<span title="${esc(l.full)}" style="font-size:11.5px;background:var(--accent-l);color:var(--accent-d);border-radius:5px;padding:1px 7px">${esc(l.short)}</span>`;}).join(''):'<span style="font-size:11.5px;background:var(--danger-l);color:var(--danger);border-radius:5px;padding:1px 7px">근거 없음 · 지우거나 실제와 맞는지 확인</span>'}</div></div>`).join('')}</div>`:''}
  <b style="font-size:14px">최종 문장 <span style="font-weight:400;color:var(--text3);font-size:12.5px">직접 고칠 수 있습니다</span></b>
  <textarea class="input" id="rd-final" style="min-height:150px;margin:6px 0 8px;font-size:14.5px;line-height:1.8">${esc(S.finalText)}</textarea>
  <div id="rd-meter"></div><div id="rd-check" style="margin:8px 0 12px"></div>
  <div class="flex gap-2 mb-3" style="flex-wrap:wrap">
    <button class="btn btn-secondary btn-sm" data-tone="">다시 만들기</button>
    <button class="btn btn-secondary btn-sm" data-tone="shorter">더 짧게</button>
    <button class="btn btn-secondary btn-sm" data-tone="longer">더 자세히</button>
  </div>
  <label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.55;background:var(--bg);padding:10px 12px;border-radius:10px;cursor:pointer">
    <input type="checkbox" id="rd-confirm" ${S.confirmed?'checked':''} style="margin-top:3px">
    <span>학생의 실제 활동과 다르거나 과장된 내용이 없는지 직접 확인했습니다.<br><span style="color:var(--text3)">기재요령은 AI가 만든 글을 그대로 입력하는 것을 금지하고, 입력 전 교사의 확인을 요구합니다. (유의사항 5-다, 19쪽)</span></span></label>
  <div class="flex gap-2" style="margin-top:10px">
    <button class="btn btn-secondary" id="rd-save" style="flex:1">저장</button>
    <button class="btn btn-primary" id="rd-copy" style="flex:1">NEIS용 복사</button>
  </div>`;
  const fin=document.getElementById('rd-final');
  fin.oninput=()=>{S.finalText=fin.value;updateCheck();};
  right.querySelectorAll('[data-tone]').forEach(b=>b.onclick=()=>generate(b.dataset.tone||undefined));
  document.getElementById('rd-confirm').onchange=e=>{S.confirmed=e.target.checked;updateCheck();};
  document.getElementById('rd-save').onclick=save;
  document.getElementById('rd-copy').onclick=copy;
  updateCheck();
}
async function updateCheck(){
  const meter=document.getElementById('rd-meter');if(!meter)return;
  if(!updateCheck.school){const st=await api.getAllSettings();updateCheck.school={name:String(st.school_name||''),terms:String(st.record_check_terms||'').split(',').map(s=>s.trim()).filter(Boolean)};}
  const r=R.check(S.finalText,{area:'subject',maxChars:maxChars(),schoolName:updateCheck.school.name,extraTerms:updateCheck.school.terms});
  const L=r.length,pct=Math.min(100,L.bytes/L.maxBytes*100),color=L.over?'var(--danger)':pct>=90?'var(--warning)':'var(--accent)';
  meter.innerHTML=`<div style="height:6px;border-radius:99px;background:var(--bg2);overflow:hidden"><div style="height:100%;width:${pct}%;background:${color}"></div></div>
    <div style="font-size:12.5px;color:var(--text2);margin-top:4px"><b style="color:${color}">${fmt(L.bytes)}</b> / ${fmt(L.maxBytes)} Byte · ${fmt(L.chars)}자${L.over?' · <span style="color:var(--danger)">글자수 초과</span>':S.finalText.trim()&&L.bytes<lenRange().min?` · <span style="color:var(--warning)">목표(${fmt(lenRange().min)}Byte 이상)보다 짧음</span>`:''}</div>`;
  const issues=r.issues.filter(i=>i.severity!=='info');const infos=r.issues.filter(i=>i.severity==='info');
  const box=document.getElementById('rd-check');
  box.innerHTML=!S.finalText.trim()?'':(issues.length||infos.length)
    ?`<div style="font-size:13px;margin-bottom:4px">기재요령 점검</div>${r.issues.map((it,i)=>`<button class="rd-issue" data-i="${i}" title="${esc(it.why+' 고치는 법: '+it.fix)}" style="border:none;cursor:pointer;margin:0 4px 4px 0;border-radius:6px;padding:2px 8px;font-size:12.5px;background:${it.severity==='error'?'var(--danger-l)':it.severity==='warn'?'var(--warning-l)':'var(--bg2)'};color:${it.severity==='error'?'var(--danger)':it.severity==='warn'?'var(--warning)':'var(--text2)'}">${esc(it.label)} “${esc(it.match)}”</button>`).join('')}`
    :'<span class="badge badge-success">기재요령 자동 점검 통과</span>';
  box.querySelectorAll('.rd-issue').forEach(b=>b.onclick=()=>{const it=r.issues[+b.dataset.i];const ta=document.getElementById('rd-final');ta.focus();ta.setSelectionRange(it.start,it.end);});
  const blocked=!S.confirmed||!S.finalText.trim();
  const copyBtn=document.getElementById('rd-copy');
  copyBtn.disabled=blocked;copyBtn.style.opacity=blocked?.5:1;
  copyBtn.title=blocked?'실제 활동과 맞는지 확인란에 체크하면 복사할 수 있습니다':'';
  updateCheck.last=r;
}
function stamp(){const d=new Date();return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
async function save(){
  const text=S.finalText.trim();if(!text){toast('저장할 문장이 없습니다');return;}
  S.drafts[draftKey()]={text,memo:S.memo,traits:[...S.traits],subject:S.subject,area:'subject',confirmed:S.confirmed,savedAt:stamp(),savedTs:Date.now()};
  delete B.edits[S.studentId];
  await saveDrafts();toast('저장했습니다','success');drawLeft();drawRight();
}
async function copy(){
  if(!S.confirmed){toast('먼저 실제 활동과 맞는지 확인해 주세요','error');return;}
  const r=updateCheck.last;
  try{await navigator.clipboard.writeText(S.finalText.trim());}catch(e){toast('복사하지 못했습니다: '+e.message,'error');return;}
  if(r&&r.length.over)toast('복사했습니다. 다만 글자수가 넘쳐 NEIS에 다 들어가지 않습니다','error',4000);
  else if(r&&r.issues.some(i=>i.severity==='error'))toast('복사했습니다. 기재 불가 항목이 남아 있습니다','error',4000);
  else toast('복사했습니다. NEIS에 붙여 넣으세요','success');
}

// ── 여러 명 한꺼번에 ────────────────────────────────────
// 학급 학생을 골라 한 번에 만든다. 학생마다 그 과목 근거를 모두 쓰고, 한 명 끝날 때마다 바로 저장한다.
// 이미 저장된 학생은 처음부터 빼 두어 AI 요금이 다시 들지 않게 한다.
function evCount(id){
  const ev=evidenceFor(id);const c={관찰:0,수행평가:0,보고서:0};
  ev.forEach(e=>{const k=e.kind.split(' · ')[0];c[k]=(c[k]||0)+1;});
  const d=S.drafts[keyFor(id)],tr=traitsOf(id).length;
  return {total:ev.length+(d&&(d.memo||'').trim()?1:0)+(tr?1:0),c,traits:tr};
}
function payloadFor(id){
  const d=S.drafts[keyFor(id)]||{};
  return {area:'subject',subject:S.subject,evidence:evidenceFor(id).map(e=>({ref:e.ref,kind:e.sendKind,date:e.date,text:e.text})),memo:d.memo||'',traits:traitsOf(id),style:S.style,targetBytes:target(),maxChars:maxChars()};
}
const rowText=id=>B.edits[id]!=null?B.edits[id]:(S.drafts[keyFor(id)]||{}).text||'';
function checkOf(text){return R.check(text,{area:'subject',maxChars:maxChars(),schoolName:S.school.name,extraTerms:S.school.terms});}

function drawBatch(){
  const box=document.getElementById('rd-batch');if(!box||S.mode!=='many')return;
  const studs=classStudents();
  const saved=studs.filter(s=>S.drafts[keyFor(s.id)]).length;
  const noEv=studs.filter(s=>!evCount(s.id).total).length;
  const dirty=Object.keys(B.edits).length;
  const selN=studs.filter(s=>B.sel.has(s.id)).length;
  const done=studs.filter(s=>B.status[s.id]&&['done','error','none','stopped'].includes(B.status[s.id].state)).length;
  const queued=studs.filter(s=>B.status[s.id]&&B.status[s.id].state!=='idle').length;
  box.innerHTML=`
  <div class="flex gap-2 items-center mb-2" style="flex-wrap:wrap">
    <select class="input" id="rb-cls" style="width:auto;min-width:150px" ${B.running?'disabled':''}>${classOptions()}</select>
    <input class="input" id="rb-subject" list="rb-subjects" placeholder="과목 (예: 수학)" value="${esc(S.subject)}" style="width:180px" ${B.running?'disabled':''}>
    <datalist id="rb-subjects">${subjects().map(x=>`<option value="${esc(x)}">`).join('')}</datalist>
    <span style="font-size:13px;color:var(--text2)">분량 약</span><input class="input" id="rb-target" type="number" min="450" max="${maxBytes()}" step="30" value="${target()}" style="width:90px" ${B.running?'disabled':''}><span style="font-size:13px;color:var(--text2)">Byte</span>
    <div style="flex:1"></div>
    <button class="btn btn-secondary" id="rb-saveall" ${dirty?'':'disabled'} title="표에서 고친 문장을 모두 저장합니다">전체 저장${dirty?` (${dirty})`:''}</button>
    ${!B.running&&cheapOK()?`<button class="btn btn-secondary" id="rb-cheap" ${selN&&!B.creating?'':'disabled'} title="${esc(S.engine.provider==='gemini'?'Gemini':'Claude')} 배치로 맡깁니다. 요금은 약 절반, 결과는 몇 분~최대 24시간 뒤">${B.creating?'맡기는 중…':`싸게 만들기 (약 ½ · 느림)`}</button>`:''}
    ${B.running?`<button class="btn btn-danger" id="rb-stop">멈추기 ${done}/${queued}</button>`:`<button class="btn btn-primary" id="rb-run" ${selN&&!B.creating?'':'disabled'}>선택한 ${selN}명 바로 만들기</button>`}
  </div>
  ${jobsHtml()}
  ${emptyClassHint()}
  <div class="flex gap-2 items-center" style="flex-wrap:wrap;font-size:13px;color:var(--text2);margin-bottom:8px">
    <span>${studs.length}명 · 저장됨 <b>${saved}</b> · 근거·특성 없음 ${noEv}</span>
    <span style="color:var(--border-md)">|</span>
    <button class="btn btn-secondary btn-xs" data-pick="unsaved" ${B.running?'disabled':''}>저장 안 된 학생만</button>
    <button class="btn btn-secondary btn-xs" data-pick="all" ${B.running?'disabled':''}>근거·특성 있는 학생 모두</button>
    <button class="btn btn-secondary btn-xs" id="rb-traits-bulk" ${B.running||!selN?'disabled':''} title="선택한 학생 모두에게 같은 특성을 넣습니다. 학생마다 다르게 하려면 줄마다 특성 버튼을 누르세요">선택한 ${selN}명 특성 넣기</button>
    <button class="btn btn-secondary btn-xs" data-pick="none" ${B.running?'disabled':''}>선택 해제</button>
    <span style="flex:1"></span>
    <span style="font-size:12px;color:var(--text3)">만든 문장은 바로 저장됩니다 · NEIS에 넣기 전 학생마다 "자세히"에서 확인하세요(유의사항 5-다)</span>
  </div>
  ${S.subject.trim()?'':'<div style="font-size:13px;color:var(--warning);margin-bottom:8px">과목을 먼저 입력하세요. 과목별로 근거를 모으고 저장합니다.</div>'}
  <table style="width:100%;border-collapse:collapse;font-size:13.5px">
    <thead><tr style="text-align:left;color:var(--text2);font-size:12.5px;border-bottom:1px solid var(--border)">
      <th style="padding:6px;width:28px"><input type="checkbox" id="rb-selall" ${B.running?'disabled':''} ${studs.length&&selN===studs.length?'checked':''}></th>
      <th style="padding:6px;width:110px">학생</th><th style="padding:6px;width:120px">근거</th><th style="padding:6px">문장</th><th style="padding:6px;width:120px">상태</th><th style="width:60px"></th></tr></thead>
    <tbody>${studs.map(st=>`<tr id="rb-row-${st.id}" style="border-bottom:1px solid var(--border);vertical-align:top">${rowHtml(st)}</tr>`).join('')||'<tr><td colspan="6" style="padding:24px;text-align:center;color:var(--text3)">학생 명단이 비어 있습니다.</td></tr>'}</tbody>
  </table>`;
  bindBatch(box);
}
// 특성 고르기 창. 한 명이면 그 학생 특성을 고치고, 여러 명이면 고른 특성으로 모두 바꾼다.
function pickTraits(ids){
  if(!ids.length)return;
  const one=ids.length===1,st=one&&S.students.find(x=>x.id===ids[0]);
  const chosen=new Set(one?traitsOf(ids[0]):[]);
  const known=Object.values(TRAITS).flat();
  const body=()=>Object.entries(TRAITS).map(([g,list])=>`<div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:6px 0"><span style="font-size:12px;color:var(--text3);width:62px">${g}</span>${list.map(t=>pickChip(t,g==='지원 필요')).join('')}</div>`).join('')
    +`<div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:6px 0"><span style="font-size:12px;color:var(--text3);width:62px">직접 추가</span>${[...chosen].filter(t=>!known.includes(t)).map(t=>pickChip(t)).join('')}<input class="input" id="rt-add" placeholder="입력 후 Enter" style="width:140px;min-height:30px;font-size:13px"></div>`;
  const pickChip=(t,warn)=>{const on=chosen.has(t);return `<button class="rt-chip" data-t="${esc(t)}" style="border:1px solid ${on?(warn?'var(--warning)':'var(--accent)'):'var(--border-md)'};background:${on?(warn?'var(--warning-l)':'var(--accent-l)'):'var(--card)'};color:${on?(warn?'var(--warning)':'var(--accent-d)'):'var(--text2)'};border-radius:99px;padding:3px 10px;font-size:12.5px;cursor:pointer">${on?'✓ ':''}${esc(t)}</button>`;};
  showModal(`<div class="modal-header"><span class="modal-title">${one?`${esc(st?st.number+'번 '+st.name:'')} · 학생 특성`:`선택한 ${ids.length}명에게 넣을 특성`}</span><button class="modal-close" data-close>✕</button></div>
  <div class="modal-body">
    <p style="font-size:13px;color:var(--text2);margin:0 0 6px">${one?'':'고른 특성으로 이 학생들의 특성을 모두 바꿉니다. '}보고서나 관찰 기록이 없으면 특성만으로 쓰고, 지어낸 내용이 들어가지 않게 특성 수만큼만 씁니다(특성 1개 ≈ 180Byte).</p>
    <div id="rt-body">${body()}</div>
  </div>
  <div class="modal-footer"><span id="rt-n" style="flex:1;font-size:13px;color:var(--text2)"></span><button class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="rt-save">저장</button></div>`);
  const bind=()=>{
    document.getElementById('rt-n').textContent=`${chosen.size}개 선택`;
    document.querySelectorAll('.rt-chip').forEach(b=>b.onclick=()=>{const t=b.dataset.t;chosen.has(t)?chosen.delete(t):chosen.add(t);redraw();});
    const add=document.getElementById('rt-add');
    add.onkeydown=e=>{if(e.key==='Enter'&&add.value.trim()){chosen.add(add.value.trim().slice(0,30));redraw();document.getElementById('rt-add').focus();}};
  };
  const redraw=()=>{document.getElementById('rt-body').innerHTML=body();bind();};
  bind();
  document.getElementById('rt-save').onclick=async()=>{
    S.picks=S.picks||{};
    ids.forEach(id=>{S.picks[keyFor(id)]=[...chosen];});
    await api.setSetting('record_draft_traits',JSON.stringify(S.picks));
    closeModal();
    if(!one)toast(`${ids.length}명에게 특성을 넣었습니다`,'success');
    drawBatch();
  };
}
function rowHtml(st){
  const id=st.id,d=S.drafts[keyFor(id)],ev=evCount(id),txt=rowText(id),stt=B.status[id]||{state:'idle'};
  const evParts=Object.entries(ev.c).filter(([,n])=>n).map(([k,n])=>`${k} ${n}`);
  if(d&&(d.memo||'').trim())evParts.push('메모');
  const evLabel=(evParts.length?evParts.join(' · '):'<span style="color:var(--text3)">기록 없음</span>')
    +`<br><button class="btn btn-secondary btn-xs rb-traits" data-id="${id}" style="margin-top:4px" ${B.running?'disabled':''} title="보고서·관찰 기록이 없어도 특성만 골라 두면 문장을 만들 수 있어요">${ev.traits?`특성 ${ev.traits}개 ✎`:'+ 특성 고르기'}</button>`;
  let state='';
  if(stt.state==='wait')state='<span style="color:var(--text3)">기다리는 중</span>';
  else if(stt.state==='run')state='<span style="color:var(--accent)">만드는 중…</span>';
  else if(stt.state==='retry')state=`<span style="color:var(--warning)">${esc(stt.msg)}</span>`;
  else if(stt.state==='error')state=`<span style="color:var(--danger)" title="${esc(stt.msg)}">실패 · ${esc(String(stt.msg).split(/[.。]/)[0].slice(0,60))}</span>`;
  else if(stt.state==='none')state='<span style="color:var(--text3)">근거가 없어 건너뜀</span>';
  else if(pendingJob(id)&&stt.state==='idle')state='<span style="color:var(--accent)">싸게 만드는 중<br><span style="font-size:12px;color:var(--text3)">결과 기다림</span></span>';
  else if(stt.state==='stopped')state='<span style="color:var(--text3)">멈춤 · 아직 안 만듦</span>';
  else if(B.edits[id]!=null)state='<span style="color:var(--warning)">고침 · 저장 안 됨</span>';
  else if(d)state=`<span style="color:var(--success)">저장됨 ${esc(d.savedAt||'')}</span><br><span style="font-size:12px;color:${d.confirmed?'var(--success)':'var(--warning)'}">${d.confirmed?'확인함':'확인 필요'}</span>`;
  else state='<span style="color:var(--text3)">아직 없음</span>';
  return `<td style="padding:8px 6px"><input type="checkbox" class="rb-sel" data-id="${id}" ${B.sel.has(id)?'checked':''} ${B.running?'disabled':''}></td>
    <td style="padding:8px 6px;white-space:nowrap">${esc(st.number)}번 ${esc(st.name)}</td>
    <td style="padding:8px 6px;font-size:12.5px;color:var(--text2)">${evLabel}</td>
    <td style="padding:6px">${txt||stt.state==='done'?`<textarea class="input rb-text" data-id="${id}" style="min-height:64px;font-size:13px;line-height:1.6;width:100%">${esc(txt)}</textarea><div class="rb-meta" data-id="${id}" style="font-size:12px;margin-top:2px">${metaHtml(txt,stt)}</div>`:'<span style="color:var(--text3);font-size:12.5px">—</span>'}</td>
    <td style="padding:8px 6px;font-size:12.5px">${state}</td>
    <td style="padding:6px"><button class="btn btn-secondary btn-xs rb-open" data-id="${id}" ${B.running?'disabled':''}>자세히</button></td>`;
}
function metaHtml(txt,stt){
  if(!txt.trim())return '';
  const r=checkOf(txt),L=r.length,bad=r.issues.filter(i=>i.severity!=='info');
  return `<span style="color:${L.over?'var(--danger)':'var(--text3)'}">${fmt(L.bytes)}/${fmt(L.maxBytes)}B · ${fmt(L.chars)}자${L.over?' · 글자수 초과':''}</span>`
    +(!L.over&&L.bytes<lenRange().min?` · <span style="color:var(--warning)">분량 부족(${fmt(lenRange().min)}Byte 이상 목표)</span>`:'')
    +(bad.length?` · <span style="color:var(--danger)">기재요령 확인 ${bad.length}건: ${esc(bad.map(i=>i.label).slice(0,3).join(', '))}</span>`:' · <span style="color:var(--success)">점검 통과</span>')
    +(stt&&stt.noEv?` · <span style="color:var(--danger)">근거 없는 문장 ${stt.noEv}개</span>`:'')
    +(stt&&stt.copied?` · <span style="color:var(--warning)">보고서 문장과 거의 같은 문장 ${stt.copied}개</span>`:'');
}
function drawRow(id){
  const tr=document.getElementById('rb-row-'+id);const st=S.students.find(x=>x.id===id);
  if(!tr||!st)return;
  tr.innerHTML=rowHtml(st);bindRow(tr);
  const btn=document.getElementById('rb-stop');
  if(btn){const studs=classStudents();btn.textContent=`멈추기 ${studs.filter(s=>B.status[s.id]&&['done','error','none','stopped'].includes(B.status[s.id].state)).length}/${studs.filter(s=>B.status[s.id]&&B.status[s.id].state!=='idle').length}`;}
}
function bindRow(scope){
  scope.querySelectorAll('.rb-sel').forEach(cb=>cb.onchange=()=>{const id=+cb.dataset.id;cb.checked?B.sel.add(id):B.sel.delete(id);drawBatch();});
  scope.querySelectorAll('.rb-text').forEach(ta=>ta.oninput=()=>{
    const id=+ta.dataset.id;const saved=(S.drafts[keyFor(id)]||{}).text||'';
    if(ta.value===saved)delete B.edits[id];else B.edits[id]=ta.value;
    const m=scope.querySelector(`.rb-meta[data-id="${id}"]`);if(m)m.innerHTML=metaHtml(ta.value,B.status[id]);
    const sa=document.getElementById('rb-saveall');const n=Object.keys(B.edits).length;
    if(sa){sa.disabled=!n;sa.textContent='전체 저장'+(n?` (${n})`:'');}
  });
  scope.querySelectorAll('.rb-traits').forEach(b=>b.onclick=()=>pickTraits([+b.dataset.id]));
  scope.querySelectorAll('.rb-open').forEach(b=>b.onclick=()=>{
    const id=+b.dataset.id;
    if(B.edits[id]!=null&&!confirm('고친 문장이 아직 저장되지 않았습니다. 저장하지 않고 열까요?'))return;
    delete B.edits[id];S.studentId=id;setMode('one');
  });
}
function bindBatch(box){
  const $=id=>document.getElementById(id);
  $('rb-cls').onchange=e=>{setClass(e.target.value);defaultSel();drawBatch();};
  $('rb-subject').onchange=e=>{
    if(Object.keys(B.edits).length&&!confirm('고친 문장이 아직 저장되지 않았습니다. 과목을 바꾸면 사라집니다. 바꿀까요?')){e.target.value=S.subject;return;}
    S.subject=e.target.value.trim();B.edits={};B.status={};defaultSel();drawBatch();
  };
  $('rb-target').onchange=e=>{const v=Math.max(450,Math.min(maxBytes(),+e.target.value||target()));S.target=v;e.target.value=v;};
  box.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{
    const studs=classStudents();B.sel=new Set();
    if(b.dataset.pick==='unsaved')studs.filter(s=>!S.drafts[keyFor(s.id)]&&evCount(s.id).total&&!pendingJob(s.id)).forEach(s=>B.sel.add(s.id));
    if(b.dataset.pick==='all')studs.filter(s=>evCount(s.id).total&&!pendingJob(s.id)).forEach(s=>B.sel.add(s.id));
    drawBatch();
  });
  $('rb-selall').onchange=e=>{B.sel=new Set(e.target.checked?classStudents().map(s=>s.id):[]);drawBatch();};
  if($('rb-run'))$('rb-run').onclick=runBatch;
  if($('rb-traits-bulk'))$('rb-traits-bulk').onclick=()=>pickTraits(classStudents().filter(s=>B.sel.has(s.id)).map(s=>s.id));
  if($('rb-cheap'))$('rb-cheap').onclick=runCheap;
  box.querySelectorAll('[data-job-check]').forEach(b=>b.onclick=()=>checkJobs(b.dataset.jobCheck));
  box.querySelectorAll('[data-job-cancel]').forEach(b=>b.onclick=()=>cancelJob(b.dataset.jobCancel));
  if($('rb-stop'))$('rb-stop').onclick=()=>{B.stop=true;$('rb-stop').disabled=true;$('rb-stop').textContent='멈추는 중…';};
  $('rb-saveall').onclick=saveAll;
  bindRow(box);
}
async function saveAll(){
  const ids=Object.keys(B.edits).map(Number);if(!ids.length)return;
  ids.forEach(id=>{
    const prev=S.drafts[keyFor(id)]||{};const text=String(B.edits[id]).trim();
    if(!text){delete S.drafts[keyFor(id)];return;}
    S.drafts[keyFor(id)]={...prev,text,subject:S.subject,area:'subject',confirmed:false,savedAt:stamp(),savedTs:Date.now()};
  });
  B.edits={};await saveDrafts();toast(`${ids.length}명 저장했습니다`,'success');drawBatch();
}
async function runBatch(){
  if(B.running)return;
  if(!S.subject.trim()){toast('과목을 먼저 입력해 주세요','error');return;}
  const studs=classStudents();
  const ids=studs.filter(s=>B.sel.has(s.id)).map(s=>s.id);
  if(!ids.length)return;
  const redo=ids.filter(id=>S.drafts[keyFor(id)]).length;
  const lost=ids.filter(id=>B.edits[id]!=null).length;
  const msg=[`${ids.length}명의 ${S.subject} 세특을 만듭니다.`,
    S.engine&&S.engine.cloud?`클라우드 AI(${S.engine.provider})에 학생 한 명당 한 번씩 요청합니다. 학생 이름·학번은 가린 뒤 보냅니다.`:'로컬 AI로 한 명씩 만듭니다. 시간이 걸릴 수 있습니다.',
    redo?`이미 저장된 ${redo}명은 새 문장으로 바뀝니다(그만큼 요금이 다시 듭니다).`:'',
    lost?`표에서 고치고 저장하지 않은 ${lost}명의 문장도 바뀝니다.`:'',
    '만든 문장은 한 명씩 끝날 때마다 바로 저장됩니다.'].filter(Boolean).join('\n');
  if(!confirm(msg))return;
  B.running=true;B.stop=false;B.fatal='';B.status={};ids.forEach(id=>{B.status[id]={state:'wait'};delete B.edits[id];});
  drawBatch();
  // 클라우드는 동시에 2명씩(무료 한도에 덜 걸리게), 로컬은 PC 부담 때문에 1명씩
  const conc=S.engine&&S.engine.cloud?2:1;let next=0;
  const worker=async()=>{while(!B.stop&&next<ids.length){const id=ids[next++];await genOne(id);}};
  try{await Promise.all(Array.from({length:conc},worker));}
  finally{
    ids.forEach(id=>{if(B.status[id]&&B.status[id].state==='wait')B.status[id]={state:'stopped'};});
    // 다 만든 학생은 선택에서 빼서, 버튼을 다시 눌러도 요금이 두 번 들지 않게 한다.
    ids.forEach(id=>{if(B.status[id].state==='done')B.sel.delete(id);});
    B.running=false;drawBatch();
    const ok=ids.filter(id=>B.status[id].state==='done').length,fail=ids.filter(id=>B.status[id].state==='error').length;
    if(B.fatal){toast(`멈췄습니다 · ${B.fatal}`,'error',8000);return;}
    toast(`${ok}명 만들고 저장했습니다${fail?` · 실패 ${fail}명`:''}${B.stop?' · 멈춤':''}`,fail?'error':'success',4000);
  }
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FATAL=/지출 한도|키가 올바르지|키를 다시|spending cap|API key not valid|invalid.*key/i;
async function genOne(id){
  const p=payloadFor(id);
  if(!p.evidence.length&&!p.memo.trim()&&!p.traits.length){B.status[id]={state:'none'};drawRow(id);return;}
  for(let attempt=0;;attempt++){
    if(B.stop){B.status[id]={state:'stopped'};drawRow(id);return;}
    B.status[id]={state:'run'};drawRow(id);
    let r;try{r=await api.recordDraftGenerate(p);}catch(e){r={error:e.message};}
    // 키가 틀렸거나 월 지출 한도에 닿은 것처럼 기다려도 안 되는 오류는 남은 학생도 다 실패하므로 전체를 멈춘다.
    if(r.error&&FATAL.test(r.error)){
      B.status[id]={state:'error',msg:r.error};drawRow(id);
      if(!B.stop){B.stop=true;B.fatal=r.error;}
      return;
    }
    // 분당 사용 한도에 걸리면 잠시 기다렸다가 두 번까지 다시 해 본다.
    if(r.error&&/한도|429|rate|잠시 뒤|quota/i.test(r.error)&&attempt<2){
      const wait=20*(attempt+1);
      B.status[id]={state:'retry',msg:`사용 한도 · ${wait}초 뒤 다시`};drawRow(id);
      await sleep(wait*1000);continue;
    }
    if(r.error){B.status[id]={state:'error',msg:r.error};drawRow(id);return;}
    const ev=evidenceFor(id);
    const sentences=r.sentences||[];
    const prev=S.drafts[keyFor(id)]||{};
    S.drafts[keyFor(id)]={text:r.text,memo:prev.memo||'',traits:p.traits,subject:S.subject,area:'subject',confirmed:false,savedAt:stamp(),savedTs:Date.now()};
    await saveDrafts();
    B.status[id]={state:'done',noEv:sentences.filter(x=>!x.evidence||!x.evidence.length).length,copied:sentences.filter(x=>copiedFrom(x.text,ev)).length};
    drawRow(id);return;
  }
}

// ── 싸게 만들기(배치 API) ────────────────────────────────
const hm=ts=>{const d=new Date(ts);return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
function jobsHtml(){
  if(!B.jobs.length)return '';
  return `<div style="border:1px solid var(--accent);background:var(--accent-l);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:13px">${B.jobs.map(j=>`<div class="flex items-center gap-2" style="flex-wrap:wrap;padding:3px 0">
    <b style="color:var(--accent-d)">싸게 만드는 중</b><span>${esc(j.subject||'과목 미정')} · ${j.students.length}명 · ${esc(j.provider==='gemini'?'Gemini':'Claude')} · ${hm(j.createdAt)}에 맡김${j.checkedAt?` · ${hm(j.checkedAt)} 확인`:''}</span>
    ${B.jobNote[j.id]?`<span style="color:var(--warning)">${esc(B.jobNote[j.id])}</span>`:''}
    <span style="flex:1"></span>
    <button class="btn btn-secondary btn-xs" data-job-check="${esc(j.id)}" ${B.checking?'disabled':''}>${B.checking?'확인 중…':'지금 확인'}</button>
    <button class="btn btn-secondary btn-xs" data-job-cancel="${esc(j.id)}">취소</button></div>`).join('')}
    <div style="font-size:12px;color:var(--text2);margin-top:2px">보통 몇 분, 길게는 24시간 안에 끝납니다. 이 화면을 열어 두면 1분마다, 나중에 다시 열면 바로 확인해 저장합니다.</div></div>`;
}
async function runCheap(){
  if(B.running||B.creating)return;
  if(!S.subject.trim()){toast('과목을 먼저 입력해 주세요','error');return;}
  const ids=classStudents().filter(s=>B.sel.has(s.id)&&!pendingJob(s.id)).map(s=>s.id);
  if(!ids.length)return;
  const redo=ids.filter(id=>S.drafts[keyFor(id)]).length;
  const name=S.engine.provider==='gemini'?'Gemini':'Claude';
  const msg=[`${ids.length}명의 ${S.subject} 세특을 ${name} 배치로 맡깁니다.`,
    '· 요금은 바로 만들기의 약 절반입니다.',
    '· 결과는 보통 몇 분, 길게는 24시간 안에 옵니다. 이 화면을 열어 두거나 나중에 다시 열면 자동으로 받아 저장합니다.',
    '· 학생 이름·학번은 이 PC에서 가린 뒤 보냅니다.',
    redo?`· 이미 저장된 ${redo}명은 결과가 오면 새 문장으로 바뀝니다(맡긴 뒤 직접 고쳐 저장한 학생은 그대로 둡니다).`:''].filter(Boolean).join('\n');
  if(!confirm(msg))return;
  B.creating=true;drawBatch();
  let r;
  try{r=await api.recordDraftBatchCreate({subject:S.subject.trim(),entries:ids.map(id=>({studentId:id,payload:payloadFor(id)}))});}
  catch(e){r={error:e.message};}
  B.creating=false;
  if(r.error){toast(r.error,'error',6000);drawBatch();return;}
  B.jobs.push(r.job);ids.forEach(id=>{B.sel.delete(id);delete B.edits[id];B.status[id]={state:'idle'};});
  const skip=(r.skipped||[]).length;
  toast(`${r.job.students.length}명을 맡겼습니다${skip?` · 근거가 없는 ${skip}명은 뺐습니다`:''}`,'success',4000);
  startPoll();drawBatch();
}
function startPoll(){
  if(B.poll)return;
  B.poll=setInterval(()=>{
    if(!document.getElementById('rd-batch')||!B.jobs.length){clearInterval(B.poll);B.poll=null;return;}
    checkJobs();
  },60000);
}
async function checkJobs(onlyId){
  if(B.checking)return;
  B.checking=true;if(S.mode==='many')drawBatch();
  const msgs=[];
  try{
    for(const j of B.jobs.filter(x=>!onlyId||x.id===onlyId)){
      let r;try{r=await api.recordDraftBatchCheck(j.id);}catch(e){r={state:'running',warning:e.message};}
      if(r.error){B.jobNote[j.id]=r.error;continue;}
      if(r.state==='running'){j.checkedAt=Date.now();B.jobNote[j.id]=r.warning||(r.counts&&r.counts.processing!=null?`남은 요청 ${r.counts.processing}개`:'');if(onlyId)msgs.push(['아직 만드는 중입니다. 조금 뒤에 다시 확인합니다.','']);continue;}
      if(r.state==='failed'){msgs.push([`싸게 만들기가 끝나지 못했습니다: ${r.message}`,'error']);continue;}
      // 결과는 메인에서 이미 저장했다. 화면의 저장본을 다시 읽는다.
      try{S.drafts=JSON.parse(await api.getSetting('record_drafts','{}'))||{};}catch{}
      (r.saved||[]).forEach(id=>{const d=S.drafts[keyFor(id)];B.status[id]={state:'done',noEv:d&&d.noEvidence||0};});
      (r.failed||[]).forEach(f=>{B.status[f.studentId]={state:'error',msg:f.error};});
      msgs.push([`싸게 만들기 결과 ${(r.saved||[]).length}명 저장${(r.kept||[]).length?` · 직접 고친 ${(r.kept||[]).length}명은 그대로 둠`:''}${(r.failed||[]).length?` · 실패 ${(r.failed||[]).length}명`:''}`,(r.failed||[]).length?'error':'success']);
    }
    B.jobs=api.recordDraftBatchList?await api.recordDraftBatchList()||[]:[];
  }finally{
    B.checking=false;
    msgs.forEach(([m,t])=>toast(m,t||undefined,5000));
    if(S.mode==='many')drawBatch();else{loadDraftIfIdle();}
  }
}
function loadDraftIfIdle(){if(!S.busy&&!S.result){loadDraft();drawLeft();drawRight();}}
async function cancelJob(id){
  const j=B.jobs.find(x=>x.id===id);if(!j)return;
  if(!confirm(`맡겨 둔 ${j.students.length}명 작업을 취소할까요? 이미 처리된 부분은 요금이 나갈 수 있고, 결과는 받지 않습니다.`))return;
  await api.recordDraftBatchCancel(id);
  B.jobs=B.jobs.filter(x=>x.id!==id);delete B.jobNote[id];toast('취소했습니다');drawBatch();
}

window.registerPage('record_draft',{render,init});
})();
