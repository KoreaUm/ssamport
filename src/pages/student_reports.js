(function(){
// 학생 보고서: 학생이 낸 보고서(PDF·워드·한글 .hwpx·텍스트·사진)를 글로 바꿔 학생별로 모아 둔다.
// 생기부 작성 화면에서 근거로 쓴다. 원본 파일은 두지 않고 뽑아낸 글만 이 PC에 저장한다.
const FILE_EXT=['pdf','docx','hwpx','txt','md','png','jpg','jpeg','webp','bmp','gif','tif','tiff'];
const TYPE_LABEL={pdf:'PDF',docx:'워드',hwpx:'한글',text:'텍스트',image:'사진(OCR)',paste:'붙여넣기',file:'파일'};
const S={students:[],reports:[],cls:'',subject:'',q:'',studentId:null,acts:[],lastAct:'',mySubject:''};
// 보고서 활동(예: 체육 · 멀리뛰기 이론 보고서). 교사가 한 번 만들어 두면 보고서를 넣을 때 눌러서 고른다.
const actKey=a=>`${a.subject}|${a.title}`;
async function saveActs(){await api.setSetting('report_activities',JSON.stringify(S.acts));}
async function rememberAct(key){S.lastAct=key;await api.setSetting('report_last_activity',key);}
// 저장할 때 쓴 과목·제목을 활동 목록에 자동으로 넣고, 다음 보고서를 넣을 때 미리 골라 둔다(학생마다 제목을 다시 치지 않게).
async function autoAct(subject,title){
  if(!title)return;const a={subject,title},k=actKey(a);
  if(!S.acts.some(x=>actKey(x)===k)){S.acts.push(a);await saveActs();}
  if(S.lastAct!==k)await rememberAct(k);
}

function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));}
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const classStudents=()=>S.students.filter(s=>!S.cls||s.class_group===S.cls).sort((a,b)=>(a.number||0)-(b.number||0));
const classes=()=>[...new Set(S.students.map(s=>s.class_group).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
const subjects=()=>[...new Set(S.reports.map(r=>r.subject).filter(Boolean))].sort();
function visibleReports(studentId){
  const q=S.q.trim();
  return S.reports.filter(r=>(!studentId||r.student_id===studentId)&&(!S.subject||r.subject===S.subject)&&(!q||[r.title,r.content,r.teacher_note,r.file_name].join(' ').includes(q)));
}
const stuLabel=s=>s?`${s.class_group?s.class_group+' ':''}${s.number}번 ${s.name}`:'';

async function render(c){
  c.innerHTML=`<div class="page-wrap">
  <div class="page-header">
    <h1 class="page-header-title">학생 보고서</h1>
    <div class="page-header-desc">학생이 낸 보고서를 학생별로 모아 두고, 생기부 작성 때 근거로 씁니다 · 글만 이 PC에 저장</div>
  </div>
  <div class="flex items-center gap-2 mb-3" style="flex-wrap:wrap">
    <select class="input" id="sr-cls" style="width:auto;min-width:120px"></select>
    <select class="input" id="sr-subject" style="width:auto;min-width:120px"></select>
    <input class="input" id="sr-q" placeholder="제목·내용 검색" style="width:200px">
    <div style="flex:1"></div>
    <button class="btn btn-secondary" id="sr-bulk">파일 여러 개 한꺼번에</button>
    <button class="btn btn-primary" id="sr-add">+ 보고서 추가</button>
  </div>
  <div class="grid gap-4" style="grid-template-columns:260px minmax(0,1fr);align-items:start">
    <div class="card" style="padding:8px;max-height:calc(100vh - 230px);overflow:auto" id="sr-students"></div>
    <div class="card" style="padding:16px;min-height:300px" id="sr-list"></div>
  </div>
  </div>`;
}

async function init(){
  S.students=await api.getStudents()||[];
  try{S.acts=JSON.parse(await api.getSetting('report_activities','[]'))||[];}catch{S.acts=[];}
  S.acts=S.acts.filter(a=>a&&String(a.title||'').trim());
  S.lastAct=await api.getSetting('report_last_activity','')||'';
  let profile={};try{profile=await window.schoolProfile.load();}catch{}
  S.mySubject=String(profile.subject||'').trim();
  if(!S.cls&&profile.homeroom&&S.students.some(s=>s.class_group===profile.homeroom))S.cls=profile.homeroom;
  await reload();
  document.getElementById('sr-cls').onchange=e=>{S.cls=e.target.value;S.studentId=null;draw();};
  document.getElementById('sr-subject').onchange=e=>{S.subject=e.target.value;draw();};
  let t;document.getElementById('sr-q').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{S.q=e.target.value;draw();},150);};
  document.getElementById('sr-add').onclick=()=>openEditor({student_id:S.studentId});
  document.getElementById('sr-bulk').onclick=()=>openBulk();
}
async function reload(){S.reports=await api.getReports({})||[];draw();}

