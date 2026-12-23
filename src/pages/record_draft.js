(function(){
// 생기부 작성(과목별 세특, 창체 자율·자치/동아리/진로, 행동특성). 앱에 쌓인 관찰 기록·수행평가 + 교사 메모·특성을 근거로 문장을 만들고,
// 문장마다 근거를 붙여 보여 준 뒤 기재요령 점검을 거쳐, 교사가 확인해야 복사·저장할 수 있게 한다.
// 학생 이름·학번은 메인 프로세스에서 PC 안에서 가린 뒤 AI로 나간다.
const R=window.RecordRules;
const SUBJECT_TRAITS={
  '학습 태도':['수업 태도 바름','성실함','집중력 좋음','꼼꼼함','끈기 있음'],
  '탐구·사고':['탐구심 강함','질문을 자주 함','논리적임','창의적임','비판적으로 생각함'],
  '표현·협력':['발표에 적극적','글로 잘 정리함','협력적임','모둠을 이끔','친구를 잘 도움'],
  '성장':['꾸준히 향상됨','오개념을 스스로 고침','자기주도적임','피드백을 잘 반영함'],
  '지원 필요':['기초 개념 보완 필요','참여 독려 필요','과제 제출 지도 필요']
};
// 영역마다 다른 것: topic 과목·동아리 이름 칸, tag 관찰 기록의 "교과·영역"이 이 영역 것인지, memo 메모 칸 안내, traits 고를 특성, note 화면 안내
const AREAS=[
  {key:'subject',label:'교과 세특',short:'세특',topic:'과목',topicEx:'예: 수학',traits:SUBJECT_TRAITS,memoTitle:'수업 중 관찰 메모',memoEx:'예: 이차함수 그래프 탐구 보고서 발표, 꼭짓점 이동을 친구에게 설명함'},
  {key:'autonomy',label:'창체 자율·자치',short:'자율·자치활동',title:'자율·자치활동 특기사항',tag:t=>/자율|자치|학급\s?활동|학생회|창체/.test(t),tagEx:'자율·자치',
    memoTitle:'활동·역할 메모',memoEx:'예: 1학기 학급 자치회 부회장(2026.03.01.-2026.08.18.), 학급 회의에서 의견을 모아 청소 구역을 다시 정함',
    note:'3학년은 "자율활동"입니다. 임원은 전교·학년·학급을 구분하고 재임기간을 메모에 적어 주세요.',
    traits:{'참여 태도':['적극적으로 참여함','책임감 있음','규칙을 잘 지킴','성실함'],'자치·협력':['의견을 잘 모음','경청함','협력적임','배려심 있음','갈등을 잘 조정함'],'주도성':['학급 일을 이끎','맡은 역할을 끝까지 해냄','아이디어를 제안함','봉사 정신 있음'],'성장':['참여가 점점 늘어남','자신감이 생김','공동체 의식이 자람'],'지원 필요':['참여 독려 필요','협력 경험 필요']}},
  {key:'club',label:'동아리',short:'동아리활동',title:'동아리활동 특기사항',topic:'동아리',topicEx:'예: 영어회화반',tag:t=>/동아리/.test(t)||sameSubject(t,S.club),tagEx:'동아리',
    memoTitle:'동아리 활동 메모',memoEx:'예: 토론 진행을 맡아 발언 순서를 정리함, 발표 자료 제작을 담당함',
    note:'동아리 이름과 이수시간은 NEIS가 자동으로 넣어 문장에는 쓰지 않습니다. 자율동아리 활동 내용은 쓸 수 없습니다.',
    traits:{'참여 태도':['꾸준히 참여함','열정적임','성실함','책임감 있음'],'협력':['협력적임','부원을 잘 도움','의견을 잘 모음','역할을 잘 나눔'],'주도성':['활동을 이끎','아이디어를 제안함','탐구심 강함','창의적임','발표에 적극적'],'성장':['실력이 꾸준히 늘어남','자신감이 생김','관심 분야가 깊어짐'],'지원 필요':['참여 독려 필요','협력 경험 필요']}},
  {key:'career',label:'진로',short:'진로활동',title:'진로활동 특기사항',tag:t=>/진로(?!와\s?직업)/.test(t),tagEx:'진로',
    memoTitle:'진로 활동·상담 메모',memoEx:'예: 간호 분야를 희망함, 직업인 면담에서 질문을 준비해 와 업무 환경을 물음',
    note:'NEIS의 "희망분야" 칸은 따로 입력합니다. 희망 분야는 메모에 적어야 문장에 들어갑니다.',
    traits:{'진로 태도':['진로 목표가 뚜렷함','진로를 탐색하는 중임','자기 이해가 깊음','계획을 잘 세움'],'탐색·노력':['진로 정보를 스스로 찾음','관심 분야를 꾸준히 살핌','질문을 자주 함','활동에 적극적으로 참여함'],'성장':['진로 고민을 구체화함','관심 분야가 넓어짐','자신감이 생김','실천으로 옮김'],'지원 필요':['진로 탐색 경험 필요','계획 구체화 필요']}},
  {key:'behavior',label:'행동특성',short:'행동특성 및 종합의견',title:'행동특성 및 종합의견',tag:()=>true,tagEx:'행동특성',
    memoTitle:'한 해 동안 관찰한 모습 메모',memoEx:'예: 쉬는 시간마다 칠판을 정리함, 전학 온 친구에게 먼저 말을 걸고 교실을 안내함',
    note:'담임이 쓰는 항목이고 최대 300자(900Byte)입니다. 영재교육 내용은 여기에 쓰지 않습니다.',
    traits:{'성품':['예의 바름','배려심 있음','정직함','밝고 긍정적임','차분함'],'생활 태도':['성실함','책임감 있음','규칙을 잘 지킴','정리 정돈을 잘함','시간을 잘 지킴'],'대인관계':['친구와 두루 어울림','경청함','친구를 잘 도움','협력적임','리더십 있음'],'성장':['꾸준히 향상됨','자신감이 생김','자기주도적임','감정 조절이 나아짐'],'지원 필요':['생활 습관 지도 필요','자신감 격려 필요','교우 관계 지원 필요']}}
];
const S={students:[],observations:[],assessments:[],reports:[],scores:{},counseling:[],cls:'',studentId:null,area:'subject',subject:'',club:'',showAll:false,
  sel:new Set(),unsel:new Set(),memo:'',traits:new Set(),target:null,style:'',result:null,finalText:'',confirmed:false,busy:false,engine:null,drafts:{},picks:{},
  classList:[],mode:'one',school:{name:'',terms:[]}};
const NO_CLASS='__none';
// 여러 명 한꺼번에: sel 고른 학생, status 학생별 진행 상태, edits 고쳐 쓰고 아직 저장 안 한 글
const B={sel:new Set(),status:{},edits:{},running:false,stop:false,jobs:[],jobNote:{},poll:null,checking:false,creating:false};

function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));}
const fmt=n=>Number(n).toLocaleString('ko-KR');
const A=()=>AREAS.find(a=>a.key===S.area)||AREAS[0];
const isSubject=()=>S.area==='subject';
// 과목(세특)이나 동아리 이름. 영역에 그런 칸이 없으면 ''.
const topic=()=>isSubject()?S.subject.trim():S.area==='club'?S.club.trim():'';
const topicLabel=()=>A().topic?topic()||`${A().topic} 미정`:A().label;
// 글 제목에 쓰는 이름: "수학 세특", "영어회화반 동아리활동", "진로활동"
const workName=()=>`${topic()?topic()+' ':''}${A().short}`;
function setTopic(v){v=v.trim();if(isSubject())S.subject=v;else{S.club=v;api.setSetting('record_draft_club',v);}}
function topicMissing(){if(!A().topic||topic())return false;toast(isSubject()?'과목을 먼저 입력해 주세요':'동아리 이름을 먼저 입력해 주세요','error');return true;}
const maxChars=()=>R.AREAS.find(a=>a.key===S.area).maxChars;
const maxBytes=()=>maxChars()*3;
// 분량은 NEIS 바이트로 정한다(기본: 한도까지 채움).
const target=()=>S.target||maxBytes();
// 목표 분량에서 맞출 범위(AI 쪽 record_draft.js lengthRange와 같은 계산).
const lenRange=(t=target())=>({min:Math.round(t*0.9),max:Math.min(maxBytes(),Math.round(t*1.1))});
const keyFor=id=>`${id}|${S.area}|${topic()}`;
const draftKey=()=>keyFor(S.studentId);
const student=()=>S.students.find(s=>s.id===S.studentId);
const sameSubject=(a,b)=>{a=String(a||'').replace(/\s/g,'');b=String(b||'').replace(/\s/g,'');return !b||!a?false:a.includes(b)||b.includes(a);};
function level(score,max){const r=max>0?score/max:0;return r>=0.9?'매우 높음':r>=0.75?'높음':r>=0.55?'보통':'보완 필요';}

