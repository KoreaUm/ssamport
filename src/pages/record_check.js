(function(){
// 생기부 점검: 2026 기재요령(고등학교) 기준으로 서술형 문장을 PC 안에서만 점검한다(AI·인터넷 사용 안 함).
// 흐름: 붙여 넣기 → 입력칸 안에서 바로 표시 → 고치는 법 보고 수정 → NEIS에 복사.
const R=window.RecordRules;
const SEV={
  error:{label:'기재 불가',badge:'badge-danger',color:'var(--danger)',bg:'var(--danger-l)'},
  warn:{label:'확인 필요',badge:'badge-warning',color:'var(--warning)',bg:'var(--warning-l)'},
  info:{label:'문체',badge:'badge-gray',color:'var(--text2)',bg:'rgba(34,36,42,.07)'}
};
const ORDER={error:0,warn:1,info:2};
// 글은 앱을 끄면 사라진다(학생 기록이 디스크에 남지 않게). 영역·등록어만 설정에 저장한다.
const state={tab:'single',area:'subject',maxChars:null,text:'',bulk:'',split:'blank',onlyProblems:false,
  schoolName:'',terms:[],ignored:new Set(),from:null,entries:[]};

function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));}
const fmt=n=>Number(n).toLocaleString('ko-KR');
const areaOf=key=>R.AREAS.find(a=>a.key===key)||R.AREAS[0];
const maxChars=()=>state.maxChars||areaOf(state.area).maxChars;
const ignoreKey=it=>it.rule+'|'+it.match;
function run(text){
  const r=R.check(text,{area:state.area,maxChars:maxChars(),schoolName:state.schoolName,extraTerms:state.terms});
  const shown=r.issues.filter(it=>!state.ignored.has(ignoreKey(it)));
  const counts={error:shown.filter(i=>i.severity==='error').length+(r.length.over?1:0),warn:shown.filter(i=>i.severity==='warn').length,info:shown.filter(i=>i.severity==='info').length};
  return {...r,issues:shown,counts,ignoredCount:r.issues.length-shown.length};
}
// 같은 규칙에 걸린 곳은 카드 하나로 묶는다.
function group(issues){
  const map=new Map();
  issues.forEach(it=>{
    if(!map.has(it.rule))map.set(it.rule,{...it,hits:[]});
    map.get(it.rule).hits.push(it);
  });
  return [...map.values()].sort((a,b)=>ORDER[a.severity]-ORDER[b.severity]||a.start-b.start);
}
function debounce(fn,ms){let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms);};}

async function render(c){
  c.innerHTML=`<div class="page-wrap">
  <div class="page-header">
    <h1 class="page-header-title">생기부 점검</h1>
    <div class="page-header-desc">2026 기재요령(고등학교) 기준 · AI 없이 이 PC 안에서만 점검</div>
  </div>
  <div class="tabs">
    <button class="tab-btn" data-tab="single">한 건 점검</button>
    <button class="tab-btn" data-tab="bulk">여러 건 한꺼번에</button>
  </div>
  <div class="flex items-center gap-2 mb-3" style="flex-wrap:wrap">
    <select class="input" id="rc-area" style="width:auto;min-width:250px">${R.AREAS.map(a=>`<option value="${a.key}">${esc(a.label)}</option>`).join('')}</select>
    <label class="flex items-center gap-2" style="font-size:13.5px;color:var(--text2)">최대
      <input class="input" id="rc-max" type="number" min="1" max="5000" style="width:84px">자</label>
    <button class="btn btn-secondary btn-sm" id="rc-terms-btn" style="margin-left:auto">학교를 알 수 있는 말 <span id="rc-terms-n"></span></button>
  </div>
  <div id="rc-terms-box" class="card mb-3" style="padding:12px 14px;display:none">
    <div style="font-size:13px;color:var(--text2);margin-bottom:6px" id="rc-school-note"></div>
    <input class="input" id="rc-terms" placeholder="축제명·학교 별칭 등을 쉼표로 구분해 넣으세요. 예: 한빛제, 한빛인">
  </div>
  <div id="rc-body"></div>
  <p style="font-size:12.5px;color:var(--text3);margin-top:14px;line-height:1.6">자동 점검은 기재요령의 대표적인 금지 사항과 글자수만 찾아 줍니다. 찾지 못한 문제가 있을 수 있으니 학생의 실제 활동과 다르거나 과장된 표현이 없는지 직접 확인해 주세요. 글자수는 NEIS 기준(한글 3Byte, 영문·숫자·공백·엔터 1Byte)으로 셉니다.</p>
  </div>`;
}