function draw(){
  const cls=document.getElementById('sr-cls');if(!cls)return;
  cls.innerHTML=`<option value="">전체 학급</option>${classes().map(c=>`<option ${c===S.cls?'selected':''}>${esc(c)}</option>`).join('')}`;
  document.getElementById('sr-subject').innerHTML=`<option value="">전체 과목</option>${subjects().map(s=>`<option ${s===S.subject?'selected':''}>${esc(s)}</option>`).join('')}`;
  const studs=classStudents();
  const counts={};visibleReports().forEach(r=>counts[r.student_id]=(counts[r.student_id]||0)+1);
  const done=studs.filter(s=>counts[s.id]).length;
  document.getElementById('sr-students').innerHTML=`<div style="padding:6px 8px 8px;font-size:12.5px;color:var(--text2)">보고서 있는 학생 <b>${done}</b>/${studs.length}명</div>
    <button class="sr-stu" data-id="" style="${rowStyle(!S.studentId)}"><span style="flex:1">모든 학생</span><span class="badge badge-gray">${visibleReports().filter(r=>studs.some(s=>s.id===r.student_id)).length}</span></button>
    ${studs.map(s=>`<button class="sr-stu" data-id="${s.id}" style="${rowStyle(S.studentId===s.id)}"><span style="flex:1;${counts[s.id]?'':'color:var(--text3)'}">${esc(s.number)}번 ${esc(s.name)}</span>${counts[s.id]?`<span class="badge badge-accent">${counts[s.id]}</span>`:'<span style="font-size:11.5px;color:var(--text3)">없음</span>'}</button>`).join('')||'<div style="padding:10px;color:var(--text3);font-size:13px">학생 명단이 비어 있습니다.</div>'}`;
  document.querySelectorAll('.sr-stu').forEach(b=>b.onclick=()=>{S.studentId=b.dataset.id?+b.dataset.id:null;draw();});
  drawList();
}
function rowStyle(on){return `display:flex;width:100%;align-items:center;gap:6px;border:none;text-align:left;cursor:pointer;padding:8px 10px;border-radius:8px;font-size:13.5px;background:${on?'var(--accent-l)':'transparent'};color:${on?'var(--accent-d)':'var(--text)'};font-weight:${on?600:400}`;}