// 보고서 하나를 근거로. 교사 평가를 앞에 두고, 보고서 본문은 앞부분만 보낸다(길면 AI가 학생 문장을 베끼기 쉽다).
function reportEvidence(r){
  const body=String(r.content||'').replace(/\s+/g,' ').trim();
  const parts=[];if(r.title)parts.push(`과제: ${r.title}`);if(r.teacher_note)parts.push(`교사 평가: ${r.teacher_note}`);
  parts.push(`보고서 내용(학생 작성): ${body.slice(0,1100)}${body.length>1100?'…':''}`);
  return {ref:'rp:'+r.id,kind:'보고서'+(r.subject?` · ${r.subject}`:''),date:r.date||'',text:parts.join(' · '),sendKind:'학생 보고서',report:body,noNote:!r.teacher_note};
}
// 창체·행특의 근거. "교과·영역"을 이 영역으로 적은 기록은 바로 쓰고, 나머지는 "다른 기록도 보기"에서 교사가 직접 고를 때만 쓴다(off).
// 상담 기록은 사적인 내용이 많아 영역과 상관없이 늘 꺼 둔 채로 보여 준다. 여러 명 한꺼번에는 off인 근거를 쓰지 않는다.
function areaEvidence(sid){
  const mine=t=>!!A().tag(String(t||'').trim()),list=[];
  S.observations.filter(o=>o.student_id===sid).forEach(o=>list.push({ref:'ob:'+o.id,kind:'관찰'+(o.subject?` · ${o.subject}`:''),date:o.date||'',text:o.content||'',sendKind:'관찰 기록',off:!mine(o.subject)}));
  S.reports.filter(r=>r.student_id===sid).forEach(r=>list.push({...reportEvidence(r),off:S.area==='behavior'||!mine(r.subject)}));
  if(S.area!=='club')S.counseling.filter(c=>c.student_id===sid).forEach(c=>list.push({ref:'co:'+c.id,kind:'상담'+(c.type?` · ${c.type}`:''),date:c.date||'',text:[c.content,c.result&&`결과: ${c.result}`].filter(x=>String(x||'').trim()).join(' · '),sendKind:'상담 기록',off:true}));
  return list.filter(e=>String(e.text).trim()&&(!e.off||S.showAll)).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
// 학생 한 명의 근거 목록. 과목이 정해져 있으면 그 과목 것만(“다른 과목도 보기”로 전체).
function evidenceFor(sid=S.studentId){
  if(!sid)return [];
  if(!isSubject())return areaEvidence(sid);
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
  S.reports.filter(r=>r.student_id===sid&&(S.showAll||!S.subject.trim()||sameSubject(r.subject,S.subject)||!r.subject)).forEach(r=>list.push(reportEvidence(r)));
  return list.filter(e=>String(e.text).trim()).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
const isSelected=e=>e.off?S.sel.has(e.ref):!S.unsel.has(e.ref);

async function render(c){
  c.innerHTML=`<div class="page-wrap">
  <div class="page-header">
    <h1 class="page-header-title">생기부 작성</h1>
    <div class="page-header-desc">쌓아 둔 관찰 기록·수행평가를 근거로 문장을 만들고, 문장마다 근거를 붙여 보여 줍니다</div>
  </div>
  <div class="flex items-center gap-2 mb-3" style="flex-wrap:wrap">
    <div class="seg" id="rd-area">${AREAS.map(a=>`<button data-area="${a.key}">${a.label}</button>`).join('')}</div>
    <div class="seg" id="rd-mode"><button data-mode="one">한 명씩</button><button data-mode="many">여러 명 한꺼번에</button></div>
    <div style="flex:1"></div><div id="rd-engine" style="font-size:12.5px;color:var(--text2)"></div>
    <button class="btn btn-secondary btn-sm" id="rd-similar" title="학생들끼리 같거나 비슷한 문장이 있는지 이 PC 안에서 비교합니다. AI를 쓰지 않아 요금이 들지 않습니다">비슷한 문장 찾기</button>
    <button class="btn btn-secondary btn-sm" id="rd-export" title="지금 고른 학급·과목의 생기부 문장을 엑셀 파일로 저장합니다">엑셀로 내보내기</button>
  </div>
  <div id="rd-note" style="font-size:12.5px;color:var(--text2);margin:-4px 0 10px"></div>
  <div class="card" style="padding:16px;display:none" id="rd-batch"></div>
  <div class="grid gap-4" id="rd-one" style="grid-template-columns:repeat(auto-fit,minmax(400px,1fr));align-items:start">
    <div class="card" style="padding:16px" id="rd-left"></div>
    <div class="card" style="padding:16px" id="rd-right"></div>
  </div>
  </div>`;
}

async function init(){
  const [students,observations,assessments,settings,engine,reports,counseling]=await Promise.all([api.getStudents(),api.getObservations({}),api.getAssessments(),api.getAllSettings(),api.recordDraftEngine(),api.getReports?api.getReports({}):[],api.getCounseling?api.getCounseling({}).catch(()=>[]):[]]);
  S.counseling=counseling||[];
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
  if(!S.club)S.club=String(settings.record_draft_club||'').trim();
  if(AREAS.some(a=>a.key===settings.record_draft_area))S.area=settings.record_draft_area;
  if(settings.record_draft_mode==='many')S.mode='many';
  if(!S.studentId&&classStudents()[0])S.studentId=classStudents()[0].id;
  document.querySelectorAll('#rd-area [data-area]').forEach(b=>b.onclick=()=>setArea(b.dataset.area));
  drawArea();
  document.getElementById('rd-engine').innerHTML=engine&&engine.cloud
    ?`<span class="badge badge-accent">클라우드 AI · ${esc(engine.provider)}</span> 학생 이름·학번은 이 PC에서 가린 뒤 보냅니다`
    :'<span class="badge badge-success">로컬 AI</span> 학생 자료가 이 PC 밖으로 나가지 않습니다';
  try{B.jobs=api.recordDraftBatchList?await api.recordDraftBatchList()||[]:[];}catch{B.jobs=[];}
  document.getElementById('rd-export').onclick=exportExcel;
  document.getElementById('rd-similar').onclick=openSimilar;
  document.querySelectorAll('#rd-mode [data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
  loadDraft();setMode(S.mode);
  if(B.jobs.length){checkJobs();startPoll();}
}
function drawArea(){
  document.querySelectorAll('#rd-area [data-area]').forEach(b=>b.classList.toggle('active',b.dataset.area===S.area));
  const n=document.getElementById('rd-note');n.textContent=A().note||'';n.style.display=A().note?'':'none';
}
// 만드는 중에는 결과가 다른 영역에 저장되지 않게 영역을 바꾸지 못한다.
function setArea(key){
  if(key===S.area)return;
  if(S.busy||B.running||B.creating){toast('문장을 만드는 중에는 영역을 바꿀 수 없습니다','error');return;}
  const saved=(S.drafts[draftKey()]||{}).text||'';
  const dirty=Object.keys(B.edits).length||(S.mode==='one'&&S.studentId&&S.finalText.trim()!==saved.trim());
  if(dirty&&!confirm('고친 문장이 아직 저장되지 않았습니다. 영역을 바꾸면 사라집니다. 바꿀까요?'))return;
  S.area=key;S.target=null;S.showAll=false;B.edits={};B.status={};
  api.setSetting('record_draft_area',key);drawArea();setMode(S.mode);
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
const jobHere=j=>(j.area||'subject')===S.area&&(j.subject||'')===topic();
// 이 영역·과목으로 맡겨 두고 결과를 기다리는 학생이면 그 작업
function pendingJob(id){return B.jobs.find(j=>jobHere(j)&&j.students.includes(id));}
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
// 과목·동아리 이름 칸의 추천 목록
function topics(){return isSubject()?subjects():[...new Set([S.club,...Object.keys(S.drafts).filter(k=>k.split('|')[1]==='club').map(k=>k.split('|').slice(2).join('|'))].filter(Boolean))].sort();}
function subjects(){return [...new Set([...S.observations.map(o=>o.subject),...S.assessments.map(a=>a.subject)].map(s=>String(s||'').trim()).filter(Boolean))].sort();}

function loadDraft(){
  const d=S.drafts[draftKey()];
  S.result=null;S.confirmed=!!(d&&d.confirmed);S.unsel=new Set();S.sel=new Set();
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
    <select class="input" id="rd-stu" style="flex:1;min-width:150px">${studs.map(s=>`<option value="${s.id}" ${s.id===S.studentId?'selected':''}>${S.drafts[keyFor(s.id)]?'✓ ':''}${esc(s.number)}번 ${esc(s.name)}</option>`).join('')||'<option>학생 명단이 비어 있습니다</option>'}</select>
    <button class="btn btn-secondary btn-sm" id="rd-next" title="다음 학생">▶</button>
  </div>
  ${emptyClassHint()}
  ${A().topic?`<div class="flex gap-2 mb-3 items-center">
    <input class="input" id="rd-subject" list="rd-subjects" placeholder="${isSubject()?'과목':'동아리 이름'} (${A().topicEx})" value="${esc(topic())}" style="flex:1">
    <datalist id="rd-subjects">${topics().map(s=>`<option value="${esc(s)}">`).join('')}</datalist>
  </div>`:'<div style="height:10px"></div>'}

  <div class="flex items-center mb-1"><b style="flex:1;font-size:14px">근거 기록 <span style="color:var(--text3);font-weight:400">${ev.filter(isSelected).length}/${ev.length}개 사용</span></b>
    <label style="font-size:12.5px;color:var(--text2)"><input type="checkbox" id="rd-all" ${S.showAll?'checked':''}> ${isSubject()?'다른 과목도 보기':'다른 기록·상담도 보기'}</label></div>
  <div id="rd-ev" style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:10px;padding:4px 8px;margin-bottom:12px">
    ${ev.length?ev.map(e=>`<label style="display:flex;gap:8px;align-items:flex-start;padding:7px 2px;border-bottom:1px solid var(--border);font-size:13.5px;line-height:1.55;cursor:pointer">
      <input type="checkbox" data-ref="${esc(e.ref)}" ${isSelected(e)?'checked':''} style="margin-top:4px">
      <span><span style="color:var(--text3);font-size:12px">${esc(e.kind)}${e.date?' · '+esc(e.date):''}${e.noNote?' · <span style="color:var(--warning)">교사 메모 없음</span>':''}</span><br>${esc(e.report?e.text.slice(0,180)+(e.text.length>180?'…':''):e.text)}</span></label>`).join('')
    :`<div style="padding:12px 4px;font-size:13px;color:var(--text3);line-height:1.6">${stu?isSubject()?`${esc(stu.name)} 학생의 ${S.subject?esc(S.subject)+' ':''}관찰 기록·수행평가·보고서가 아직 없습니다. "관찰 기록", "수행평가", "학생 보고서"에 남겨 두면 여기에 모입니다. 아래 메모나 학생 특성만 골라도 만들 수 있습니다(특성만 고르면 특성 수만큼 짧게 씁니다).`:`${esc(stu.name)} 학생의 ${esc(A().short)} 기록이 아직 없습니다. "관찰 기록"의 교과·영역 칸에 "${esc(A().tagEx)}"라고 적으면 여기에 모입니다. 다른 기록이나 상담 내용을 쓰려면 위의 "다른 기록·상담도 보기"를 켜고 직접 고르세요. 아래 메모나 학생 특성만으로도 만들 수 있습니다.`:'학생을 골라 주세요.'}</div>`}
  </div>

  <b style="font-size:14px">${esc(A().memoTitle)}</b>
  <textarea class="input" id="rd-memo" style="min-height:72px;margin:6px 0 12px;font-size:13.5px" placeholder="${esc(A().memoEx)}">${esc(S.memo)}</textarea>

  <div class="flex items-center mb-1"><b style="flex:1;font-size:14px">학생 특성 <span style="color:var(--text3);font-weight:400">${S.traits.size?S.traits.size+'개 선택':'누르면 반영돼요'}</span></b></div>
  <div id="rd-traits" style="margin-bottom:8px">${Object.entries(A().traits).map(([g,list])=>`<div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:4px 0"><span style="font-size:12px;color:var(--text3);width:62px">${g}</span>${list.map(t=>chip(t,g==='지원 필요')).join('')}</div>`).join('')}
    <div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:4px 0"><span style="font-size:12px;color:var(--text3);width:62px">직접 추가</span>${[...S.traits].filter(t=>!Object.values(A().traits).flat().includes(t)).map(t=>chip(t)).join('')}<input class="input" id="rd-trait-add" placeholder="입력 후 Enter" style="width:140px;min-height:30px;font-size:13px"></div></div>

  <div class="flex items-center gap-2" style="margin:12px 0 4px"><b style="font-size:14px;flex:1">분량</b><span id="rd-target-label" style="font-size:13px;color:var(--text2)"></span></div>
  <input type="range" id="rd-target" min="450" max="${maxBytes()}" step="30" value="${target()}" style="width:100%">

  <details style="margin-top:10px"><summary style="cursor:pointer;font-size:14px;font-weight:600">내 문체 ${S.style?'<span class="badge badge-accent">설정됨</span>':''}</summary>
    <div style="font-size:12.5px;color:var(--text3);margin:6px 0">예전에 직접 쓴 생기부 문장 2~3개를 붙여 넣으면 그 말투를 따라 씁니다. 내용은 가져오지 않습니다. 한 번 넣으면 저장됩니다.</div>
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
  if($('rd-subject'))$('rd-subject').onchange=e=>{setTopic(e.target.value);loadDraft();drawLeft();drawRight();};
  $('rd-all').onchange=e=>{S.showAll=e.target.checked;drawLeft();};
  document.querySelectorAll('#rd-ev input[data-ref]').forEach(cb=>cb.onchange=()=>{const r=cb.dataset.ref;if(cb.checked){S.unsel.delete(r);S.sel.add(r);}else{S.unsel.add(r);S.sel.delete(r);}drawLeft();});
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
  return {area:S.area,subject:topic(),evidence:ev.map(e=>({ref:e.ref,kind:e.sendKind,date:e.date,text:e.text})),memo:S.memo,traits:[...S.traits],style:S.style,targetBytes:tone==='shorter'?Math.max(450,target()-300):target(),maxChars:maxChars(),tone};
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
  if(S.area==='club'&&topicMissing())return;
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
    S.drafts[forKey]={text:r.text,memo:S.memo,traits:[...S.traits],subject:topic(),area:S.area,confirmed:false,savedAt:stamp(),savedTs:Date.now()};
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
      <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:8px">${stu?esc(stu.number+'번 '+stu.name):'학생'} · ${esc(topicLabel())}</div>
      1. 왼쪽에서 근거 기록을 고르고, 메모와 특성을 더합니다.<br>2. <b>문장 만들기</b>를 누르면 문장마다 어떤 기록에서 왔는지 표시됩니다.<br>3. 기재요령 점검 결과를 보고 고친 뒤, 실제 활동과 맞는지 확인하면 복사·저장할 수 있습니다.</div>`;
    return;
  }
  const sentences=S.result?S.result.sentences:[];
  const noEv=sentences.filter(s=>!s.evidence.length).length;
  right.innerHTML=`
  <div class="flex items-center gap-2 mb-2"><div class="card-title" style="margin:0;flex:1">${stu?esc(stu.number+'번 '+stu.name):''} · ${esc(topicLabel())}</div>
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
  const r=R.check(S.finalText,{area:S.area,maxChars:maxChars(),schoolName:updateCheck.school.name,extraTerms:updateCheck.school.terms});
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
  S.drafts[draftKey()]={text,memo:S.memo,traits:[...S.traits],subject:topic(),area:S.area,confirmed:S.confirmed,savedAt:stamp(),savedTs:Date.now()};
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
  const ev=evidenceFor(id).filter(e=>!e.off);const c={관찰:0,수행평가:0,보고서:0};
  ev.forEach(e=>{const k=e.kind.split(' · ')[0];c[k]=(c[k]||0)+1;});
  const d=S.drafts[keyFor(id)],tr=traitsOf(id).length;
  return {total:ev.length+(d&&(d.memo||'').trim()?1:0)+(tr?1:0),c,traits:tr};
}
function payloadFor(id){
  const d=S.drafts[keyFor(id)]||{};
  return {area:S.area,subject:topic(),evidence:evidenceFor(id).filter(e=>!e.off).map(e=>({ref:e.ref,kind:e.sendKind,date:e.date,text:e.text})),memo:d.memo||'',traits:traitsOf(id),style:S.style,targetBytes:target(),maxChars:maxChars()};
}
const rowText=id=>B.edits[id]!=null?B.edits[id]:(S.drafts[keyFor(id)]||{}).text||'';
function checkOf(text){return R.check(text,{area:S.area,maxChars:maxChars(),schoolName:S.school.name,extraTerms:S.school.terms});}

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
    ${A().topic?`<input class="input" id="rb-subject" list="rb-subjects" placeholder="${isSubject()?'과목':'동아리 이름'} (${A().topicEx})" value="${esc(topic())}" style="width:180px" ${B.running?'disabled':''}>
    <datalist id="rb-subjects">${topics().map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`:''}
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
  ${!A().topic||topic()?'':`<div style="font-size:13px;color:var(--warning);margin-bottom:8px">${isSubject()?'과목을 먼저 입력하세요. 과목별로 근거를 모으고 저장합니다.':'동아리 이름을 먼저 입력하세요. 동아리별로 저장합니다. 부원이 여러 학급이면 "전체 학급"에서 부원만 골라 주세요.'}</div>`}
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
  const known=Object.values(A().traits).flat();
  const body=()=>Object.entries(A().traits).map(([g,list])=>`<div class="flex gap-2 items-center" style="flex-wrap:wrap;margin:6px 0"><span style="font-size:12px;color:var(--text3);width:62px">${g}</span>${list.map(t=>pickChip(t,g==='지원 필요')).join('')}</div>`).join('')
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
  if($('rb-subject'))$('rb-subject').onchange=e=>{
    if(Object.keys(B.edits).length&&!confirm(`고친 문장이 아직 저장되지 않았습니다. ${isSubject()?'과목':'동아리'}을(를) 바꾸면 사라집니다. 바꿀까요?`)){e.target.value=topic();return;}
    setTopic(e.target.value);B.edits={};B.status={};defaultSel();drawBatch();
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
// ── 학생끼리 비슷한 문장 찾기(AI 없이 PC 안에서) ─────────
const Q={all:true,areas:false,level:'all',res:null,docs:[],edit:null,
  ai:null}; // ai: AI로 고친 결과 { running, stop, done, total, note, list:[{item, name, text, issue, pick}] } — 창을 닫아도 남겨 둔다(요금이 든 결과라서)
const LEVEL_STYLE={same:['var(--danger-l)','var(--danger)'],near:['var(--danger-l)','var(--danger)'],similar:['var(--warning-l)','var(--warning)'],phrase:['var(--bg2)','var(--text2)']};
// 지금 화면에 보이는 글(고치고 저장하지 않은 것까지)
function liveText(key){
  const id=+key.split('|')[0];
  if(key===keyFor(id)){if(S.mode==='one'&&id===S.studentId)return S.finalText;if(B.edits[id]!=null)return B.edits[id];}
  return (S.drafts[key]||{}).text||'';
}
function similarDocs(){
  const here=classStudents(),byId=new Map((Q.all?S.students:here).map(s=>[s.id,s]));
  const keys=new Set(Object.keys(S.drafts));here.forEach(s=>keys.add(keyFor(s.id)));
  return [...keys].map(key=>{
    const [id,area,...rest]=key.split('|'),student=byId.get(+id),name=rest.join('|');
    if(!student||(!Q.areas&&(area!==S.area||name!==topic())))return null;
    const a=AREAS.find(x=>x.key===area);if(!a)return null;
    return {key,studentId:student.id,student,where:[a.label,name].filter(Boolean).join(' · '),text:liveText(key)};
  }).filter(d=>d&&d.text.trim());
}
function openSimilar(){
  if(S.busy||B.running||B.creating){toast('문장을 만드는 중에는 비교할 수 없습니다. 끝난 뒤 눌러 주세요','error');return;}
  if(!Q.ai)Q.edit=null;
  showModal(`<div class="modal-header"><span class="modal-title">학생끼리 비슷한 문장 찾기</span><button class="modal-close" data-close>✕</button></div>
  <div class="modal-body" style="max-height:60vh;overflow:auto">
    <div class="flex gap-2 items-center" style="flex-wrap:wrap;margin-bottom:8px">
      <select class="input" id="qs-who" style="width:auto"><option value="all">전체 학생</option>${S.cls?`<option value="cls">${esc(S.cls===NO_CLASS?'학급 미지정':S.cls)}만</option>`:''}</select>
      <select class="input" id="qs-area" style="width:auto"><option value="here">${esc(topic()?`${A().label} · ${topic()}`:A().label)}</option><option value="all">모든 영역·과목</option></select>
      <select class="input" id="qs-level" style="width:auto"><option value="all">비슷한 것 모두</option><option value="strict">같거나 거의 같은 것만</option></select>
    </div>
    <div id="qs-out"></div>
  </div>
  <div class="modal-footer"><span style="flex:1;font-size:12px;color:var(--text3)">글자를 비교합니다. 뜻은 같지만 말이 다른 문장은 찾지 못합니다.</span><button class="btn btn-secondary" data-close>닫기</button></div>`);
  const box=document.getElementById('qs-out').closest('.modal');if(box)box.style.maxWidth='860px';
  if(!S.cls)Q.all=true;
  const w=document.getElementById('qs-who'),a=document.getElementById('qs-area'),l=document.getElementById('qs-level');
  w.value=Q.all?'all':'cls';a.value=Q.areas?'all':'here';l.value=Q.level;
  w.onchange=()=>{Q.all=w.value==='all';return runSimilar();};
  a.onchange=()=>{Q.areas=a.value==='all';return runSimilar();};
  l.onchange=()=>{Q.level=l.value;Q.edit=null;drawSimilar();};
  if(Q.ai){drawSimilar();return;}
  return runSimilar();
}
async function runSimilar(){
  Q.edit=null;
  const out=document.getElementById('qs-out');if(!out)return;
  out.innerHTML='<div style="padding:24px;text-align:center;color:var(--text2)">비교하는 중…</div>';
  await sleep(30); // "비교하는 중"이 먼저 보이게
  Q.docs=similarDocs();Q.res=window.RecordSimilarity.findSimilar(Q.docs);
  drawSimilar();
}
function markCommon(text,other){
  let at=0,out='';
  window.RecordSimilarity.commonRanges(text,other).forEach(([a,b])=>{out+=esc(text.slice(at,a))+`<mark style="background:var(--warning-l);color:inherit;border-radius:3px">${esc(text.slice(a,b))}</mark>`;at=b;});
  return out+esc(text.slice(at));
}
const docName=d=>`${!S.cls||Q.all?(d.student.class_group?d.student.class_group+' ':''):''}${d.student.number}번 ${d.student.name}`;
const SHOW=100;
function visibleGroups(){
  const strict=x=>x==='same'||x==='near';
  return Q.res.groups.map((g,gi)=>({...g,gi,items:g.items.map((it,ii)=>({...it,ii})).filter((it,i)=>!i||Q.level==='all'||strict(it.level))})).filter(g=>g.items.length>1);
}
// 묶음마다 한 문장은 그대로 두고 나머지를 고친다. 남길 문장은 교사가 이미 확인한 글의 것을 먼저 고른다.
function rewriteTargets(groups){
  const id=it=>it.doc.key+':'+it.start,out=new Map();
  groups.forEach(g=>{
    const keep=g.items.find(it=>!out.has(id(it))&&(S.drafts[it.doc.key]||{}).confirmed)||g.items.find(it=>!out.has(id(it)));
    g.items.forEach(it=>{if(it!==keep)out.set(id(it),{item:it,group:g});});
  });
  return [...out.values()];
}
// 다른 영역·과목 글의 근거도 그 영역 기준으로 모은다(잠깐 바꿨다가 바로 되돌림).
function payloadOf(key){
  const [id,area,...rest]=key.split('|'),name=rest.join('|'),was={area:S.area,subject:S.subject,club:S.club,showAll:S.showAll};
  try{S.area=area;S.showAll=false;if(area==='subject')S.subject=name;else if(area==='club')S.club=name;return payloadFor(+id);}
  finally{Object.assign(S,was);}
}
const roomFor=(item,text)=>{const area=item.doc.key.split('|')[1];return R.AREAS.find(a=>a.key===area).maxChars*3-(R.neisBytes(text)-R.neisBytes(item.text));};
// 문장 하나를 AI에 맡긴다. near: 먼저 피할 문장, ready: 이미 고쳐 둔 다른 학생 문장
async function askRewrite(item,near,ready){
  const full=liveText(item.doc.key),mine=item.doc.studentId;
  const rest=Q.docs.filter(d=>d.studentId!==mine).flatMap(d=>window.RecordSimilarity.splitSentences(d.text).map(x=>x.text));
  const others=[...new Set([...ready,...near,...rest])];
  const req={payload:payloadOf(item.doc.key),sentence:item.text,context:full.slice(0,item.start)+full.slice(item.end),others,maxBytes:roomFor(item,full)};
  for(let attempt=0;;attempt++){
    let r;try{r=await api.recordSentenceRewrite(req);}catch(e){r={error:e.message};}
    if(r.error&&!FATAL.test(r.error)&&/한도|429|rate|잠시 뒤|quota/i.test(r.error)&&attempt<2&&!(Q.ai&&Q.ai.stop)){if(Q.ai){Q.ai.note=`사용 한도에 걸려 ${20*(attempt+1)}초 쉬는 중`;drawSimilar();}await sleep(20000*(attempt+1));if(Q.ai)Q.ai.note='';continue;}
    return r;
  }
}
async function rewriteAll(){
  if(Q.ai)return;
  const targets=rewriteTargets(visibleGroups().slice(0,SHOW));if(!targets.length)return;
  const cloud=S.engine&&S.engine.cloud;
  if(!confirm([`겹치는 문장 ${targets.length}개를 AI로 고칩니다.`,'· 묶음마다 한 학생의 문장은 그대로 두고 나머지만 고칩니다.','· 바로 저장하지 않습니다. 고친 문장을 보고 고른 것만 저장합니다.',cloud?'· 문장마다 AI에 1~3번 묻고, 그만큼 요금이 듭니다. 학생 이름·학번은 가린 뒤 보냅니다.':'· 로컬 AI로 고치므로 요금은 없고 시간이 걸립니다.'].join('\n')))return;
  const ai=Q.ai={running:true,stop:false,done:0,total:targets.length,note:'',list:[]};Q.edit=null;drawSimilar();
  // 앞에서 고친 문장과도 겹치지 않게 한 문장씩 차례로 맡긴다.
  for(const {item,group} of targets){
    if(ai.stop)break;
    const ready=ai.list.filter(x=>x.text&&x.item.doc.studentId!==item.doc.studentId).map(x=>x.text).reverse();
    const near=group.items.filter(o=>o.doc.studentId!==item.doc.studentId).map(o=>o.text);
    // 피할 문장 앞자리(AI에 실제로 보이는 6개)에 겹친 원문과 방금 고친 문장이 함께 들어가게 섞는다
    const mix=[...near.slice(0,2),...ai.list.filter(x=>x.text&&x.group===group).slice(-4).map(x=>x.text)];
    const r=await askRewrite(item,[...near,...ready],mix);
    if(r.error){ai.note=r.error;if(FATAL.test(r.error)||ai.list.length===0&&ai.done===0){ai.stop=true;break;}}
    ai.done++;
    ai.list.push({item,group,text:r.text||'',issue:r.error||r.issue||'',pick:!!r.text&&!r.issue});
    drawSimilar();
  }
  ai.running=false;
  if(!ai.list.length){const n=ai.note;Q.ai=null;toast(n||'멈췄습니다',n?'error':undefined,6000);return runSimilar();}
  drawSimilar();
  if(!document.getElementById('qs-out'))toast('AI가 겹치는 문장을 다 고쳤습니다. "비슷한 문장 찾기"를 눌러 확인해 주세요','success',5000);
}
function drawRewrites(out){
  const ai=Q.ai,picked=ai.list.filter(x=>x.pick&&x.text.trim()).length,scroll=out.parentElement?out.parentElement.scrollTop:0;
  const head=ai.running?`<div class="flex items-center gap-2" style="margin-bottom:10px"><span style="flex:1;font-size:13.5px">AI가 고치는 중… <b>${ai.done}/${ai.total}</b>${ai.note?` · <span style="color:var(--warning)">${esc(ai.note)}</span>`:''}</span><button class="btn btn-secondary btn-sm" id="qa-stop" ${ai.stop?'disabled':''}>${ai.stop?'멈추는 중…':'멈추기'}</button></div>`
   :`<div style="font-size:13px;color:var(--text2);margin-bottom:8px;line-height:1.6">${ai.done<ai.total?`<span style="color:var(--warning)">${ai.total}개 중 ${ai.done}개까지 고쳤습니다${ai.note?` · ${esc(ai.note)}`:''}.</span> `:''}아직 저장하지 않았습니다. 학생의 실제 모습과 맞는지 읽고, 저장할 문장만 골라 주세요. 고친 문장은 직접 손볼 수 있습니다.</div>
    <div class="flex items-center gap-2" style="margin-bottom:10px"><button class="btn btn-secondary btn-sm" id="qa-all">모두 고르기</button><button class="btn btn-secondary btn-sm" id="qa-none">선택 해제</button><span style="flex:1"></span><button class="btn btn-secondary btn-sm" id="qa-drop">저장 안 함</button><button class="btn btn-primary btn-sm" id="qa-save" ${picked?'':'disabled'}>고른 ${picked}개 저장</button></div>`;
  out.innerHTML=head+ai.list.map((x,i)=>`<div style="border:1px solid var(--border);border-radius:10px;padding:8px 12px;margin-bottom:8px">
    <label class="flex items-center gap-2" style="font-size:12.5px;cursor:pointer"><input type="checkbox" class="qa-pick" data-i="${i}" ${x.pick?'checked':''} ${ai.running||!x.text?'disabled':''}><b>${esc(docName(x.item.doc))}</b>${Q.areas?`<span style="color:var(--text2)">${esc(x.item.doc.where)}</span>`:''}<span style="flex:1"></span>${x.issue?`<span style="color:var(--warning)">${esc(x.issue)}</span>`:'<span style="color:var(--success)">겹치지 않음</span>'}</label>
    <div style="font-size:12.5px;line-height:1.6;color:var(--text3);margin:4px 0">원래: ${esc(x.item.text)}</div>
    ${x.text?`<textarea class="input qa-text" data-i="${i}" style="min-height:60px;font-size:13.5px;line-height:1.6;width:100%" ${ai.running?'disabled':''}>${esc(x.text)}</textarea>`:'<div style="font-size:13px;color:var(--text2)">고치지 못했습니다. 저장한 뒤 목록에서 직접 고쳐 주세요.</div>'}</div>`).join('');
  if(out.parentElement)out.parentElement.scrollTop=scroll;
  const $=id=>document.getElementById(id);
  if($('qa-stop'))$('qa-stop').onclick=()=>{ai.stop=true;drawSimilar();};
  if(ai.running)return;
  out.querySelectorAll('.qa-pick').forEach(c=>c.onchange=()=>{ai.list[+c.dataset.i].pick=c.checked;drawSimilar();});
  out.querySelectorAll('.qa-text').forEach(t=>t.onchange=t.oninput=()=>{ai.list[+t.dataset.i].text=t.value;});
  $('qa-all').onclick=()=>{ai.list.forEach(x=>{x.pick=!!x.text;});drawSimilar();};
  $('qa-none').onclick=()=>{ai.list.forEach(x=>{x.pick=false;});drawSimilar();};
  $('qa-drop').onclick=()=>{if(!confirm('AI가 고친 문장을 모두 버릴까요? 다시 만들면 요금이 또 듭니다.'))return;Q.ai=null;return runSimilar();};
  $('qa-save').onclick=saveRewrites;
}
async function saveRewrites(){
  const chosen=Q.ai.list.filter(x=>x.pick&&x.text.trim()),byKey=new Map();
  chosen.forEach(x=>{const k=x.item.doc.key;if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push({item:x.item,next:x.text});});
  let saved=0,stale=0,over=0;
  for(const [key,edits] of byKey){const r=replaceSentences(key,edits);if(!r.ok){stale+=edits.length;continue;}saved+=edits.length;if(r.length.over)over++;}
  await saveDrafts();redrawBehind();Q.ai=null;
  toast([`${saved}개 문장을 저장했습니다`,stale?`그사이 글이 바뀐 ${stale}개는 건너뜀`:'',over?`글자수를 넘은 학생 ${over}명`:''].filter(Boolean).join(' · '),stale||over?'error':'success',5000);
  return runSimilar();
}
function drawSimilar(){
  const out=document.getElementById('qs-out');if(!out||!Q.res)return;
  ['qs-who','qs-area','qs-level'].forEach(id=>{const el=document.getElementById(id);if(el)el.disabled=!!Q.ai;});
  if(Q.ai){drawRewrites(out);return;}
  const LV=window.RecordSimilarity.LEVELS,groups=visibleGroups();
  const people=new Set(groups.flatMap(g=>g.items.map(i=>i.doc.studentId))).size,writers=new Set(Q.docs.map(d=>d.studentId)).size;
  if(writers<2){out.innerHTML=`<div style="padding:24px;text-align:center;color:var(--text2)">비교하려면 문장이 있는 학생이 2명 이상이어야 합니다(지금 ${writers}명).</div>`;return;}
  out.innerHTML=`<div style="font-size:13.5px;margin-bottom:8px">${writers}명의 문장 ${fmt(Q.res.sentences)}개를 비교했습니다. ${groups.length?`<b style="color:var(--danger)">겹치는 문장 ${groups.length}묶음 · 학생 ${people}명</b>`:'<b style="color:var(--success)">겹치는 문장이 없습니다.</b>'}${groups.length?` <button class="btn btn-primary btn-sm" id="qs-ai-all" style="margin-left:8px" title="묶음마다 한 학생의 문장은 두고 나머지를 AI로 고칩니다. 저장하기 전에 보여 드립니다">AI로 모두 고치기 (${rewriteTargets(groups.slice(0,SHOW)).length}개)</button>`:''}</div>`
   +groups.slice(0,SHOW).map(g=>{const [bg,fg]=LEVEL_STYLE[g.level];return `<div style="border:1px solid var(--border);border-radius:10px;padding:8px 12px;margin-bottom:10px">
    <div style="margin-bottom:2px"><span style="font-size:12px;background:${bg};color:${fg};border-radius:6px;padding:2px 8px;font-weight:600">${LV[g.level]}</span> <span style="font-size:12.5px;color:var(--text2)">학생 ${new Set(g.items.map(i=>i.doc.studentId)).size}명</span></div>
    ${g.items.map((it,i)=>{const id=`${g.gi}:${it.ii}`,ed=Q.edit===id;return `<div style="padding:7px 0;${i?'border-top:1px solid var(--border)':''}">
      <div class="flex gap-2 items-center" style="font-size:12.5px;color:var(--text2)"><b style="color:var(--text)">${esc(docName(it.doc))}</b>${Q.areas?`<span>${esc(it.doc.where)}</span>`:''}${i&&it.level!=='phrase'&&it.level!=='same'?`<span>${Math.round(it.score*100)}% 같음</span>`:''}<span style="flex:1"></span>${ed?'':`<button class="btn btn-secondary btn-xs qs-edit" data-id="${id}">고치기</button>`}</div>
      ${ed?`<textarea class="input" id="qs-text" style="min-height:70px;margin:6px 0 4px;font-size:13.5px;line-height:1.6">${esc(it.text)}</textarea>
        <div class="flex gap-2 items-center"><span id="qs-live" style="flex:1;font-size:12.5px"></span><button class="btn btn-secondary btn-xs" id="qs-ai">AI로 고치기</button><button class="btn btn-secondary btn-xs" id="qs-cancel">취소</button><button class="btn btn-primary btn-xs" id="qs-save">저장</button></div>`
       :`<div style="font-size:13.5px;line-height:1.65;margin-top:2px">${markCommon(it.text,g.items[i?0:1].text)}</div>`}</div>`;}).join('')}</div>`;}).join('')
   +(groups.length>SHOW?`<div style="font-size:12.5px;color:var(--text2)">많이 겹치는 ${SHOW}묶음만 보여 줍니다. 고치고 나면 나머지가 나옵니다.</div>`:'');
  if(document.getElementById('qs-ai-all'))document.getElementById('qs-ai-all').onclick=rewriteAll;
  out.querySelectorAll('.qs-edit').forEach(b=>b.onclick=()=>{
    const t=document.getElementById('qs-text');
    if(t&&t.value!==t.defaultValue&&!confirm('고치던 문장을 저장하지 않고 넘어갈까요?'))return;
    Q.edit=b.dataset.id;drawSimilar();
  });
  if(!Q.edit||!document.getElementById('qs-text'))return;
  const [gi,ii]=Q.edit.split(':').map(Number),item=Q.res.groups[gi].items[ii],ta=document.getElementById('qs-text');
  const others=window.RecordSimilarity.sentencesOf(Q.docs.filter(d=>d.studentId!==item.doc.studentId));
  const live=()=>{
    const el=document.getElementById('qs-live');if(!el)return;
    const hit=window.RecordSimilarity.stillSimilar(ta.value,item.doc.studentId,others);
    el.innerHTML=!ta.value.trim()?'<span style="color:var(--warning)">비워 두고 저장하면 이 문장을 지웁니다</span>':hit?`<span style="color:var(--danger)">${LV[hit.level]} · ${esc(docName(hit.doc))}</span>`:'<span style="color:var(--success)">이제 겹치지 않습니다</span>';
  };
  let timer;ta.oninput=()=>{clearTimeout(timer);timer=setTimeout(live,200);};live();ta.focus();
  document.getElementById('qs-ai').onclick=async e=>{
    const btn=e.currentTarget||document.getElementById('qs-ai'),sv=document.getElementById('qs-save');
    btn.disabled=sv.disabled=true;btn.textContent='고치는 중…';
    const near=Q.res.groups[gi].items.filter(o=>o.doc.studentId!==item.doc.studentId).map(o=>o.text);
    const r=await askRewrite(item,near,[]);
    btn.disabled=sv.disabled=false;btn.textContent='AI로 다시 고치기';
    if(!document.body.contains(ta))return;
    if(!r.text){toast(r.error||r.issue||'고치지 못했습니다','error',5000);return;}
    ta.value=r.text;live();
  };
  document.getElementById('qs-cancel').onclick=()=>{Q.edit=null;drawSimilar();};
  document.getElementById('qs-save').onclick=()=>saveSimilar(item,ta.value);
}
// 고친 문장만 그 학생 글에서 바꾼다(뒤에서부터 바꿔 앞 문장의 자리가 밀리지 않게). 글이 바뀌었으니 교사 확인은 다시 받는다.
function replaceSentences(key,edits){
  const now=liveText(key),id=+key.split('|')[0],[,area,...rest]=key.split('|');
  if(edits.some(({item})=>now.slice(item.start,item.end)!==item.text))return {ok:false,stale:true};
  let text=now;
  [...edits].sort((x,y)=>y.item.start-x.item.start).forEach(({item,next})=>{text=text.slice(0,item.start)+next.replace(/\s+/g,' ').trim()+text.slice(item.end);});
  text=text.replace(/ {2,}/g,' ').trim();
  if(!text)return {ok:false};
  S.drafts[key]={memo:'',traits:[],...S.drafts[key],text,subject:rest.join('|'),area,confirmed:false,savedAt:stamp(),savedTs:Date.now()};
  if(key===keyFor(id)){delete B.edits[id];if(S.mode==='one'&&id===S.studentId){S.finalText=text;S.result=null;S.confirmed=false;}}
  return {ok:true,length:R.check(text,{area,maxChars:R.AREAS.find(a=>a.key===area).maxChars}).length};
}
function redrawBehind(){if(S.mode==='many')drawBatch();else{drawLeft();drawRight();}}
async function saveSimilar(item,next){
  const r=replaceSentences(item.doc.key,[{item,next}]);
  if(!r.ok){toast(r.stale?'그사이 이 학생의 글이 바뀌어 다시 비교합니다':'마지막 남은 문장은 지울 수 없습니다','error',4000);return r.stale?runSimilar():undefined;}
  await saveDrafts();redrawBehind();
  const L=r.length;
  toast(L.over?`저장했지만 글자수를 넘었습니다(${fmt(L.bytes)}/${fmt(L.maxBytes)}Byte)`:`저장했습니다(${fmt(L.bytes)}Byte)`,L.over?'error':'success',3500);
  return runSimilar();
}

// ── 엑셀로 내보내기 ─────────────────────────────────────
// 지금 고른 학급·과목의 학생 모두. 화면에서 고치고 아직 저장하지 않은 글도 보이는 그대로 담는다.
function exportRows(){
  return classStudents().map(st=>{
    const d=S.drafts[keyFor(st.id)],saved=(d&&d.text)||'';
    const text=String(S.mode==='one'&&st.id===S.studentId?S.finalText:rowText(st.id)).trim();
    const base={class_group:st.class_group||'',number:st.number,name:st.name,subject:topic()||A().label,text};
    if(!text)return {...base,state:'문장 없음'};
    const r=checkOf(text),bad=r.issues.filter(i=>i.severity!=='info').map(i=>`${i.label}: ${i.match}`),dirty=text!==saved.trim();
    if(r.length.over)bad.unshift('글자수 초과');
    return {...base,bytes:r.length.bytes,chars:r.length.chars,state:!dirty&&d.confirmed?'확인함':'확인 필요',check:bad.length?bad.join('\n'):'통과',savedAt:dirty?'저장 안 됨':d.savedAt||''};
  });
}
async function exportExcel(){
  if(topicMissing())return;
  const rows=exportRows(),made=rows.filter(r=>r.text);
  if(!made.length){toast(`내보낼 문장이 없습니다. 이 학급의 ${A().short} 문장을 먼저 만들어 주세요`,'error',4000);return;}
  const r=await api.recordDraftExport({rows,nameParts:['생기부',S.cls===NO_CLASS?'학급 미지정':S.cls||'전체 학급',A().short,topic()],titles:isSubject()?{}:{subject:A().topic||'영역',text:A().title}});
  if(r.canceled)return;
  if(r.error){toast(r.error,'error',5000);return;}
  const need=made.filter(x=>x.state!=='확인함').length;
  toast(`${made.length}명 문장을 엑셀로 저장했습니다${need?` · 교사 확인이 필요한 학생 ${need}명`:''}`,'success',4000);
}
async function saveAll(){
  const ids=Object.keys(B.edits).map(Number);if(!ids.length)return;
  ids.forEach(id=>{
    const prev=S.drafts[keyFor(id)]||{};const text=String(B.edits[id]).trim();
    if(!text){delete S.drafts[keyFor(id)];return;}
    S.drafts[keyFor(id)]={...prev,text,subject:topic(),area:S.area,confirmed:false,savedAt:stamp(),savedTs:Date.now()};
  });
  B.edits={};await saveDrafts();toast(`${ids.length}명 저장했습니다`,'success');drawBatch();
}
async function runBatch(){
  if(B.running)return;
  if(topicMissing())return;
  const studs=classStudents();
  const ids=studs.filter(s=>B.sel.has(s.id)).map(s=>s.id);
  if(!ids.length)return;
  const redo=ids.filter(id=>S.drafts[keyFor(id)]).length;
  const lost=ids.filter(id=>B.edits[id]!=null).length;
  const msg=[`${ids.length}명의 ${workName()} 문장을 만듭니다.`,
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
    S.drafts[keyFor(id)]={text:r.text,memo:prev.memo||'',traits:p.traits,subject:topic(),area:S.area,confirmed:false,savedAt:stamp(),savedTs:Date.now()};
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
    <b style="color:var(--accent-d)">싸게 만드는 중</b><span>${esc([(AREAS.find(a=>a.key===(j.area||'subject'))||AREAS[0]).label,j.subject].filter(Boolean).join(' · '))} · ${j.students.length}명 · ${esc(j.provider==='gemini'?'Gemini':'Claude')} · ${hm(j.createdAt)}에 맡김${j.checkedAt?` · ${hm(j.checkedAt)} 확인`:''}</span>
    ${B.jobNote[j.id]?`<span style="color:var(--warning)">${esc(B.jobNote[j.id])}</span>`:''}
    <span style="flex:1"></span>
    <button class="btn btn-secondary btn-xs" data-job-check="${esc(j.id)}" ${B.checking?'disabled':''}>${B.checking?'확인 중…':'지금 확인'}</button>
    <button class="btn btn-secondary btn-xs" data-job-cancel="${esc(j.id)}">취소</button></div>`).join('')}
    <div style="font-size:12px;color:var(--text2);margin-top:2px">보통 몇 분, 길게는 24시간 안에 끝납니다. 이 화면을 열어 두면 1분마다, 나중에 다시 열면 바로 확인해 저장합니다.</div></div>`;
}
async function runCheap(){
  if(B.running||B.creating)return;
  if(topicMissing())return;
  const ids=classStudents().filter(s=>B.sel.has(s.id)&&!pendingJob(s.id)).map(s=>s.id);
  if(!ids.length)return;
  const redo=ids.filter(id=>S.drafts[keyFor(id)]).length;
  const name=S.engine.provider==='gemini'?'Gemini':'Claude';
  const msg=[`${ids.length}명의 ${workName()} 문장을 ${name} 배치로 맡깁니다.`,
    '· 요금은 바로 만들기의 약 절반입니다.',
    '· 결과는 보통 몇 분, 길게는 24시간 안에 옵니다. 이 화면을 열어 두거나 나중에 다시 열면 자동으로 받아 저장합니다.',
    '· 학생 이름·학번은 이 PC에서 가린 뒤 보냅니다.',
    redo?`· 이미 저장된 ${redo}명은 결과가 오면 새 문장으로 바뀝니다(맡긴 뒤 직접 고쳐 저장한 학생은 그대로 둡니다).`:''].filter(Boolean).join('\n');
  if(!confirm(msg))return;
  B.creating=true;drawBatch();
  let r;
  try{r=await api.recordDraftBatchCreate({area:S.area,subject:topic(),entries:ids.map(id=>({studentId:id,payload:payloadFor(id)}))});}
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
      if(jobHere(j))(r.saved||[]).forEach(id=>{const d=S.drafts[keyFor(id)];B.status[id]={state:'done',noEv:d&&d.noEvidence||0};});
      if(jobHere(j))(r.failed||[]).forEach(f=>{B.status[f.studentId]={state:'error',msg:f.error};});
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
