const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'teacher-app-smoke-'));
app.setPath('userData',temp);
let win;
const students=[{id:1,number:1,name:'테스트',class_group:'3학년 2반',phone:'010-1234-5678',parent_phone:'010-9876-5432',address:'기존 주소',note:'기존 메모'}];
const reports=[{id:9,student_id:1,subject:'수학',title:'분수대 탐구',date:'2026-05-01',source_type:'pdf',file_name:'a.pdf',content:'나는 분수대 물줄기를 이차함수로 모델링하여 꼭짓점을 구하였다',teacher_note:'자료 해석이 정확함'}];const batchJobs=[];const memos=new Map();let timetable=[];const settings={};
for(const [channel,handler] of Object.entries({
 'get-students':()=>students,'update-student':(_,id,data)=>Object.assign(students.find(s=>s.id===id),data),
 'get-daily-memos':()=>[],'get-daily-memo':(_,d)=>memos.get(d)||'',
 'set-daily-memo':(_,d,v)=>{memos.set(d,v);return true;},
 'get-timetable':()=>timetable,'replace-timetable':(_,data)=>{timetable=data;return true;},
 'get-counseling':()=>[{id:3,student_id:1,date:'2026-05-02',type:'개인',content:'상담비공개내용',result:''}],
 'get-observations':()=>[{id:7,student_id:1,date:'2026-04-12',subject:'수학',content:'꼭짓점 이동을 모둠원에게 설명함'},...(global.areaObs||[])],'get-assessment-scores':()=>[],
 'get-reports':()=>reports,'add-report':(_,d)=>{reports.push({...d,id:reports.length+20});return reports.length+19;},
 'report-extract-file':(_,p)=>({ok:true,name:'1번_보고서.txt',sourceType:'text',text:'포물선 모양 분수대를 관찰하고 식으로 나타냈다',studentId:1}),
 'record-draft-engine':()=>({cloud:true,provider:'gemini'}),
 'record-sentence-rewrite':(_,d)=>{(global.rewrites=global.rewrites||[]).push(d);return {text:'박자를 손뼉으로 나누어 치며 친구의 연습을 도움.',issue:''};},
 'record-draft-export':(_,d)=>{global.lastExport=d;return {ok:true,path:'/tmp/x.xlsx'};},
 'record-draft-batch-list':()=>batchJobs,
 'record-draft-batch-create':(_,d)=>{global.lastBatch=d;const job={id:'j1',provider:'gemini',subject:d.subject,createdAt:Date.now(),students:d.entries.map(e=>e.studentId)};batchJobs.push(job);return {ok:true,job,skipped:[]};},
 'record-draft-batch-check':(_,id)=>{batchJobs.splice(0);const dr=JSON.parse(settings.record_drafts||'{}');dr['1|subject|수학']={text:'배치로 만든 문장임.',confirmed:false,savedAt:'12/12 09:00',savedTs:Date.now()};settings.record_drafts=JSON.stringify(dr);return {state:'done',saved:[1],kept:[],failed:[]};},
 'record-draft-generate':(_,p)=>{(global.draftPayloads=global.draftPayloads||[]).push(p);if(p.evidence.length)global.lastDraftPayload=p;return {sentences:[{text:'꼭짓점 이동을 설명함.',evidence:['E1']},{text:'탐구심이 강함.',evidence:[]},{text:'분수대 물줄기를 이차함수로 모델링하여 꼭짓점을 구함.',evidence:['E2']}],text:'꼭짓점 이동을 설명함. 탐구심이 강함.',refs:{E1:'ob:7'},engine:'local'};},
 'get-setting':(_,key,def)=>settings[key]??def,'get-all-settings':()=>settings,'set-setting':(_,key,value)=>{settings[key]=String(value);return true;},'get-assessments':()=>[]
}))ipcMain.handle(channel,handler);
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,webPreferences:{preload:path.join(root,'preload.js'),contextIsolation:true,nodeIntegration:false}});
 win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}));
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><html lang="ko"><body><main id="page-content"></main><div id="modal"></div></body></html>'));
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/api.js'),'utf8')+';void 0');
 assert.equal(await win.webContents.executeJavaScript('Object.isFrozen(window.nativeApi) && !Object.isFrozen(window.api)'),true);
 await win.webContents.executeJavaScript(`window.__pages={};window.registerPage=(key,mod)=>window.__pages[key]=mod;window.toast=()=>{};window.today=()=> '2026-10-04';window.showModal=html=>document.getElementById('modal').innerHTML=html;window.closeModal=()=>document.getElementById('modal').innerHTML='';void 0;`);
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/school_profile.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/neis_timetable.js'),'utf8')+';void 0');
 for(const name of ['students','daily_memo','timetable','onboarding','assessments'])await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/pages',name+'.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(`(async()=>{await __pages.students.render(document.getElementById('page-content'));await __pages.students.init();await __stEdit(1);if(document.getElementById('s-phone').value!=='010-1234-5678')throw Error('contact field not populated');document.getElementById('s-name').value='수정한 이름';await document.getElementById('s-save').onclick();})()`);
 assert.equal(students[0].phone,'010-1234-5678');assert.equal(students[0].name,'수정한 이름');
 await win.webContents.executeJavaScript(`(async()=>{await __pages.daily_memo.render(document.getElementById('page-content'));await __pages.daily_memo.init();const input=document.getElementById('mt');input.value='실제 DOM 메모';input.dispatchEvent(new Event('input'));await __pages.daily_memo.beforeLeave();})()`);
 assert.equal(memos.get('2026-10-04'),'실제 DOM 메모');
 await win.webContents.executeJavaScript(`(async()=>{await __pages.timetable.render(document.getElementById('page-content'));await __pages.timetable.init();const input=document.getElementById('ts-0-1');input.value='수학';input.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('page-content').innerHTML='다른 화면';await __pages.timetable.beforeLeave();})()`);
 assert.equal(timetable[0].subject,'수학');
 Object.assign(settings,{edu_office_code:'B10',school_code:'7000000'});
 await win.webContents.executeJavaScript(`(async()=>{
 window.__realFetch=window.fetch;window.__neisTimetableUrl='https://neis.invalid/';window.firebase={auth:()=>({currentUser:{getIdToken:async()=>'t'}})};
 window.fetch=async(_,options)=>{const {from}=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,entries:[{date:from,classNum:'3',period:2,subject:'과학'},{date:from,classNum:'4',period:3,subject:'과학'}]})};};
 const until=async(test,what)=>{for(let i=0;i<100;i++){if(test())return;await new Promise(r=>setTimeout(r,20));}throw Error('timeout: '+what);};
 const $=id=>document.getElementById(id);
 await __pages.timetable.render($('page-content'));await __pages.timetable.init();
 if($('tt-manual').hidden)throw Error('manual grid must stay by default');
 $('tt-neis-on').checked=true;await $('tt-neis-on').onchange({target:$('tt-neis-on')});
 if(!$('tt-manual').hidden)throw Error('manual grid must hide');
 await $('tt-neis-grade').onchange({target:{value:'2'}});
 $('tt-neis-subject').onchange({target:{value:'과학'}});await until(()=>document.querySelector('[data-class="3"]'),'classes');
 const box=document.querySelector('[data-class="3"]');box.checked=true;await box.onchange();
 if(!document.querySelector('[data-slot="0_2"]').textContent.includes('203 과학'))throw Error('lesson missing');
 if(document.querySelector('[data-slot="0_3"]').textContent.trim())throw Error('other class leaked');
 document.querySelector('[data-slot="0_3"]').click();$('tt-cell-text').value='<b>보강</b>';$('tt-cell-save').click();
 await until(()=>document.querySelector('[data-slot="0_3"]').textContent.includes('<b>보강</b>'),'edit');
 $('tt-neis-next').click();await until(()=>$('tt-neis').textContent.includes('다음주'),'next week');
 if(document.querySelector('[data-slot="0_3"]').textContent.trim())throw Error('one-day edit repeated');
 $('tt-neis-on').checked=false;await $('tt-neis-on').onchange({target:$('tt-neis-on')});
 if($('tt-manual').hidden||$('ts-0-1').value!=='수학')throw Error('manual timetable lost');
 window.fetch=window.__realFetch;delete window.firebase;
 })()`);
 assert.equal(timetable[0].subject,'수학');
 await win.webContents.executeJavaScript(`(async()=>{
 window.navigateTo=async()=>{};
 await __pages.onboarding.render(document.getElementById('page-content'));await __pages.onboarding.init();
 const type=document.getElementById('ob-type');type.value='중학교';type.onchange();
 if(document.querySelectorAll('[data-grade]').length!==3)throw Error('middle school grade count');
 const count=document.querySelector('[data-grade="1"]');count.value='6';count.onchange();
 for(const label of ['1학년 1반','1학년 2반','1학년 3반']){const el=document.querySelector('[data-class="'+label+'"]');el.checked=true;el.onchange();}
 document.getElementById('ob-subject').value='음악';await document.getElementById('ob-save').onclick();
 await __pages.students.render(document.getElementById('page-content'));await __pages.students.init();
 if(!document.getElementById('st-class-tabs').textContent.includes('1학년 3반'))throw Error('empty configured class missing');
 await __pages.assessments.render(document.getElementById('page-content'));await __pages.assessments.init();await document.getElementById('as-add').onclick();
 if(document.getElementById('as-s').value!=='음악')throw Error('subject default');
 if(!document.getElementById('as-cls').textContent.includes('1학년 2반'))throw Error('assessment class options');
 })()`);
 const indexSource=fs.readFileSync(path.join(root,'src/index.html'),'utf8');
 const authSource=indexSource.slice(indexSource.indexOf('  function escapeAuthHtml('),indexSource.indexOf('  function createOrUpdateUserProfile('));
 await win.webContents.executeJavaScript(`window.authScreenMode='login';window.ensureAuthOverlay=()=>{let el=document.getElementById('auth-overlay');if(!el){el=document.createElement('div');el.id='auth-overlay';document.body.appendChild(el);}return el;};window.getAuthState=()=>({});window.setAuthLocked=()=>{};window.ensureFirebase=()=>{};window.normalizeEmail=v=>v.trim().toLowerCase();window.parseFirebaseError=()=> '연결 오류';window.firebaseAuth={sendPasswordResetEmail:async email=>{window.resetRequestedEmail=email;}};void 0;`);
 await win.webContents.executeJavaScript(authSource+';void 0');
 await win.webContents.executeJavaScript(`(async()=>{
 renderAuthOverlay('form','','teacher@example.com');document.getElementById('auth-forgot-btn').click();
 if(document.getElementById('auth-password'))throw Error('reset view still requests password');
 if(document.getElementById('auth-reset-email').value!=='teacher@example.com')throw Error('email not preserved');
 await document.getElementById('auth-reset-form').onsubmit({preventDefault(){}});
 if(window.resetRequestedEmail!=='teacher@example.com')throw Error('reset request failed');
 if(!document.getElementById('auth-reset-status').textContent.includes('스팸함'))throw Error('missing reset guidance');
 document.getElementById('auth-reset-back').click();if(!document.getElementById('auth-password'))throw Error('cannot return to login');
 })()`);
 assert.equal(settings.onboarding_complete,'1');assert.equal(JSON.parse(settings.school_profile).counts['1'],6);
 assert.equal(students.length,1);assert.equal(students[0].class_group,'3학년 2반');
 students.push({id:2,number:2,name:'기록없음',class_group:'3학년 2반'});
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/record_rules.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/pages/record_check.js'),'utf8')+';void 0');
 settings.school_name='한빛고등학교';
 await win.webContents.executeJavaScript(`(async()=>{
 await __pages.record_check.render(document.getElementById('page-content'));await __pages.record_check.init();
 const ta=document.getElementById('rc-text');ta.value='한빛고 과학경진대회에서 금상을 수상함.';ta.dispatchEvent(new Event('input'));
 if(!document.getElementById('rc-backdrop').querySelector('mark'))throw Error('record check highlight missing');
 if(!document.getElementById('rc-sum').textContent.includes('기재 불가'))throw Error('record check summary missing');
 document.querySelector('.tab-btn[data-tab="bulk"]').click();
 const bulk=document.getElementById('rc-bulk');bulk.value='수업에 성실히 참여함.\\n\\nTOEIC 점수를 언급함.';bulk.dispatchEvent(new Event('input'));
 await new Promise(r=>setTimeout(r,250));
 if(document.querySelectorAll('.rc-row').length!==2)throw Error('record bulk rows');
 document.querySelectorAll('.rc-row')[1].click();
 const edit=document.getElementById('rc-text');if(!edit.value.includes('TOEIC'))throw Error('row did not open');
 edit.value='영어 발표를 주도함.';edit.dispatchEvent(new Event('input'));
 document.getElementById('rc-back').click();
 if(!document.getElementById('rc-bulk').value.includes('영어 발표를 주도함.'))throw Error('edit not written back');
 if(document.getElementById('rc-bulk').value.includes('TOEIC'))throw Error('old text left in bulk');
 })()`);
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/pages/record_draft.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(`(async()=>{
 await __pages.record_draft.render(document.getElementById('page-content'));await __pages.record_draft.init();
 const subj=document.getElementById('rd-subject');subj.value='수학';subj.onchange({target:subj});
 if(!document.querySelector('#rd-ev input[data-ref="ob:7"]'))throw Error('observation evidence missing');
 if(!document.querySelector('#rd-ev input[data-ref="rp:9"]'))throw Error('report evidence missing');
 document.querySelector('.rd-trait[data-t="탐구심 강함"]').click();
 await document.getElementById('rd-gen').onclick();
 await new Promise(r=>setTimeout(r,50));
 if(!document.getElementById('rd-final').value.startsWith('꼭짓점 이동을 설명함. 탐구심이 강함.'))throw Error('draft not shown');
 const auto=JSON.parse(await api.getSetting('record_drafts','{}'))['1|subject|수학'];
 if(!auto||auto.confirmed!==false)throw Error('generated draft not auto-saved as unconfirmed');
 if(!document.getElementById('rd-right').textContent.includes('근거 없는 문장 1개'))throw Error('missing evidence warning');
 if(!document.getElementById('rd-right').textContent.includes('보고서 문장과 거의 같음'))throw Error('copied report sentence not flagged');
 if(!document.getElementById('rd-copy').disabled)throw Error('copy allowed before confirmation');
 const c=document.getElementById('rd-confirm');c.checked=true;c.onchange({target:c});
 if(document.getElementById('rd-copy').disabled)throw Error('copy still blocked after confirmation');
 await document.getElementById('rd-save').onclick();
 // 여러 명 한꺼번에
 window.confirm=()=>true;
 document.querySelector('#rd-mode [data-mode="many"]').click();
 if(!document.getElementById('rb-row-1'))throw Error('batch row missing');
 // 보고서·관찰 기록이 없는 학생도 특성만 골라 두면 만들 수 있다
 if(!document.getElementById('rb-row-2').textContent.includes('기록 없음'))throw Error('no-record student not marked');
 document.querySelector('.rb-traits[data-id="2"]').click();
 document.querySelector('.rt-chip[data-t="성실함"]').click();
 await document.getElementById('rt-save').onclick();
 if(!document.getElementById('rb-row-2').textContent.includes('특성 1개'))throw Error('picked trait not shown');
 if(JSON.parse(await window.api.getSetting('record_draft_traits','{}'))['2|subject|수학'][0]!=='성실함')throw Error('picked trait not saved');
 if(!document.getElementById('rb-run').disabled)throw Error('saved student should not be preselected');
 document.querySelector('[data-pick="all"]').click();
 if(document.getElementById('rb-run').disabled)throw Error('pick all did not select');
 await document.getElementById('rb-run').onclick();
 if(!document.getElementById('rb-row-1').textContent.includes('저장됨'))throw Error('batch result not saved');
 if(!document.getElementById('rb-run').disabled)throw Error('finished student still selected');
 const ta=document.querySelector('.rb-text[data-id="1"]');ta.value='표에서 고친 문장임.';ta.oninput();
 if(document.getElementById('rb-saveall').disabled)throw Error('save all not enabled');
 await document.getElementById('rd-export').onclick();
 await document.getElementById('rb-saveall').onclick();
 const d=JSON.parse(await api.getSetting('record_drafts','{}'))['1|subject|수학'];
 if(d.text!=='표에서 고친 문장임.')throw Error('save all did not persist');
 document.querySelector('[data-pick="all"]').click();
 if(!document.getElementById('rb-cheap'))throw Error('cheap button missing for gemini');
 await document.getElementById('rb-cheap').onclick();
 if(!document.getElementById('rd-batch').textContent.includes('싸게 만드는 중'))throw Error('job banner missing');
 if(!document.getElementById('rb-run').disabled)throw Error('student in pending job still selected');
 await document.querySelector('[data-job-check="j1"]').onclick();
 if(document.querySelector('.rb-text[data-id="1"]').value!=='배치로 만든 문장임.')throw Error('batch result not loaded');
 if(document.getElementById('rd-batch').textContent.includes('싸게 만드는 중'))throw Error('finished job still shown');
 document.querySelector('.rb-open[data-id="1"]').click();
 if(document.getElementById('rd-final').value!=='배치로 만든 문장임.')throw Error('open from batch did not load draft');
 })()`);
 const ex=global.lastExport.rows.find(r=>r.number===1);
 assert.equal(ex.text,'표에서 고친 문장임.');assert.equal(ex.state,'확인 필요');assert.equal(ex.savedAt,'저장 안 됨');assert(ex.bytes>0);assert.equal(global.lastExport.rows.length,2);
 assert(global.draftPayloads.some(p=>!p.evidence.length&&p.traits.join()==='성실함'),'traits-only student was not generated');
 assert.equal(global.lastDraftPayload.evidence[0].ref,'ob:7');assert.deepEqual(global.lastDraftPayload.traits,['탐구심 강함']);
 assert.match(settings.record_drafts,/배치로 만든 문장임/);assert.equal(global.lastBatch.entries[0].payload.subject,'수학');
 const rpEv=global.lastDraftPayload.evidence.find(e=>e.ref==='rp:9');
 {
 const before=JSON.parse(settings.record_drafts)['1|subject|수학'].text;
 global.areaObs=[{id:8,student_id:1,date:'2026-06-01',subject:'동아리',content:'토론 진행을 맡음'},{id:10,student_id:1,date:'2026-06-02',subject:'진로',content:'직업인 면담 질문을 준비함'}];
 global.draftPayloads=[];
 await win.webContents.executeJavaScript(`(async()=>{
 window.confirm=()=>true;const $=id=>document.getElementById(id),area=k=>document.querySelector('#rd-area [data-area="'+k+'"]').click();
 await __pages.record_draft.render($('page-content'));await __pages.record_draft.init();
 document.querySelector('#rd-mode [data-mode="one"]').click();
 area('club');
 if(!$('rd-subject')||$('rd-final'))throw Error('club should ask for a name and start empty');
 $('rd-subject').value='토론반';$('rd-subject').onchange({target:$('rd-subject')});
 if(!$('rd-ev').textContent.includes('토론 진행')||$('rd-ev').textContent.includes('꼭짓점'))throw Error('club evidence not filtered');
 $('rd-all').checked=true;$('rd-all').onchange({target:$('rd-all')});
 const cb=document.querySelector('#rd-ev input[data-ref="ob:7"]');if(!cb||cb.checked)throw Error('other records must be shown unchecked');
 if($('rd-ev').textContent.includes('상담비공개'))throw Error('counseling shown for club');
 await $('rd-gen').onclick();await new Promise(r=>setTimeout(r,50));
 area('behavior');
 if($('rd-subject'))throw Error('behavior has no subject box');
 if($('rd-target').max!=='900')throw Error('behavior limit should be 900 bytes');
 if(!document.querySelector('.rd-trait[data-t="예의 바름"]'))throw Error('behavior traits missing');
 $('rd-all').checked=true;$('rd-all').onchange({target:$('rd-all')});
 const co=document.querySelector('#rd-ev input[data-ref="co:3"]');if(!co||co.checked)throw Error('counseling must be shown unchecked');
 await $('rd-gen').onclick();await new Promise(r=>setTimeout(r,50));
 document.querySelector('#rd-mode [data-mode="many"]').click();
 area('career');
 if($('rb-subject'))throw Error('career has no subject box in batch');
 if($('rb-run').disabled)throw Error('career student with a record should be preselected');
 await $('rb-run').onclick();await $('rd-export').onclick();
 area('autonomy');if(!$('rb-run').disabled)throw Error('no autonomy record, nothing to preselect');
 area('subject');if(document.querySelector('.rb-text[data-id="1"]').value!==${JSON.stringify(before)})throw Error('subject draft lost');
 })()`);
 const P=k=>global.draftPayloads.find(p=>p.area===k);
 assert.deepEqual(P('club').evidence.map(e=>e.ref),['ob:8']);assert.equal(P('club').subject,'토론반');
 assert.deepEqual(P('behavior').evidence.map(e=>e.ref),['ob:7','ob:8','ob:10']);assert.equal(P('behavior').maxChars,300);
 assert.deepEqual(P('career').evidence.map(e=>e.ref),['ob:10']);assert(!JSON.stringify(global.draftPayloads).includes('상담비공개'));
 const dr=JSON.parse(settings.record_drafts);for(const k of ['1|club|토론반','1|behavior|','1|career|'])assert(dr[k]&&dr[k].area===k.split('|')[1],k);
 assert.equal(dr['1|subject|수학'].text,before);assert.equal(global.lastExport.titles.text,'진로활동 특기사항');
 global.areaObs=[];settings.record_draft_area='subject';
 // 학생끼리 비슷한 문장 찾기 → 그 자리에서 고치기
 const both='모둠원의 의견을 끝까지 듣고 정리하여 발표함.';const dr2=JSON.parse(settings.record_drafts);const keep=dr2['1|subject|수학'];
 dr2['1|subject|수학']={...keep,text:'첫 학생만의 문장을 적어 둠. '+both,confirmed:true};dr2['2|subject|수학']={text:both+' 둘째 학생의 다른 내용도 있음.',confirmed:true};settings.record_drafts=JSON.stringify(dr2);
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/record_similarity.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(`(async()=>{
 const $=id=>document.getElementById(id);
 await __pages.record_draft.render($('page-content'));await __pages.record_draft.init();
 await $('rd-similar').onclick();
 if(!$('qs-out').textContent.includes('같은 문장')||!$('qs-out').textContent.includes('1묶음'))throw Error('same sentence not found: '+$('qs-out').textContent);
 [...document.querySelectorAll('.qs-edit')].find(b=>b.parentElement.textContent.includes('2번')).click();
 $('qs-text').value='발표 순서를 나누어 맡고 자료를 손수 만들어 옴.';
 await $('qs-save').onclick();
 if(!$('qs-out').textContent.includes('겹치는 문장이 없습니다'))throw Error('still similar after fix');
 closeModal();
 })()`);
 const dr3=JSON.parse(settings.record_drafts);
 // AI로 모두 고치기: 확인한 학생 문장은 두고, 고른 것만 저장
 settings.record_drafts=JSON.stringify({...dr3,'1|subject|수학':{...dr3['1|subject|수학'],confirmed:true},'2|subject|수학':{text:both+' 둘째 학생의 다른 내용도 있음.',confirmed:false}});
 await win.webContents.executeJavaScript(`(async()=>{
 const $=id=>document.getElementById(id);window.confirm=()=>true;
 await __pages.record_draft.render($('page-content'));await __pages.record_draft.init();
 await $('rd-similar').onclick();
 if(!$('qs-ai-all').textContent.includes('(1개)'))throw Error('one sentence should be rewritten');
 await $('qs-ai-all').onclick();
 if(!$('qs-out').textContent.includes('아직 저장하지 않았습니다'))throw Error('review step missing');
 if(JSON.parse(await api.getSetting('record_drafts','{}'))['2|subject|수학'].text.includes('손뼉'))throw Error('saved before review');
 closeModal();await $('rd-similar').onclick();
 if(!$('qa-save'))throw Error('paid result lost after closing');
 await $('qa-save').onclick();
 if(!$('qs-out').textContent.includes('겹치는 문장이 없습니다'))throw Error('still similar after AI fix');
 closeModal();
 })()`);
 const dr4=JSON.parse(settings.record_drafts);
 assert.equal(dr4['2|subject|수학'].text,'박자를 손뼉으로 나누어 치며 친구의 연습을 도움. 둘째 학생의 다른 내용도 있음.');assert(dr4['1|subject|수학'].confirmed);
 assert.equal(global.rewrites.length,1);assert(global.rewrites[0].others.includes(both));assert.equal(global.rewrites[0].context.trim(),'둘째 학생의 다른 내용도 있음.');
 assert.equal(dr3['2|subject|수학'].text,'발표 순서를 나누어 맡고 자료를 손수 만들어 옴. 둘째 학생의 다른 내용도 있음.');assert.equal(dr3['2|subject|수학'].confirmed,false);
 assert.equal(dr3['1|subject|수학'].confirmed,true);
 dr3['1|subject|수학']=keep;delete dr3['2|subject|수학'];settings.record_drafts=JSON.stringify(dr3);
 }
 assert(rpEv&&rpEv.kind==='학생 보고서'&&/교사 평가: 자료 해석이 정확함/.test(rpEv.text),'report sent as evidence with teacher note');
 await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'src/pages/student_reports.js'),'utf8')+';void 0');
 await win.webContents.executeJavaScript(`(async()=>{
 await __pages.student_reports.render(document.getElementById('page-content'));await __pages.student_reports.init();
 if(!document.querySelector('.sr-item[data-id="9"]'))throw Error('report list missing');
 document.querySelector('.sr-stu[data-id="1"]').click();
 document.getElementById('sr-add').click();
 })()`);
 await win.webContents.executeJavaScript(`(async()=>{
 const sel=document.getElementById('re-stu');if(sel.value!=='1')throw Error('selected student not preset');
 document.getElementById('re-actadd').click();
 document.getElementById('re-actsub').value='체육';document.getElementById('re-acttitle').value='멀리뛰기 이론 보고서';
 await document.getElementById('re-actok').onclick();
 if(document.getElementById('re-subject').value!=='체육'||document.getElementById('re-title').value!=='멀리뛰기 이론 보고서')throw Error('activity did not fill subject/title');
 document.getElementById('re-content').value='포물선 모양 분수대를 관찰함';
 await document.getElementById('re-save').onclick();
 await new Promise(r=>setTimeout(r,50));
 if(document.querySelectorAll('.sr-item').length!==2)throw Error('new report not listed');
 document.getElementById('sr-add').click();
 if(document.getElementById('re-title').value!=='멀리뛰기 이론 보고서')throw Error('last activity not preselected');
 if(!document.querySelector('.re-act[data-k="체육|멀리뛰기 이론 보고서"]'))throw Error('activity chip missing');
 document.querySelector('[data-close]').click();
 document.getElementById('sr-bulk').click();
 if(document.getElementById('rb-title').value!=='멀리뛰기 이론 보고서')throw Error('bulk activity not preselected');
 document.querySelector('[data-close]').click();
 })()`);
 assert.equal(reports.length,2);assert.equal(reports[1].title,'멀리뛰기 이론 보고서');assert.equal(reports[1].subject,'체육');
 assert.deepEqual(JSON.parse(settings.report_activities),[{subject:'체육',title:'멀리뛰기 이론 보고서'}]);
 console.log('Electron smoke passed: isolated bridge, contacts form, memo autosave, timetable navigation save');
 win.destroy();app.quit();
}).catch(error=>{console.error(error);if(win)win.destroy();app.exit(1);});
app.on('will-quit',()=>{try{fs.rmSync(temp,{recursive:true,force:true});}catch{}});