function drawList(){
  const box=document.getElementById('sr-list');
  const stu=S.students.find(s=>s.id===S.studentId);
  const ids=new Set(classStudents().map(s=>s.id));
  const list=visibleReports(S.studentId).filter(r=>S.studentId||ids.has(r.student_id));
  box.innerHTML=`<div class="flex items-center gap-2 mb-3"><div class="card-title" style="margin:0;flex:1">${stu?esc(stuLabel(stu)):'모든 학생'} <span style="font-weight:400;color:var(--text3);font-size:13px">${list.length}건</span></div></div>
  <div id="sr-drop" style="border:1.5px dashed var(--border-md);border-radius:12px;padding:14px;text-align:center;font-size:13px;color:var(--text2);margin-bottom:12px">
    ${stu?`<b>${esc(stu.name)}</b> 학생의 보고서 파일을 여기에 끌어다 놓으세요`:'파일을 여기에 끌어다 놓으면 파일 이름으로 학생을 찾아 한꺼번에 넣습니다'} <span style="color:var(--text3)">(PDF·워드·한글 .hwpx·텍스트·사진)</span></div>
  ${list.length?list.map(r=>{const s=S.students.find(x=>x.id===r.student_id);return `<div class="sr-item" data-id="${r.id}" style="border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:10px;cursor:pointer">
    <div class="flex items-center gap-2" style="flex-wrap:wrap"><b style="font-size:14.5px">${esc(r.title||'(제목 없음)')}</b>
      ${r.subject?`<span class="badge badge-accent">${esc(r.subject)}</span>`:''}<span class="badge badge-gray">${esc(TYPE_LABEL[r.source_type]||r.source_type)}</span>
      <span style="flex:1"></span><span style="font-size:12.5px;color:var(--text3)">${S.studentId?'':esc(stuLabel(s))+' · '}${esc(r.date||'')}</span></div>
    <div style="font-size:13px;color:var(--text2);margin-top:6px;line-height:1.6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(String(r.content||'').slice(0,300))}</div>
    ${r.teacher_note?`<div style="font-size:12.5px;margin-top:6px;padding:6px 9px;background:var(--bg);border-radius:7px"><b>교사 메모</b> · ${esc(r.teacher_note)}</div>`:'<div style="font-size:12px;margin-top:6px;color:var(--warning)">교사 평가 메모가 없습니다 · 메모를 남기면 세특 근거가 더 정확해집니다</div>'}
  </div>`;}).join(''):`<div style="padding:30px 10px;text-align:center;color:var(--text3);font-size:14px;line-height:1.8">아직 보고서가 없습니다.<br>위 칸에 파일을 끌어다 놓거나 "+ 보고서 추가"를 누르세요.</div>`}`;
  box.querySelectorAll('.sr-item').forEach(el=>el.onclick=()=>openEditor(S.reports.find(r=>r.id===+el.dataset.id)));
  const drop=document.getElementById('sr-drop');
  drop.ondragover=e=>{e.preventDefault();drop.style.borderColor='var(--accent)';drop.style.background='var(--accent-l)';};
  drop.ondragleave=()=>{drop.style.borderColor='';drop.style.background='';};
  drop.ondrop=e=>{e.preventDefault();drop.style.borderColor='';drop.style.background='';
    const paths=[...e.dataTransfer.files].map(f=>api.getPathForFile(f)).filter(Boolean);
    if(!paths.length){toast('파일 경로를 읽지 못했습니다. "파일 여러 개 한꺼번에"로 골라 주세요','error');return;}
    if(S.studentId&&paths.length===1)openEditor({student_id:S.studentId},paths[0]);
    else openBulk(paths,S.studentId);
  };
}

async function pickFiles(multi){
  const r=await api.showOpenDialog({title:'보고서 파일 고르기',properties:multi?['openFile','multiSelections']:['openFile'],filters:[{name:'보고서',extensions:FILE_EXT}]});
  return r&&!r.canceled?r.filePaths||[]:[];
}