async function init(){
  const settings=await api.getAllSettings();
  state.schoolName=String(settings.school_name||'').trim();
  state.terms=String(settings.record_check_terms||'').split(',').map(s=>s.trim()).filter(Boolean);
  if(settings.record_check_area&&R.AREAS.some(a=>a.key===settings.record_check_area))state.area=settings.record_check_area;
  const areaSel=document.getElementById('rc-area');areaSel.value=state.area;
  areaSel.onchange=e=>{state.area=e.target.value;state.maxChars=null;api.setSetting('record_check_area',state.area);syncControls();update();};
  document.getElementById('rc-max').oninput=e=>{const n=parseInt(e.target.value,10);state.maxChars=n>0?n:null;update();};
  document.getElementById('rc-terms-btn').onclick=()=>{const box=document.getElementById('rc-terms-box');box.style.display=box.style.display==='none'?'block':'none';if(box.style.display==='block')document.getElementById('rc-terms').focus();};
  const terms=document.getElementById('rc-terms');terms.value=state.terms.join(', ');
  const saveTerms=debounce(()=>api.setSetting('record_check_terms',state.terms.join(', ')),500);
  terms.oninput=()=>{state.terms=terms.value.split(',').map(s=>s.trim()).filter(Boolean);syncControls();update();saveTerms();};
  document.querySelectorAll('.tab-btn[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;state.from=null;draw();});
  syncControls();draw();
}

function syncControls(){
  document.getElementById('rc-max').value=maxChars();
  const n=(state.schoolName?1:0)+state.terms.length;
  document.getElementById('rc-terms-n').textContent=n?`(${n})`:'';
  document.getElementById('rc-school-note').innerHTML=state.schoolName
    ?`설정의 학교 이름 <b>${esc(state.schoolName)}</b>과 줄임말은 자동으로 찾습니다. 그 밖에 학교를 알 수 있는 말을 더 넣어 주세요.`
    :'설정에 학교 이름을 넣으면 학교 이름과 줄임말도 자동으로 찾습니다.';
}

// ── 한 건 점검 ─────────────────────────────────────────
function drawSingle(body){
  const back=state.from!=null?`<button class="btn btn-secondary btn-sm" id="rc-back">← 목록으로 (${state.from+1}번)</button>`:'';
  body.innerHTML=`<div class="grid gap-4" style="grid-template-columns:repeat(auto-fit,minmax(380px,1fr));align-items:start">
    <div class="card" style="padding:16px">
      <div class="flex items-center gap-2 mb-2" style="flex-wrap:wrap">${back}
        <div style="flex:1"></div>
        <button class="btn btn-secondary btn-sm" id="rc-tidy" title="겹친 띄어쓰기와 빈 줄을 줄여 Byte를 아낍니다">공백 정리</button>
        <button class="btn btn-secondary btn-sm" id="rc-clear">지우기</button>
        <button class="btn btn-primary btn-sm" id="rc-copy">NEIS용 복사</button>
      </div>
      <div id="rc-editor" style="position:relative">
        <div id="rc-backdrop" aria-hidden="true"></div>
        <textarea class="input" id="rc-text" spellcheck="false" placeholder="NEIS에 넣을 문장을 붙여 넣으세요. 걸린 부분이 바로 색으로 표시됩니다."></textarea>
      </div>
      <div id="rc-meter" style="margin-top:10px"></div>
    </div>
    <div class="card" style="padding:16px">
      <div class="flex items-center gap-2 mb-3" style="flex-wrap:wrap"><div class="card-title" style="margin:0;flex:1">점검 결과</div><div id="rc-sum"></div></div>
      <div id="rc-issues"></div>
    </div>
  </div>`;
  const ta=document.getElementById('rc-text'),bd=document.getElementById('rc-backdrop');
  // 입력칸 뒤에 같은 글자 배치의 판을 깔아, 걸린 부분을 입력칸 안에서 바로 칠한다.
  const cardBg=getComputedStyle(ta).backgroundColor,radius=getComputedStyle(ta).borderRadius;
  Object.assign(ta.style,{position:'relative',zIndex:1,background:'transparent',resize:'none',overflow:'hidden',minHeight:'240px',fontSize:'14.5px',lineHeight:'1.8'});
  const cs2=getComputedStyle(ta);
  Object.assign(bd.style,{position:'absolute',inset:'0',zIndex:0,overflow:'hidden',whiteSpace:'pre-wrap',overflowWrap:'break-word',color:'transparent',
    background:cardBg,borderRadius:radius,borderStyle:'solid',borderColor:'transparent',borderWidth:cs2.borderTopWidth,
    padding:cs2.padding,fontFamily:cs2.fontFamily,fontSize:cs2.fontSize,lineHeight:cs2.lineHeight,letterSpacing:cs2.letterSpacing,boxSizing:cs2.boxSizing});
  ta.value=state.text;
  ta.oninput=()=>{state.text=ta.value;syncBulkEntry();update();};
  document.getElementById('rc-tidy').onclick=()=>{
    const before=R.neisBytes(ta.value);setText(R.tidy(ta.value));
    const saved=before-R.neisBytes(ta.value);toast(saved>0?`${fmt(saved)}Byte 줄였습니다`:'정리할 공백이 없습니다',saved>0?'success':'default');
  };
  document.getElementById('rc-clear').onclick=()=>{if(!ta.value||confirm('입력한 문장을 모두 지울까요?')){setText('');ta.focus();}};
  document.getElementById('rc-copy').onclick=copyForNeis;
  if(back)document.getElementById('rc-back').onclick=()=>{state.tab='bulk';state.from=null;draw();};
}
function setText(v){const ta=document.getElementById('rc-text');ta.value=v;state.text=v;syncBulkEntry();update();}
async function copyForNeis(){
  const text=state.text.replace(/\r\n?/g,'\n').trim();
  if(!text){toast('복사할 문장이 없습니다');return;}
  const r=run(text);
  try{await navigator.clipboard.writeText(text);}catch(e){toast('복사하지 못했습니다: '+e.message,'error');return;}
  if(r.length.over)toast(`복사했습니다. 다만 ${fmt(r.length.bytes-r.length.maxBytes)}Byte가 넘쳐 NEIS에 다 들어가지 않습니다`,'error',4000);
  else if(r.counts.error)toast(`복사했습니다. 기재 불가 항목 ${r.counts.error}개가 남아 있습니다`,'error',4000);
  else toast('복사했습니다. NEIS에 붙여 넣으세요','success');
}
function backdropHtml(text,issues){
  let out='',pos=0;
  issues.slice().sort((a,b)=>a.start-b.start||ORDER[a.severity]-ORDER[b.severity]).forEach(it=>{
    if(it.start<pos)return;
    const s=SEV[it.severity];
    out+=esc(text.slice(pos,it.start))+`<mark style="color:transparent;background:${s.bg};box-shadow:inset 0 -2px 0 ${s.color};border-radius:2px">${esc(text.slice(it.start,it.end))}</mark>`;
    pos=it.end;
  });
  return out+esc(text.slice(pos))+'\n ';
}
function meterHtml(len){
  const pct=Math.min(100,len.bytes/len.maxBytes*100);
  const color=len.over?'var(--danger)':pct>=90?'var(--warning)':'var(--accent)';
  const left=len.maxBytes-len.bytes;
  const msg=len.over?`${fmt(-left)}Byte 초과 (한글 약 ${fmt(Math.ceil(-left/3))}자 줄여야 함)`:`한글로 약 ${fmt(Math.floor(left/3))}자 더 쓸 수 있음`;
  return `<div style="height:8px;border-radius:99px;background:var(--bg2);overflow:hidden"><div style="height:100%;width:${pct}%;background:${color};transition:width .15s"></div></div>
  <div class="flex" style="justify-content:space-between;gap:8px;font-size:13px;margin-top:6px;color:var(--text2);flex-wrap:wrap">
    <span><b style="color:${color}">${fmt(len.bytes)}</b> / ${fmt(len.maxBytes)} Byte · ${fmt(len.chars)}자</span><span style="color:${len.over?'var(--danger)':'var(--text3)'}">${msg}</span></div>`;
}
function selectHit(it){
  const ta=document.getElementById('rc-text');if(!ta)return;
  ta.focus();ta.setSelectionRange(it.start,it.end);
}
function updateSingle(){
  const ta=document.getElementById('rc-text');if(!ta)return;
  const text=state.text.replace(/\r\n?/g,'\n');
  const r=run(text);
  ta.style.height='auto';ta.style.height=Math.max(240,ta.scrollHeight+2)+'px';
  document.getElementById('rc-backdrop').innerHTML=backdropHtml(text,r.issues);
  document.getElementById('rc-meter').innerHTML=meterHtml(r.length);
  document.getElementById('rc-sum').innerHTML=['error','warn','info'].filter(k=>r.counts[k]).map(k=>`<span class="badge ${SEV[k].badge}">${SEV[k].label} ${r.counts[k]}</span>`).join(' ');
  const list=document.getElementById('rc-issues');
  if(!text.trim()){list.innerHTML='<div style="color:var(--text3);font-size:14px;line-height:1.7">왼쪽에 문장을 붙여 넣으면 여기에 걸린 내용과 고치는 방법이 나옵니다.</div>';return;}
  const items=[];
  if(r.length.over)items.push(`<div style="padding:12px;border-radius:10px;background:var(--danger-l);margin-bottom:10px">
    <span class="badge badge-danger">기재 불가</span> <b>글자수 초과</b>
    <div style="font-size:13px;color:var(--text2);margin-top:6px;line-height:1.6">최대 ${fmt(r.length.maxBytes)}Byte(${r.length.maxChars}자)를 넘습니다. 넘친 부분은 NEIS에서 잘립니다. 먼저 "공백 정리"를 눌러 보고, 그래도 넘치면 문장을 줄여 주세요.</div>
    <div style="font-size:12px;color:var(--text3);margin-top:4px">근거: 영역별 입력 가능 최대 글자수 (208쪽)</div></div>`);
  group(r.issues).forEach((g,gi)=>{
    const s=SEV[g.severity];
    items.push(`<div style="border:1px solid var(--border);border-left:3px solid ${s.color};border-radius:10px;padding:12px;margin-bottom:10px;background:var(--card)">
      <div class="flex items-center gap-2" style="flex-wrap:wrap"><span class="badge ${s.badge}">${s.label}</span><b>${esc(g.label)}</b>
        <button class="btn btn-secondary btn-sm rc-ignore" data-g="${gi}" style="margin-left:auto;min-height:26px;padding:0 10px;font-size:12px" title="이 문장에서 잘못 잡힌 경우 숨깁니다">해당 없음</button></div>
      <div class="flex gap-2" style="flex-wrap:wrap;margin:8px 0">${g.hits.map((h,hi)=>`<button class="rc-hit" data-g="${gi}" data-h="${hi}" title="입력칸에서 찾기" style="border:none;cursor:pointer;background:${s.bg};color:${s.color};border-radius:6px;padding:2px 8px;font-size:13px">${esc(h.match)}</button>`).join('')}</div>
      <div style="font-size:13px;color:var(--text2);line-height:1.6">${esc(g.why)}</div>
      ${g.fix?`<div style="font-size:13px;color:var(--text);line-height:1.6;margin-top:6px;padding:8px 10px;background:var(--bg);border-radius:8px"><b>고치는 법</b> · ${esc(g.fix)}</div>`:''}
      <div style="font-size:12px;color:var(--text3);margin-top:6px">근거: ${esc(g.ref)}</div></div>`);
  });
  if(!items.length)items.push('<div style="padding:12px;border-radius:10px;background:var(--success-l);color:var(--success);font-size:14px;line-height:1.6">자동 점검에서 걸린 내용이 없습니다. 마지막으로 학생의 실제 활동과 다르거나 과장된 표현이 없는지 직접 확인해 주세요.</div>');
  if(r.ignoredCount)items.push(`<button class="btn btn-secondary btn-sm" id="rc-unignore" style="margin-top:2px">숨긴 항목 ${r.ignoredCount}개 다시 보기</button>`);
  list.innerHTML=items.join('');
  const groups=group(r.issues);
  list.querySelectorAll('.rc-hit').forEach(b=>b.onclick=()=>selectHit(groups[+b.dataset.g].hits[+b.dataset.h]));
  list.querySelectorAll('.rc-ignore').forEach(b=>b.onclick=()=>{groups[+b.dataset.g].hits.forEach(h=>state.ignored.add(ignoreKey(h)));update();});
  const un=document.getElementById('rc-unignore');if(un)un.onclick=()=>{state.ignored.clear();update();};
}

// ── 여러 건 한꺼번에 ───────────────────────────────────
function splitEntries(){
  const raw=state.bulk.replace(/\r\n?/g,'\n');
  return (state.split==='line'?raw.split('\n'):raw.split(/\n\s*\n/)).map(s=>s.trim()).filter(Boolean);
}
// 목록에서 연 문장을 고치면 목록 쪽 글에도 그대로 반영한다.
function syncBulkEntry(){
  if(state.from==null||state.from>=state.entries.length)return;
  state.entries[state.from]=state.split==='line'?state.text.replace(/\s*\n\s*/g,' ').trim():state.text.trim();
  state.bulk=state.entries.join(state.split==='line'?'\n':'\n\n');
}
function drawBulk(body){
  body.innerHTML=`<div class="card" style="padding:16px">
    <div class="flex items-center gap-3 mb-2" style="flex-wrap:wrap">
      <div style="flex:1;min-width:220px;font-size:13px;color:var(--text2)">학생별 문장을 붙여 넣으세요. 줄을 누르면 자세히 보고 고칠 수 있고, 고친 내용은 여기에도 반영됩니다.</div>
      <div class="seg" id="rc-split"><button data-split="blank">빈 줄로 구분</button><button data-split="line">한 줄에 한 건</button></div>
    </div>
    <textarea class="input" id="rc-bulk" style="min-height:180px;font-size:14px;line-height:1.7" placeholder="첫 번째 학생 문장...&#10;&#10;두 번째 학생 문장..."></textarea>
    <div class="flex items-center gap-3" style="margin-top:14px;flex-wrap:wrap"><div id="rc-bulk-sum" style="flex:1;font-size:14px"></div>
      <label class="flex items-center gap-2" style="font-size:13px;color:var(--text2)"><input type="checkbox" id="rc-only"> 문제 있는 것만 보기</label></div>
    <div id="rc-table" style="margin-top:8px"></div>
  </div>`;
  const ta=document.getElementById('rc-bulk');ta.value=state.bulk;
  ta.oninput=debounce(()=>{state.bulk=ta.value;update();},150);
  const only=document.getElementById('rc-only');only.checked=state.onlyProblems;only.onchange=()=>{state.onlyProblems=only.checked;update();};
  document.querySelectorAll('#rc-split [data-split]').forEach(b=>b.onclick=()=>{state.split=b.dataset.split;update();});
}
function updateBulk(){
  const table=document.getElementById('rc-table');if(!table)return;
  document.querySelectorAll('#rc-split [data-split]').forEach(b=>b.classList.toggle('active',b.dataset.split===state.split));
  state.entries=splitEntries();
  const sum=document.getElementById('rc-bulk-sum');
  if(!state.entries.length){table.innerHTML='';sum.innerHTML='';return;}
  const results=state.entries.map((t,i)=>({i,t,r:run(t)}));
  const bad=results.filter(x=>x.r.counts.error||x.r.counts.warn);
  sum.innerHTML=`<b>${results.length}건</b> 중 ${bad.length?`<span style="color:var(--danger)">확인할 문장 ${bad.length}건</span>`:'<span style="color:var(--success)">모두 통과</span>'}`;
  const rows=(state.onlyProblems?bad:results).map(({i,t,r})=>{
    const chips=group(r.issues).filter(g=>g.severity!=='info').map(g=>`<span class="badge ${SEV[g.severity].badge}">${esc(g.label)}</span>`);
    if(r.length.over)chips.unshift('<span class="badge badge-danger">글자수 초과</span>');
    if(!chips.length&&r.counts.info)chips.push(`<span class="badge badge-gray">문체 ${r.counts.info}</span>`);
    return `<tr class="rc-row" data-i="${i}" style="cursor:pointer;border-top:1px solid var(--border)">
      <td style="padding:9px 8px;color:var(--text3)">${i+1}</td>
      <td style="padding:9px 8px;max-width:0;width:50%"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t)}</div></td>
      <td style="padding:9px 8px;white-space:nowrap;color:${r.length.over?'var(--danger)':'var(--text2)'}">${fmt(r.length.bytes)}/${fmt(r.length.maxBytes)}</td>
      <td style="padding:9px 8px"><div class="flex gap-2" style="flex-wrap:wrap">${chips.join('')||'<span style="color:var(--success)">통과</span>'}</div></td></tr>`;
  });
  table.innerHTML=rows.length?`<table style="width:100%;border-collapse:collapse;font-size:13.5px;table-layout:auto">
    <thead><tr style="color:var(--text2);text-align:left"><th style="padding:8px">#</th><th style="padding:8px">문장</th><th style="padding:8px">Byte</th><th style="padding:8px">걸린 내용</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>`:'<div style="color:var(--text3);font-size:14px;padding:8px">문제 있는 문장이 없습니다.</div>';
  table.querySelectorAll('.rc-row').forEach(tr=>{
    tr.onmouseenter=()=>tr.style.background='var(--hover)';tr.onmouseleave=()=>tr.style.background='';
    tr.onclick=()=>{const i=+tr.dataset.i;state.text=state.entries[i];state.from=i;state.tab='single';draw();};
  });
}

function draw(){
  document.querySelectorAll('.tab-btn[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===state.tab));
  const body=document.getElementById('rc-body');
  if(state.tab==='single')drawSingle(body);else drawBulk(body);
  update();
}
function update(){if(state.tab==='single')updateSingle();else updateBulk();}

window.registerPage('record_check',{render,init});
})();