// ── 활동 고르기(보고서 추가·여러 개 넣기 창에서 함께 쓴다) ─────
function actPickerHtml(p){
  return `<div style="margin-bottom:12px"><label style="display:block;margin-bottom:6px">활동 <span style="font-weight:400;color:var(--text3);font-size:12px">누르면 과목과 제목이 채워집니다 · 한 번 저장한 제목은 다음부터 자동으로 채워집니다</span></label>
    <div id="${p}-acts" class="flex gap-2" style="flex-wrap:wrap"></div>
    <div id="${p}-actnew" class="flex gap-2 items-center" style="display:none;margin-top:8px">
      <input class="input" id="${p}-actsub" list="${p}-actsubs" placeholder="과목 (예: 체육)" style="width:150px"><datalist id="${p}-actsubs">${[...new Set([...subjects(),...S.acts.map(a=>a.subject)].filter(Boolean))].map(x=>`<option value="${esc(x)}">`).join('')}</datalist>
      <input class="input" id="${p}-acttitle" placeholder="활동 이름 (예: 멀리뛰기 이론 보고서)" style="flex:1">
      <button class="btn btn-primary btn-xs" id="${p}-actok">저장</button><button class="btn btn-secondary btn-xs" id="${p}-actcancel">취소</button></div></div>`;
}
// subjectInput/titleInput: 채울 입력칸. initial: 처음에 골라 둘 활동 키
function bindActPicker(p,subjectInput,titleInput,initial){
  const $=id=>document.getElementById(id);
  let sel=initial&&S.acts.some(a=>actKey(a)===initial)?initial:'';
  const chip=on=>`border:1px solid ${on?'var(--accent)':'var(--border-md)'};background:${on?'var(--accent-l)':'var(--card)'};color:${on?'var(--accent-d)':'var(--text)'};font-weight:${on?600:400};border-radius:999px;padding:5px 6px 5px 12px;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:4px`;
  const pick=key=>{
    sel=key;const a=S.acts.find(x=>actKey(x)===key);
    if(a){if(a.subject)subjectInput.value=a.subject;titleInput.value=a.title;rememberAct(key);}
    draw();
  };
  const draw=()=>{
    const box=$(p+'-acts');if(!box)return;
    const list=S.acts.slice().sort((a,b)=>a.subject.localeCompare(b.subject,'ko')||a.title.localeCompare(b.title,'ko'));
    box.innerHTML=list.map(a=>{const k=actKey(a);return `<span class="${p}-act" data-k="${esc(k)}" style="${chip(k===sel)}">${a.subject?`<span style="color:var(--text3)">${esc(a.subject)} ·</span>`:''}${esc(a.title)}<button class="${p}-actdel" data-k="${esc(k)}" title="활동 목록에서 지우기(저장된 보고서는 그대로)" style="border:none;background:none;cursor:pointer;color:var(--text3);font-size:12px;padding:0 4px">✕</button></span>`;}).join('')
      +`<button class="btn btn-secondary btn-xs" id="${p}-actadd" style="border-radius:999px">+ 활동 추가</button>`
      +(list.length?'':`<span style="font-size:12.5px;color:var(--text3);align-self:center">제목을 한 번 쓰고 저장하면 여기에 생기고, 다음 학생부터 자동으로 채워집니다</span>`);
    box.querySelectorAll('.'+p+'-act').forEach(el=>el.onclick=e=>{if(e.target.closest('.'+p+'-actdel'))return;pick(el.dataset.k);});
    box.querySelectorAll('.'+p+'-actdel').forEach(b=>b.onclick=async e=>{e.stopPropagation();const a=S.acts.find(x=>actKey(x)===b.dataset.k);
      if(!a||!confirm(`"${a.title}" 활동을 목록에서 지울까요? 이미 저장한 보고서는 그대로 남습니다.`))return;
      S.acts=S.acts.filter(x=>x!==a);if(sel===b.dataset.k)sel='';await saveActs();draw();});
    $(p+'-actadd').onclick=()=>{$(p+'-actnew').style.display='flex';$(p+'-actsub').value=subjectInput.value.trim();$(p+'-acttitle').value=titleInput.value.trim();$(p+'-acttitle').focus();};
  };
  $(p+'-actcancel').onclick=()=>{$(p+'-actnew').style.display='none';};
  const add=async()=>{
    const a={subject:$(p+'-actsub').value.trim(),title:$(p+'-acttitle').value.trim()};
    if(!a.title){toast('활동 이름을 입력해 주세요','error');$(p+'-acttitle').focus();return;}
    if(!S.acts.some(x=>actKey(x)===actKey(a))){S.acts.push(a);await saveActs();}
    $(p+'-actnew').style.display='none';pick(actKey(a));
  };
  $(p+'-actok').onclick=add;
  $(p+'-acttitle').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();add();}};
  // 직접 고쳐 쓰면 고른 표시를 맞춘다
  const sync=()=>{const k=`${subjectInput.value.trim()}|${titleInput.value.trim()}`;const nk=S.acts.some(a=>actKey(a)===k)?k:'';if(nk!==sel){sel=nk;draw();}};
  subjectInput.addEventListener('input',sync);titleInput.addEventListener('input',sync);
  if(sel)pick(sel);else{draw();sync();}
}

// ── 한 건 추가·고치기 ───────────────────────────────────
function openEditor(r,filePath){
  r=r||{};const isEdit=!!r.id;
  const studs=S.students.slice().sort((a,b)=>String(a.class_group).localeCompare(String(b.class_group),'ko',{numeric:true})||(a.number||0)-(b.number||0));
  showModal(`<div class="modal-header"><span class="modal-title">${isEdit?'보고서 고치기':'보고서 추가'}</span><button class="modal-close" data-close>✕</button></div>
  <div class="modal-body">
    ${actPickerHtml('re')}
    <div class="form-row row-2"><div><label>학생</label><select class="input" id="re-stu"><option value="">학생 선택</option>${studs.map(s=>`<option value="${s.id}" ${s.id===r.student_id?'selected':''}>${esc(stuLabel(s))}</option>`).join('')}</select></div>
      <div><label>과목</label><input class="input" id="re-subject" list="re-subjects" value="${esc(r.subject||S.subject||S.mySubject||'')}" placeholder="예: 수학"><datalist id="re-subjects">${[...new Set([S.mySubject,...subjects()].filter(Boolean))].map(s=>`<option value="${esc(s)}">`).join('')}</datalist></div></div>
    <div class="form-row row-2"><div><label>제목</label><input class="input" id="re-title" value="${esc(r.title||'')}" placeholder="예: 이차함수 탐구 보고서"></div>
      <div><label>제출일</label><input class="input" id="re-date" type="date" value="${esc(r.date||today())}"></div></div>
    <div class="flex items-center gap-2" style="margin:8px 0 4px"><label style="flex:1;margin:0">보고서 내용</label>
      <span id="re-src" style="font-size:12px;color:var(--text3)">${r.file_name?esc(r.file_name):''}</span>
      <button class="btn btn-secondary btn-xs" id="re-file">파일에서 읽기</button></div>
    <textarea class="input" id="re-content" style="min-height:200px;font-size:13.5px;line-height:1.7" placeholder="파일에서 읽거나, 학생이 낸 글을 붙여 넣으세요.">${esc(r.content||'')}</textarea>
    <div id="re-ocr-note" style="font-size:12px;color:var(--warning);margin-top:4px;${r.source_type==='image'?'':'display:none'}">사진에서 읽은 글은 틀린 글자가 있을 수 있습니다. 확인하고 고친 뒤 저장해 주세요.</div>
    <label style="margin-top:10px;display:block">교사 평가 메모 <span style="font-weight:400;color:var(--text3);font-size:12px">세특 근거로 함께 씁니다</span></label>
    <textarea class="input" id="re-note" style="min-height:64px;font-size:13.5px" placeholder="예: 자료를 정확히 해석함. 결론의 근거 제시가 다소 부족했으나 피드백 후 보완함.">${esc(r.teacher_note||'')}</textarea>
    <div style="font-size:12px;color:var(--text3);margin-top:6px;line-height:1.6">학생이 쓴 문장을 생기부에 그대로 옮기면 안 됩니다(기재요령 유의사항 5-나). 보고서는 교사가 관찰·평가하는 근거로만 쓰입니다.</div>
  </div>
  <div class="modal-footer">${isEdit?'<button class="btn btn-danger" id="re-del">삭제</button>':''}<div style="flex:1"></div>
    <button class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="re-save">${isEdit?'저장':'추가'}</button></div>`);
  let source={type:r.source_type||'paste',file:r.file_name||''},fileTitle='';
  const $=id=>document.getElementById(id);
  // 고칠 때는 그 보고서의 활동을, 새로 넣을 때는 마지막에 고른 활동을 미리 골라 둔다(과목 필터와 다르면 고르지 않음).
  const last=S.acts.find(a=>actKey(a)===S.lastAct);
  bindActPicker('re',$('re-subject'),$('re-title'),isEdit?`${r.subject||''}|${r.title||''}`:(last&&(!S.subject||last.subject===S.subject)?S.lastAct:''));
  const load=async p=>{
    $('re-file').disabled=true;$('re-file').textContent=/\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(p)?'글자 인식 중…':'읽는 중…';
    const x=await api.reportExtractFile(p);
    $('re-file').disabled=false;$('re-file').textContent='파일에서 읽기';
    if(x.error){toast(x.error,'error',4000);return;}
    $('re-content').value=x.text;source={type:x.sourceType,file:x.name};$('re-src').textContent=x.name;
    $('re-ocr-note').style.display=x.sourceType==='image'?'block':'none';
    if(!$('re-title').value.trim())fileTitle=$('re-title').value=x.name.replace(/\.[^.]+$/,'').replace(/^\s*\d+\s*번?[_\s-]*/,'').slice(0,60);
    if(!$('re-stu').value&&x.studentId)$('re-stu').value=String(x.studentId);
  };
  $('re-file').onclick=async()=>{const [p]=await pickFiles(false);if(p)load(p);};
  if(filePath)load(filePath);
  if(isEdit)$('re-del').onclick=async()=>{if(!confirm('이 보고서를 지울까요?'))return;await api.deleteReport(r.id);closeModal();toast('지웠습니다');reload();};
  $('re-save').onclick=async()=>{
    const data={student_id:+$('re-stu').value||null,subject:$('re-subject').value.trim(),title:$('re-title').value.trim(),date:$('re-date').value,content:$('re-content').value.trim(),teacher_note:$('re-note').value.trim(),source_type:source.type,file_name:source.file};
    if(!data.student_id){toast('학생을 골라 주세요','error');return;}
    if(!data.content){toast('보고서 내용이 비어 있습니다','error');return;}
    if(isEdit)await api.updateReport(r.id,data);else{await api.addReport(data);if(data.title!==fileTitle)await autoAct(data.subject,data.title);}
    closeModal();toast(isEdit?'저장했습니다':'추가했습니다','success');S.studentId=data.student_id;reload();
  };
}

// ── 여러 파일 한꺼번에 ──────────────────────────────────
async function openBulk(initialPaths,defaultStudentId){
  const rows=[];
  const studs=classStudents().length?classStudents():S.students;
  showModal(`<div class="modal-header"><span class="modal-title">보고서 여러 개 한꺼번에 넣기</span><button class="modal-close" data-close>✕</button></div>
  <div class="modal-body">
    ${actPickerHtml('rb')}
    <div style="font-size:13px;color:var(--text2);line-height:1.6;margin-bottom:10px">파일 이름에 학생 이름(예: <b>5번_김민준.pdf</b>, <b>김민준 보고서.jpg</b>)이 있으면 학생을 자동으로 찾습니다. 못 찾은 파일은 직접 골라 주세요.</div>
    <div class="form-row row-2"><div><label>과목 (모두 같게)</label><input class="input" id="rb-subject" list="rb-subjects" value="${esc(S.subject||S.mySubject||'')}" placeholder="예: 수학"><datalist id="rb-subjects">${[...new Set([S.mySubject,...subjects()].filter(Boolean))].map(s=>`<option value="${esc(s)}">`).join('')}</datalist></div>
      <div><label>제목 (모두 같게)</label><input class="input" id="rb-title" placeholder="비우면 파일 이름"></div></div>
    <div class="form-row row-2"><div><label>제출일</label><input class="input" id="rb-date" type="date" value="${today()}"></div><div style="display:flex;align-items:flex-end"><button class="btn btn-secondary" id="rb-pick" style="width:100%">파일 고르기</button></div></div>
    <div id="rb-rows" style="margin-top:10px"></div>
  </div>
  <div class="modal-footer"><span id="rb-sum" style="font-size:13px;color:var(--text2);flex:1"></span><button class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="rb-save" disabled>모두 저장</button></div>`);
  const modal=[...document.querySelectorAll('.modal')].pop();if(modal)modal.style.maxWidth='900px';
  const $=id=>document.getElementById(id);
  const lastAct=S.acts.find(a=>actKey(a)===S.lastAct);
  bindActPicker('rb',$('rb-subject'),$('rb-title'),lastAct&&(!S.subject||lastAct.subject===S.subject)?S.lastAct:'');
  const draw=()=>{
    const box=$('rb-rows');if(!box)return;
    box.innerHTML=rows.length?`<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;color:var(--text2)"><th style="padding:6px">파일</th><th style="padding:6px;width:220px">학생</th><th style="padding:6px;width:150px">상태</th><th></th></tr></thead><tbody>
      ${rows.map((r,i)=>`<tr style="border-top:1px solid var(--border)"><td style="padding:6px;word-break:break-all">${esc(r.name)}</td>
        <td style="padding:6px"><select class="input rb-stu" data-i="${i}" style="min-height:30px;font-size:13px;${r.studentId?'':'border-color:var(--danger)'}"><option value="">학생 선택</option>${studs.map(s=>`<option value="${s.id}" ${s.id===r.studentId?'selected':''}>${esc(stuLabel(s))}</option>`).join('')}</select></td>
        <td style="padding:6px;color:${r.error?'var(--danger)':r.text?'var(--success)':'var(--text3)'}">${r.error?esc(r.error.replace(r.name+': ','')):r.text?`읽음 · ${r.text.length.toLocaleString()}자${r.sourceType==='image'?' (OCR)':''}`:'읽는 중…'}</td>
        <td><button class="btn btn-secondary btn-xs rb-del" data-i="${i}" title="목록에서 빼기">✕</button></td></tr>`).join('')}</tbody></table>`
      :'<div style="padding:20px;text-align:center;color:var(--text3);font-size:13px">"파일 고르기"로 여러 파일을 한 번에 고르세요.</div>';
    box.querySelectorAll('.rb-stu').forEach(sel=>sel.onchange=()=>{rows[+sel.dataset.i].studentId=+sel.value||null;draw();});
    box.querySelectorAll('.rb-del').forEach(b=>b.onclick=()=>{rows.splice(+b.dataset.i,1);draw();});
    const ready=rows.filter(r=>r.text&&r.studentId).length,reading=rows.filter(r=>!r.text&&!r.error).length;
    $('rb-sum').textContent=rows.length?`${rows.length}개 중 저장할 수 있는 것 ${ready}개${reading?` · 읽는 중 ${reading}개`:''}`:'';
    $('rb-save').disabled=!ready||reading>0;
  };
  const add=async paths=>{
    const start=rows.length;
    paths.forEach(p=>rows.push({path:p,name:p.split(/[\\/]/).pop(),studentId:null}));draw();
    for(let i=start;i<rows.length;i++){
      const row=rows[i];const x=await api.reportExtractFile(row.path);
      if(!rows.includes(row))continue;
      if(x.error)row.error=x.error;else Object.assign(row,{text:x.text,sourceType:x.sourceType,studentId:row.studentId||x.studentId||defaultStudentId||null});
      draw();
    }
  };
  $('rb-pick').onclick=async()=>{const ps=await pickFiles(true);if(ps.length)add(ps);};
  $('rb-save').onclick=async()=>{
    const subject=$('rb-subject').value.trim(),title=$('rb-title').value.trim(),date=$('rb-date').value;
    const ready=rows.filter(r=>r.text&&r.studentId);
    for(const r of ready)await api.addReport({student_id:r.studentId,subject,title:title||r.name.replace(/\.[^.]+$/,'').slice(0,60),date,content:r.text,source_type:r.sourceType,file_name:r.name,teacher_note:''});
    if(ready.length)await autoAct(subject,title);
    closeModal();toast(`${ready.length}개를 저장했습니다`,'success');reload();
  };
  draw();
  if(initialPaths&&initialPaths.length)add(initialPaths);
}

window.registerPage('student_reports',{render,init});
})();
