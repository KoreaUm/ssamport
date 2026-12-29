const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
// Windows에서 내려받으면 줄바꿈이 CRLF라서, 어디서나 같은 글로 비교하도록 맞춘다.
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const index = read('src/index.html');
const section = (source, start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, 'test source boundaries must exist');
  return source.slice(a, b);
};
const context = globals => vm.createContext({ console, setTimeout, clearTimeout, ...globals });
const turn = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };

function database() {
  const localRequire = createRequire(path.join(root, 'src/database.js'));
  const ctx = context({ module: {exports:{}}, require: name => name === 'electron'
    ? {app:{getPath:()=>require('node:os').tmpdir()}} : localRequire(name) });
  vm.runInContext(read('src/database.js'), ctx);
  return new ctx.module.exports({dbPath:':memory:'});
}

test('CSV updates preserve student IDs, attendance, scores, submissions and omitted contacts', () => {
  const db=database();
  try {
    const id=db.addStudent({number:1,name:'원래 이름',class_group:'3학년 2반',phone:'010-1111-2222',gender:'여',note:'기존 메모'});
    const absent=db.addStudent({number:2,name:'CSV에 없는 학생',class_group:'3학년 2반'});
    db.db.prepare("INSERT INTO attendance(student_id,date) VALUES(?,?)").run(id,'2026-10-04');
    db.db.exec("INSERT INTO assessments(id,name) VALUES(1,'평가'); INSERT INTO submissions(id,name) VALUES(1,'과제')");
    db.db.prepare('INSERT INTO assessment_scores(assessment_id,student_id,score) VALUES(1,?,90)').run(id);
    db.db.prepare('INSERT INTO submission_status(submission_id,student_id,submitted) VALUES(1,?,1)').run(id);
    const result=db.importStudentsCSV([{number:1,name:'수정 이름',class_group:'3학년 2반'},{number:3,name:'새 학생',class_group:'3학년 2반',phone:'010-3333-4444'}]);
    assert.equal(result.added,1);assert.equal(result.updated,1);
    const student=db.getStudents().find(s=>s.id===id);
    assert.equal(student.name,'수정 이름');assert.equal(student.phone,'010-1111-2222');assert.equal(student.gender,'여');assert.equal(student.note,'기존 메모');
    assert(db.getStudents().some(s=>s.id===absent));
    for(const table of ['attendance','assessment_scores','submission_status']) assert.equal(db.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,1);
    db.updateStudent(id,{name:'이름만 수정'});
    assert.equal(db.getStudents().find(s=>s.id===id).phone,'010-1111-2222');
  } finally {db.close();}
});

test('failed or duplicate CSV imports roll back the entire batch', () => {
  const db=database();
  try {
    db.addStudent({number:1,name:'기존',class_group:'1학년 1반'});
    const before=JSON.stringify(db.getStudents());
    assert.throws(()=>db.importStudentsCSV([{number:1,name:'갱신',class_group:'1학년 1반'},{number:2,name:'',class_group:'1학년 1반'}]));
    assert.equal(JSON.stringify(db.getStudents()),before);
    assert.throws(()=>db.importStudentsCSV([{number:2,name:'새 학생',class_group:'1학년 1반'},{number:2,name:'중복',class_group:'1학년 1반'}]));
    assert.equal(JSON.stringify(db.getStudents()),before);
  } finally {db.close();}
});

test('calendar dates advance one civil day in Seoul, including year/leap boundaries', () => {
  const ctx=context({});
  vm.runInContext(section(read('preload.js'),'function calendarNextDay','function buildTodoCalendarEvent'),ctx);
  vm.runInContext(section(index,'  function addOneDay','  function normalizeCalendarDate'),ctx);
  for(const [input,expected] of [['2026-10-04','2026-10-05'],['2026-12-31','2027-01-01'],['2028-02-28','2028-02-29'],['2028-02-29','2028-03-01']]) {
    assert.equal(ctx.calendarNextDay(input),expected);assert.equal(ctx.addOneDay(input),expected);
  }
});

test('mutable facade preserves native bridge and enables exactly one local/cloud setting write', async () => {
  const calls=[];const native=Object.freeze({setSetting:async()=>{calls.push('local');return true;}});
  const ctx=context({window:{nativeApi:native,dispatchEvent:()=>{}},CustomEvent:class {},pushCloudSettingNow:async()=>calls.push('cloud'),isApplyingRemoteData:()=>false});
  vm.runInContext(read('src/api.js'),ctx);
  ctx.api=ctx.window.api;ctx.originalSetSetting=ctx.api.setSetting.bind(ctx.api);
  vm.runInContext(section(index,'  api.setSetting = function','  // *Raw'),ctx);
  await ctx.api.setSetting('class_year','3');
  assert.deepEqual(calls,['local','cloud']);assert.notEqual(ctx.api.setSetting,native.setSetting);
});

function navigationContext(loadPage) {
  const ctx=context({navigationVersion:0,navigationQueue:Promise.resolve(),activePage:'original',currentPage:'original',pageCache:{},window:{},flushActivePage:async()=>{},loadPage,menuGroups:[],_usageOnLeave:()=>{},syncActiveTabs:()=>{},findMenuPage:()=>null,text:()=>{},setDashboardControls:()=>{},document:{getElementById:()=>({innerHTML:'',style:{}})},toast:()=>{}});
  vm.runInContext(section(index,'  function navigateTo(key)','  function updateClassInfo()'),ctx);
  return ctx;
}

test('navigation ignores stale loads and does not overlap render/init', async () => {
  const first=deferred(), init=deferred(), events=[];
  const ctx=navigationContext(key => key==='first'?first.promise:Promise.resolve({render:()=>events.push(key)}));
  const a=ctx.navigateTo('first');await turn();
  const b=ctx.navigateTo('second');first.resolve({render:()=>events.push('stale')});await Promise.all([a,b]);
  assert.deepEqual(events,['second']);assert.equal(ctx.currentPage,'second');
  ctx.loadPage=async key=>({render:()=>events.push(key),init:()=>key==='slow'?init.promise:undefined});
  const c=ctx.navigateTo('slow');await turn();const d=ctx.navigateTo('last');await turn();
  assert.equal(events.at(-1),'slow');init.resolve();await Promise.all([c,d]);
  assert.equal(events.at(-1),'last');assert.equal(ctx.currentPage,'last');
});

test('navigation retains editor if saving fails', async () => {
  const ctx=navigationContext(async()=>({render:()=>assert.fail('must not render')}));
  ctx.flushActivePage=async()=>{throw new Error('disk full');};
  await ctx.navigateTo('other');assert.equal(ctx.currentPage,'original');
});

test('time table captures values before DOM removal and retries failed writes', async () => {
  const source=read('src/pages/timetable.js');const cells={};let writes=[],fail=false;
  for(let d=0;d<5;d++)for(let p=1;p<=7;p++)cells[`ts-${d}-${p}`]={value:d===0&&p===1?'수학':''};
  const ctx=context({MAX_PERIOD:7,pendingCells:null,autosaveTimer:null,saveQueue:Promise.resolve(),timetableData:{},document:{getElementById:id=>cells[id]||null},api:{replaceTimetable:async data=>{if(fail)throw new Error('disk full');writes.push(JSON.parse(JSON.stringify(data)));}},renderTable:()=>{},setStatus:()=>{},toast:()=>{}});
  vm.runInContext(section(source,'function readTableData()','async function onImageSelected'),ctx);
  ctx.scheduleAutosave();for(const key of Object.keys(cells))delete cells[key];
  await ctx.flushAutosave();assert.equal(writes[0][0].subject,'수학');
  ctx.pendingCells=[{subject:'영어'}];fail=true;await assert.rejects(ctx.flushAutosave());
  fail=false;await ctx.flushAutosave();assert.equal(writes.at(-1)[0].subject,'영어');
});

test('memo autosaves on input and flushes before changing dates or leaving', async () => {
  const els={};for(const id of ['mp','mn','ms','mt','ml','mc','md'])els[id]={value:'',textContent:'',innerHTML:'',disabled:false};
  const saved=new Map(),writes=[];let page;
  const ctx=context({document:{getElementById:id=>els[id]},today:()=> '2026-10-04',api:{getDailyMemos:async()=>[],getDailyMemo:async date=>saved.get(date)||'',setDailyMemo:async(date,text)=>{saved.set(date,text);writes.push([date,text]);}},toast:()=>{},window:{registerPage:(_,mod)=>page=mod}});
  vm.runInContext(read('src/pages/daily_memo.js'),ctx);
  await page.render({innerHTML:'',style:{}});await page.init();
  els.mt.value='작성한 내용';els.mt.oninput();await ctx.window.__msel('2026-10-05');
  assert.equal(saved.get('2026-10-04'),'작성한 내용');assert.equal(els.mt.value,'');
  els.mt.value='다음 날 메모';els.mt.oninput();await page.beforeLeave();
  assert.equal(saved.get('2026-10-05'),'다음 날 메모');assert.equal(writes.length,2);
});

test('cloud updates preserve current editor and never initialize detached pages', async () => {
  const calls=[];
  const ctx=context({window:{updateClassInfo:async()=>calls.push('header'),reloadTopNavigation:async()=>calls.push('nav'),__pages:{dashboard:{refresh:()=>assert.fail('no redraw')},timetable:{init:()=>assert.fail('no detached init')}}},buildCloudSettingsPayload:data=>data,withRemoteApply:fn=>Promise.resolve().then(fn),originalSetSetting:async()=>{},localStorage:{setItem:()=>{}},api:{replaceTimetable:async()=>calls.push('database')}});
  vm.runInContext(section(index,'  function refreshSharedPages()','  window.syncCloudSharedNow'),ctx);
  vm.runInContext(section(index,'  function applyCloudSettingsPayload','  function sanitizeTodoForCloud'),ctx);
  vm.runInContext(section(index,'  function applyCloudSharedItems','  window.syncCloudSettingsNow'),ctx);
  await ctx.applyCloudSettingsPayload({teacher_name:'교사'});await ctx.applyCloudSharedItems(null,[]);
  assert(calls.includes('database'));assert(calls.includes('header'));
});

test('all edited renderer scripts and inline HTML scripts parse', () => {
  for(const file of ['main.js','preload.js','src/api.js','src/database.js','src/pages/students.js','src/pages/timetable.js','src/pages/daily_memo.js'])new vm.Script(read(file),{filename:file});
  for(const file of ['src/index.html','src/widget.html'])for(const match of read(file).matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(match[1].trim())new vm.Script(match[1],{filename:file});
});

test('Google OAuth configuration loads local credentials and rejects mismatched client IDs', () => {
  const {resolveGoogleOAuthConfig,parseDesktopClient}=require('../src/google_oauth_config');
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'oauth-config-test-'));
  const file=path.join(temp,'client.json');
  const clientId='test-client.apps.googleusercontent.com';
  try {
    assert.equal(resolveGoogleOAuthConfig({clientId,env:{}}).clientSecret,'');
    fs.writeFileSync(file,JSON.stringify({installed:{client_id:clientId,client_secret:'test-only-local-value'}}));
    const options={clientId,env:{},paths:[file],bundledSecret:'test-only-bundled-value'};
    assert.equal(resolveGoogleOAuthConfig(options).clientSecret,'test-only-local-value');
    assert.equal(resolveGoogleOAuthConfig({...options,env:{GOOGLE_CALENDAR_CLIENT_SECRET:'test-only-env-value'}}).clientSecret,'test-only-env-value');
    assert.throws(()=>parseDesktopClient({web:{client_id:clientId,client_secret:'test'}},clientId));
    assert.throws(()=>parseDesktopClient({installed:{client_id:'wrong',client_secret:'test'}},clientId));
    fs.writeFileSync(file,'invalid json');
    assert.throws(()=>resolveGoogleOAuthConfig(options));
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});

test('Google token refresh includes resolved secret and reports configuration read failures', async () => {
  const handlers={};let config={clientId:'test-client',clientSecret:'test-only-value'},payload,requests=0;
  const ctx=context({ipcMain:{handle:(name,fn)=>handlers[name]=fn},getGoogleCalendarOAuthConfig:()=>config,URLSearchParams,Buffer,
    httpsRequestJson:async(_url,_method,_headers,body)=>{requests++;payload=new URLSearchParams(body);return {data:'{"access_token":"test-token"}',statusCode:200};}});
  vm.runInContext(section(read('main.js'),"ipcMain.handle('gcal-refresh-token'",'async function googleCalendarRequest'),ctx);
  const result=await handlers['gcal-refresh-token']({},'test-refresh-token');
  assert.equal(result.access_token,'test-token');assert.equal(payload.get('client_secret'),'test-only-value');
  config={error:'configuration read failed'};
  assert((await handlers['gcal-refresh-token']({},'test-refresh-token')).error);assert.equal(requests,1);
});


test('existing Google client credentials remain paired even when the built-in client differs', () => {
  const {resolveGoogleOAuthConfig}=require('../src/google_oauth_config');
  const result=resolveGoogleOAuthConfig({clientId:'built-in-client',bundledSecret:'bundled-test-secret',
    savedClientId:'existing-client',savedClientSecret:'existing-test-secret',
    env:{GOOGLE_CALENDAR_CLIENT_SECRET:'environment-test-secret'}});
  assert.deepEqual(result,{clientId:'existing-client',clientSecret:'existing-test-secret'});
  const partial=resolveGoogleOAuthConfig({clientId:'built-in-client',bundledSecret:'bundled-test-secret',savedClientSecret:'unpaired-test-secret',env:{}});
  assert.deepEqual(partial,{clientId:'built-in-client',clientSecret:'bundled-test-secret'});
});

test('Google reconnect uses saved credentials without requesting a JSON file', async () => {
  const handlers={};let callback,authUrl,tokenBody,browserMessage;
  const {resolveGoogleOAuthConfig}=require('../src/google_oauth_config');
  const server={listen:(_port,_host,ready)=>ready(),address:()=>({port:12345}),on:(_name,fn)=>{callback=fn;},close:()=>{}};
  const ctx=context({ipcMain:{handle:(name,fn)=>handlers[name]=fn},resolveGoogleOAuthConfig,
    GOOGLE_CALENDAR_CLIENT_ID:'built-in-client',GOOGLE_CALENDAR_CLIENT_SECRET:'',
    db:{getSetting:key=>({gcal_client_id:'existing-client',gcal_client_secret:'existing-test-secret'}[key]||'')},
    app:{getPath:()=>'/unused',isPackaged:true},path,__dirname:root,
    GOOGLE_OAUTH_SCOPES:['test-scope'],http:{createServer:()=>server},shell:{openExternal:url=>{authUrl=new URL(url);}},
    createPkcePair:()=>({verifier:'test-verifier',challenge:'test-challenge'}),URL,URLSearchParams,Buffer,
    setTimeout:()=>1,clearTimeout:()=>{},dialog:{showMessageBox:()=>assert.fail('must not require a new JSON file')},
    httpsRequestJson:async(_url,_method,_headers,body)=>{tokenBody=new URLSearchParams(body);return {data:'{"refresh_token":"test-refresh"}',statusCode:200};}
  });
  const main=read('main.js');
  vm.runInContext(section(main,'function getGoogleCalendarOAuthConfig','function buildManualPdfHtml'),ctx);
  vm.runInContext(section(main,"ipcMain.handle('gcal-oauth-start'","ipcMain.handle('gcal-refresh-token'"),ctx);
  const result=handlers['gcal-oauth-start']({});
  await callback({url:'/?code=test-code'},{writeHead:()=>{},end:value=>{browserMessage=value;}});
  assert.equal((await result).refresh_token,'test-refresh');
  assert.equal(authUrl.searchParams.get('client_id'),'existing-client');
  assert.equal(tokenBody.get('client_id'),'existing-client');
  assert.equal(tokenBody.get('client_secret'),'existing-test-secret');
  assert(browserMessage.includes('연동 완료'));
});

test('backup restore reopens the connection for the same account', async () => {
  const db=database(); const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'restore-test-'));
  try {
    const backup=path.join(temp,'backup.db');const target=path.join(temp,'target.db');
    db.addStudent({number:1,name:'백업 학생'});await db.backupTo(backup);
    await db.backupTo(target);
    const D=db.constructor;const active=new D({dbPath:target});active.addStudent({number:2,name:'복원 전 학생'});
    const ctx=context({db:active,activeDbUserId:'same',claudeModels:require(path.join(root,'src/claude_models.js')),AppDatabase:class extends D {
      constructor(){super({dbPath:target});}
      static getPathForUser(){return target;}
      static getDefaultPath(){return target;}
    },path,fs,removeSqliteSidecars:file=>{for(const suffix of ['-wal','-shm'])if(fs.existsSync(file+suffix))fs.rmSync(file+suffix);}});
    vm.runInContext(section(read('main.js'),'function openDatabaseForUser','function clearLocalGradeDataEverywhere'),ctx);
    active.close();fs.copyFileSync(backup,target);
    const result=ctx.openDatabaseForUser('same');
    assert.equal(result.migrated,false);assert.equal(result.skippedExistingAccount,false);
    const opened=result.db;
    assert.equal(opened.getStudents().length,1);assert.notEqual(opened,active);opened.close();
  } finally {db.close();fs.rmSync(temp,{recursive:true,force:true});}
});

test('SQLite snapshot includes committed WAL data while the source is open', () => {
  const helper=database();const D=helper.constructor;helper.close();
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wal-snapshot-'));
  const source=new D({dbPath:path.join(temp,'source.db')});
  try {
    source.addStudent({number:1,name:'최신 학생'});
    D.snapshotFile(source.getPath(),path.join(temp,'copy.db'));
    const copy=new D({dbPath:path.join(temp,'copy.db')});
    assert.equal(copy.getStudents()[0].name,'최신 학생');copy.close();
  } finally {source.close();fs.rmSync(temp,{recursive:true,force:true});}
});

test('score batches clear blanks, reject invalid ranges and roll back partial writes', () => {
  const db=database();try{
    const id=db.addStudent({number:1,name:'학생'}),assessment=db.addAssessment({name:'평가',max_score:20});
    const item={student_id:id,assessment_id:assessment};
    db.setAssessmentScore({...item,score:10});
    assert.throws(()=>db.setAssessmentScores([{...item,score:15},{...item,score:21}]));
    assert.equal(db.getAssessmentScores(assessment)[0].score,10);
    for(const score of [-1,NaN,Infinity,21])assert.throws(()=>db.setAssessmentScore({...item,score}));
    db.setAssessmentScores([{...item,score:''}]);assert.equal(db.getAssessmentScores(assessment).length,0);
    db.setAssessmentScore({...item,score:0});assert.equal(db.getAssessmentScores(assessment)[0].score,0);
  }finally{db.close();}
});

test('deleted tasks stay deleted until both external deletions are acknowledged', () => {
  const db=database();try{
    const id=db.addTodo({title:'삭제할 일'});db.setTodoGoogleTaskId(id,'task-1');db.setTodoGcalId(id,'calendar-1');
    db.deleteTodo(id);assert.equal(db.getTodos(true).length,0);assert.equal(db.getGoogleDeletions().length,2);
    db.applyGoogleTask({id:'task-1',title:'서버에 남음'});assert.equal(db.getTodos(true).length,0);
    db.acknowledgeGoogleDeletion('task','task-1');assert.equal(db.getGoogleDeletions().length,1);
    db.acknowledgeGoogleDeletion('calendar','calendar-1');assert.equal(db.getGoogleDeletions().length,0);
    db.setTodoGoogleTaskId(id,'late-response');assert.equal(db.getGoogleDeletions()[0].remote_id,'late-response');
  }finally{db.close();}
});

test('Google task conflict handling compares instants and keeps unsent local edits', () => {
  const db=database();try{
    db.applyGoogleTask({id:'remote',title:'첫 내용',updated:'2026-10-05T01:00:00Z'});
    db.applyGoogleTask({id:'remote',title:'500ms 후',updated:'2026-10-05T01:00:00.500Z'});
    assert.equal(db.getTodos(true)[0].title,'500ms 후');
    const todo=db.getTodos(true)[0];db.updateTodo(todo.id,{title:'로컬 변경'});
    db.applyGoogleTask({id:'remote',title:'덮어쓰기',updated:'2099-01-01T00:00:00Z'});
    assert.equal(db.getTodos(true)[0].title,'로컬 변경');
    db.markTodoGoogleSynced(todo.id,'wrong-timestamp');assert.equal(db.getTodos(true)[0].google_dirty,1);
    const latest=db.getTodos(true)[0];db.markTodoGoogleSynced(latest.id,latest.updated_at);assert.equal(db.getTodos(true)[0].google_dirty,0);
  }finally{db.close();}
});

test('cloud save failure propagates to logout and close instead of claiming success', async () => {
  const ctx=context({authUser:{uid:'user'},window:{syncCloudNow:async()=>{throw Error('network failure');}},getLocalDeviceId:()=> 'device',getSessionDoc:()=>assert.fail('must not release session on failed sync')});
  vm.runInContext(section(index,'  function releaseCurrentSession()','  function ensureAuthOverlay()'),ctx);
  await assert.rejects(ctx.releaseCurrentSession(),/network failure/);
});

test('class-specific assessment statistics count only matching students and scores', async () => {
  let output;const ctx=context({window:{registerPage:()=>{}},document:{getElementById:()=>({set innerHTML(value){output=value;}})},api:{getAssessments:async()=>[{id:1,name:'평가',class_group:'1반',max_score:100}],getStudents:async()=>[{id:1,class_group:'1반'},{id:2,class_group:'2반'}],getAssessmentScores:async()=>[{student_id:1,score:90},{student_id:2,score:10}]}});
  vm.runInContext(section(read('src/pages/statistics.js'),'async function loadAStat()','window.registerPage'),ctx);
  await ctx.loadAStat();assert(output.includes('1/1명'));assert(output.includes('90.0점'));
});

test('official document navigation can be cancelled without losing edits', async () => {
  const ctx=context({documentDirty:true,confirm:()=>false});
  vm.runInContext(section(read('src/pages/official_document.js'),'  function beforeLeave()','  function init()'),ctx);
  assert.equal(ctx.beforeLeave(),false);assert.equal(ctx.documentDirty,true);
  ctx.confirm=()=>true;assert.equal(ctx.beforeLeave(),true);assert.equal(ctx.documentDirty,false);
  const nav=navigationContext(()=>assert.fail('cancelled editor must remain mounted'));
  nav.flushActivePage=async()=>false;await nav.navigateTo('other');assert.equal(nav.currentPage,'original');
});

test('Google sync stops on failed deletion and retries pending local changes without resurrection', async () => {
  const db=database();try{
    const removed=db.addTodo({title:'삭제'});db.setTodoGoogleTaskId(removed,'gone');db.deleteTodo(removed);
    let failDelete=true,remote=[{id:'gone',title:'삭제',updated:'2026-10-05T00:00:00Z'}];
    const ctx=context({window:{},console,getGoogleTasksToken:async()=> 'token',
      buildGoogleTaskFromLocal:(_,todo)=>todo,syncTodoCalendarAfterUpdate:async()=>true,
      originalDeleteTodo:async id=>db.deleteTodo(id),originalSetTodoGoogleTaskId:async(id,task)=>db.setTodoGoogleTaskId(id,task),
      api:{flushGoogleDeletions:async()=>{
        if(failDelete)return {error:'offline'};
        for(const item of db.getGoogleDeletions()){remote=remote.filter(t=>t.id!==item.remote_id);db.acknowledgeGoogleDeletion(item.kind,item.remote_id);}
        return {ok:true};
      },googleTasksListTasks:async()=>({items:remote}),getTodos:async()=>db.getTodos(true),applyGoogleTask:async task=>db.applyGoogleTask(task),
      googleTasksAddTask:async(_,todo)=>{remote.push({id:'new',title:todo.title});return {id:'new'};},
      googleTasksUpdateTask:async(_,id,todo)=>{Object.assign(remote.find(t=>t.id===id),{title:todo.title});return {id};},
      markTodoGoogleSynced:async(id,time)=>db.markTodoGoogleSynced(id,time)}});
    vm.runInContext(section(index,'  var _gtasksSyncing','  function syncWithGoogleTasks()'),ctx);
    assert((await ctx.performGoogleTaskSync()).error);assert.equal(db.getTodos(true).length,0);
    failDelete=false;assert((await ctx.performGoogleTaskSync()).ok);assert.equal(db.getTodos(true).length,0);
    const id=db.addTodo({title:'오프라인 작성'});assert((await ctx.performGoogleTaskSync()).ok);
    assert.equal(remote[0].title,'오프라인 작성');assert.equal(db.getTodos(true)[0].google_dirty,0);
    db.updateTodo(id,{title:'수정 재시도'});assert((await ctx.performGoogleTaskSync()).ok);
    assert.equal(remote[0].title,'수정 재시도');assert.equal(db.getTodos(true)[0].google_dirty,0);
  }finally{db.close();}
});


test('assessment score writes reject students in a different class even with the same number', () => {
  const db=database();
  try {
    const first=db.addStudent({number:1,name:'가',class_group:'1학년 1반'});
    const other=db.addStudent({number:1,name:'나',class_group:'1학년 2반'});
    const assessment=db.addAssessment({name:'음악',class_group:'1학년 1반',max_score:100});
    assert.throws(()=>db.setAssessmentScores([{assessment_id:assessment,student_id:first,score:80},{assessment_id:assessment,student_id:other,score:90}]),/대상 학급/);
    assert.equal(db.getAssessmentScores(assessment).length,0);
    db.setAssessmentScore({assessment_id:assessment,student_id:first,score:80});
    assert.equal(db.getAssessmentScores(assessment)[0].student_id,first);
  } finally { db.close(); }
});

test('password reset validates email, prevents duplicate requests and allows retry after failure', async () => {
  const pending=deferred();let requests=0;
  const input={value:' Teacher@Example.com ',checkValidity:()=>true,focus:()=>{}};
  const button={disabled:false,textContent:''},status={textContent:''};
  const ctx=context({document:{getElementById:id=>({'auth-reset-email':input,'auth-reset-send':button,'auth-reset-status':status}[id])},
    normalizeEmail:v=>v.trim().toLowerCase(),ensureFirebase:()=>{},
    firebaseAuth:{sendPasswordResetEmail:email=>{requests++;assert.equal(email,'teacher@example.com');return pending.promise;}},
    parseFirebaseError:()=> '네트워크 연결을 확인해 주세요.'});
  vm.runInContext(section(read('src/index.html'),'  async function sendAuthPasswordReset()', '  function renderAuthOverlay('),ctx);
  input.checkValidity=()=>false;await ctx.sendAuthPasswordReset();assert.equal(requests,0);
  input.checkValidity=()=>true;const first=ctx.sendAuthPasswordReset();await ctx.sendAuthPasswordReset();assert.equal(requests,1);assert.equal(button.disabled,true);
  pending.reject({code:'auth/network-request-failed'});await first;assert.equal(button.disabled,false);assert.match(status.textContent,/네트워크/);
  ctx.firebaseAuth.sendPasswordResetEmail=async()=>{};await ctx.sendAuthPasswordReset();assert.match(status.textContent,/스팸함/);assert.equal(ctx.firebaseAuth.languageCode,'ko');
  ctx.firebaseAuth.sendPasswordResetEmail=async()=>{throw {code:'auth/too-many-requests'};};await ctx.sendAuthPasswordReset();assert.match(status.textContent,/잠시 후/);
  ctx.firebaseAuth.sendPasswordResetEmail=async()=>{throw {code:'auth/user-not-found'};};await ctx.sendAuthPasswordReset();assert.match(status.textContent,/가입된 이메일이면/);
});

test('school documents use the shared school and preserve external agency references', async () => {
  let school='충주상업고등학교';
  const ctx=context({window:{},api:{getSetting:async key=>key==='school_name'?school:'한국고'},localStorage:{getItem:()=> '한국고'}});
  vm.runInContext(read('src/school_profile.js'),ctx);
  assert.equal(await ctx.window.schoolProfile.name(),'충주상업고등학교');
  school='다른고등학교';
  assert.equal(await ctx.window.schoolProfile.name(),'다른고등학교');
  const sv=require('../src/sv/core');
  const x=sv.makeCtx({school},{refs:{intake:{no:'1234',date:'2026-10-06'},outcome:{no:'77'}}},{id:'D2'});
  assert.equal(x.ref('intake'),'다른고등학교-1234(2026. 10. 6.)');
  assert.equal(x.ref('outcome'),'학교지원센터-77');
});

// ── 학교폭력 공문·서식 ──
const svText=xml=>[...xml.matchAll(/<hp:t[ >](.*?)<\/hp:t>/gs)].map(m=>m[1].replace(/<[^>]+>/g,'')).join('').replace(/\s+/g,'');
const svCase=()=>{
  const st=(role,name,o)=>({role,name,school:'',grade:'2',cls:'3',num:'7',gender:'남',birth:'2012-05-06',guardian:name+'부',gPhone:'010-0000-0000',...o});
  return {profile:{school:'행복중학교',teacher:'박책임',eduOffice:'충주교육지원청',members:[{role:'교감',name:'이교감'}]},
    c:{year:'2026',seq:'3',kind:'학교폭력',receivedDate:'2026-03-04',receivedTime:'14:30',types:['신체폭력'],summary:'사안 내용',students:[st('피해관련','가가가',{num:'9'}),st('가해관련','나나나',{athlete:true}),st('가해관련','다다다',{cls:'4'})],session:'2',meetDate:'2026-03-16',meetTime:'15:30',refs:{intake:{no:'1001',date:'2026-03-05'},meetResult:{no:'1200',date:'2026-03-17'},outcome:{no:'777',date:'2026-04-21'}}}};
};
const svBuild=(id,profile,c,f)=>{
  const engine=require('../src/sv/engine'),core=require('../src/sv/core');
  const st={id,clean:true,f:f||{}};st.ops=core.neededOps(id,profile,c,st);
  const r=core.compose(engine.getModel(id,st.ops),profile,c,st);
  const buf=engine.buildHwpx({id,edits:r.edits,drop:r.drop,dropTbl:r.dropTbl,ops:st.ops});
  const files=require('../src/sv/zip').readZip(buf);
  return {r,files,xml:files['Contents/section0.xml'].toString('utf8'),text:svText(files['Contents/section0.xml'].toString('utf8'))};
};

test('school violence pack keeps every official document and form from the guidebook', () => {
  const engine=require('../src/sv/engine'),core=require('../src/sv/core');
  const list=engine.list();const ids=new Set(list.map(d=>d.id));
  for(let i=1;i<=32;i++)assert(ids.has('D'+i),'공문'+i);
  for(let i=1;i<=45;i++)assert(ids.has('F'+i),'서식'+i);
  for(const id of ['F5-1','F5-2','F38-1','F체크리스트','G-qna','G-criteria'])assert(ids.has(id),id);
  // 2026 책자 전체 글자 수(공백 제외). 묶음을 다시 만들 때 누락이 생기면 여기서 걸린다.
  assert.equal(engine.loadPack().docs.reduce((n,d)=>n+svText(d.xml).length,0),99148);
  // 왼쪽 목록에서 빠진 문서가 없어야 한다.
  const shown=new Set(core.STAGES.flatMap(s=>[...s.docs,...s.forms,...s.guides]).concat(core.COMMON.forms,core.COMMON.guides));
  assert.deepEqual(list.map(d=>d.id).filter(id=>!shown.has(id)),[]);
});

test('school violence forms saved without edits are identical to the guidebook originals', () => {
  const engine=require('../src/sv/engine'),{readZip}=require('../src/sv/zip'),{DOMParser}=require('@xmldom/xmldom');
  for(const d of engine.loadPack().docs){
    const files=readZip(engine.buildHwpx({id:d.id}));const xml=files['Contents/section0.xml'].toString('utf8');
    assert.equal(svText(xml),svText(d.xml),d.id);
    assert.equal((xml.match(/<hp:tc /g)||[]).length,(d.xml.match(/<hp:tc /g)||[]).length,d.id);
    assert(new DOMParser({onError(){throw Error('XML 오류 '+d.id)}}).parseFromString(xml,'text/xml'));
  }
});

test('every school violence document composes with case data and leaves no guide-only notes in the draft body', () => {
  const engine=require('../src/sv/engine');const {profile,c}=svCase();
  for(const d of engine.list().filter(x=>x.kind!=='guide')){
    const {r,text}=svBuild(d.id,profile,c);assert(text.length>20,d.id);
    if(d.kind==='doc'){
      assert(!/※|☞|★|수신내부결재|<서식/.test(text.replace('※사안조사후사실확인작성','')),d.id+' 본문에 안내 문구가 남음');
      assert(/끝\.$/.test(text),d.id+' 끝 표시');assert(r.doc.title,d.id);
    } else assert(!/^<서식/.test(text),d.id);
    assert(!/[○◯△0O]{2,4}(초|중|고)-(20○○|2026)-/.test(text),d.id+' 사안번호 미치환');
  }
});

test('school violence drafts use official numbering, references, recipients and corrected article numbers', () => {
  const {profile,c}=svCase();
  const body=id=>{const {r,xml}=svBuild(id,profile,c);return {r,lines:[...xml.matchAll(/<hp:p [^>]*>.*?<\/hp:p>/gs)].map(m=>m[0].replace(/<[^>]+>/g,''))};};
  assert(body('D2').lines.includes('    1) 가해관련 학생: 나나나(2-3), 다다다(2-4)'));
  assert(body('D2').lines.includes('  나. 행복중학교-1001(2026. 3. 5.)'));
  assert(body('D3').lines.some(l=>l.includes('제17조 제1항 제6호 출석정지')));
  const d4=svBuild('D4',profile,c);assert.equal(d4.r.doc.to,'수신자 참조(충청북도교육청 인성시민과, 충주교육지원청 학교지원센터)');assert.equal(d4.r.doc.title,'학교폭력 사안접수 보고(행복중-2026-3호)');
  const abuse=svBuild('D4',profile,{...c,kind:'아동학대'});assert.equal(abuse.r.doc.title,'아동학대 사안접수 보고');assert(abuse.text.includes('아동학대사안접수보고서1부'));assert(!abuse.text.includes('학교폭력사안접수보고서'));
  assert(svBuild('D10',profile,c).text.includes('2026.3.16.(월)15:30'));
  assert(svBuild('D14',profile,c).text.endsWith('6.학생선수확인을위한관련서류1부.끝.')===false);
  assert(svBuild('D14',profile,c).text.endsWith('5.학생선수확인을위한관련서류1부.끝.'));
  assert(svBuild('D12',profile,c,{way:'종결'}).text.includes('학교장종결을하고자합니다'));
});

test('school violence tables grow with the number of students and row edits keep manual text in place', () => {
  const engine=require('../src/sv/engine'),core=require('../src/sv/core');const {profile,c}=svCase();
  const f10=svBuild('F10',profile,c);
  for(const n of ['가가가','나나나','다다다'])assert(f10.text.includes(n));
  const t=f10.xml.match(/<hp:tbl [^>]*rowCnt="(\d+)" colCnt="15"/);assert.equal(t[1],'23');
  const map=engine.rowOp('F8',[],{tid:1,row:6});const model=engine.getModel('F8',[]);const ed=new core.Ed(model);
  const pid=ed.cell(1,15,2).blocks[0].pid;const moved=core.shiftManual({[pid]:{atoms:{0:'직접 쓴 글'}}},map);
  const after=new core.Ed(engine.getModel('F8',[{tid:1,row:6}]));
  assert.deepEqual(Object.keys(moved).map(Number),[after.cell(1,16,2).blocks[0].pid]);
});

test('school violence case and student data never enters the cloud sync allow-list', () => {
  const source=read('src/index.html');
  const list=source.slice(source.indexOf('var CLOUD_SYNC_KEYS = ['),source.indexOf('];',source.indexOf('var CLOUD_SYNC_KEYS = [')));
  assert(list.includes('"school_name"'));assert(!/["']sv_/.test(list));
  const keys=[...read('src/sv/page.js').matchAll(/setSetting\('([a-z_]+)'/g)].map(m=>m[1]);
  assert(keys.length>=4);for(const key of keys)assert(key.startsWith('sv_'),key);
});

test('statement summaries hide every related student name before anything leaves the PC', () => {
  const M=require('../src/sv/mask');
  const students=[{role:'피해관련',name:'김민수'},{role:'가해관련',name:'이서준'},{role:'가해관련',name:'박지'},{role:'목격',name:'최하은'}];
  const terms=M.buildTerms({students,schools:['행복중학교'],extra:['짱구']});
  const r=M.mask('민수야, 민 수, 이 서 준, 박지, 하은이, 짱구, 행복중 2학년 3반 7번, 010-1234-5678, 20307, 10000원',terms);
  for(const word of ['민수','민 수','서준','이 서 준','박지','하은','짱구','행복중','010','20307'])assert(!r.text.includes(word),word);
  assert(r.text.includes('10000원'));
  assert.deepEqual(M.leftovers(r.text,terms),[]);
  assert.deepEqual(M.leftovers('김민수가 그랬다',terms),['김민수','민수']);
  // AI에 가는 기호에는 피해·가해 구분이 없고, 명단 순서를 바꿔도 같은 학생은 같은 기호다.
  const codes=M.codesFor(students);
  assert(codes.every(c=>/^학생[A-Z]$/.test(c.code)));assert(!/피해|가해|목격/.test(r.text));
  assert.deepEqual(M.codesFor([...students].reverse()).map(c=>c.name+c.code).sort(),codes.map(c=>c.name+c.code).sort());
  const 민수=codes.find(c=>c.name==='김민수').code,서준=codes.find(c=>c.name==='이서준').code;
  assert.equal(M.unmask(`[${서준}]이 ${민수}를 밀었다고 진술함`,students),'이서준이 김민수를 밀었다고 진술함');
  assert(!/피해관련A|가해관련1|피해관련주장/.test(M.SUMMARY_PROMPT),'지시문에 피해·가해 전제가 없음');
  // 예전 기호로 받아 둔 요약도 되돌린다.
  assert.equal(M.unmask('[가해관련1]이 [피해관련A]를 밀었고 목격학생1이 봄',students),'이서준이 김민수를 밀었고 최하은이 봄');
  assert.equal(M.unmask('[가린말1]이라고 부름, [학교1] 앞',students,terms),'짱구이라고 부름, 행복중학교 앞');
  // 앱 안 요약과 '프롬프트 복사'가 같은 지시문을 쓰고, 지시문에 기호를 그대로 쓰라는 말이 있어야 붙여넣은 답을 되돌릴 수 있다.
  assert(M.SUMMARY_PROMPT.includes('대괄호까지 포함해'));
  // 교육청에 보내는 글에서는 '(확인서1, 확인서2)' 같은 번호를 모두 뺀다.
  assert.equal(M.stripCites('I와 C가 진술함(확인서1, 확인서2). 확인서3에서 G는 그렇다고 함. A는 말함 (근거: 확인서8)'),'I와 C가 진술함. G는 그렇다고 함. A는 말함');
  assert.equal(M.stripCites('다툼(원문 표현 불분명)이 있음(확인서1·2).'),'다툼(원문 표현 불분명)이 있음.');
  // 점검 경고는 번호 대신 학생 이름으로 알려 준다.
  assert(M.balanceCheck({'접수요약':'a라고 진술함(확인서1).','학생별':[{'확인서':'확인서1'},{'확인서':'확인서2'}]},[1,2],n=>['','김민수','이서준'][n]).some(t=>t.includes('이서준의 진술')));
  // AI가 '[학생I]' 대신 'I'처럼 알파벳만 남겨도 되돌리고, 조사도 이름에 맞춘다. PC방·A4 같은 말은 그대로 둔다.
  const nine='김민수 이서준 박지호 최예준 정도윤 강시우 조하준 윤주원 장지훈'.split(' ').map((n,i)=>({role:i?'가해관련':'피해관련',name:n}));
  const L=Object.fromEntries(M.legend(nine).map(x=>[x.letter,x.name]));
  const got=M.unmask('I와 C는 H·B 등과 PC방에서 A4 용지를 봄. 학생 D가 말함',nine);
  assert(got.startsWith(L.I+(L.I.endsWith('훈')||L.I.endsWith('준')?'과':'와')),got);
  assert(got.includes(L.H+'·'+L.B)&&got.includes('PC방에서 A4 용지')&&got.includes(L.D),got);
  assert.equal(M.unmask('C는 정민이 봄',[{role:'피해관련',name:'김민준'}]).includes('김민준'),false,'명단에 없는 알파벳은 그대로');
  assert(read('main.js').includes("require('./src/sv/summarize')"));
  assert(read('src/sv/summarize.js').includes("const { SUMMARY_PROMPT } = require('./mask')"));
  assert.equal(M.unmask('**요약** 피해관련A가 가해관련2에게',students),'**요약** 김민수가 박지에게');
  const main=read('main.js');
  assert(/if \(cloud && left\.length\) return \{ error/.test(main),'클라우드 전송 전 남은 이름 검사');
});

test('long statement sets are summarized in two balanced stages and survive empty AI answers', async () => {
  const {summarizeStatements,STATEMENT_PROMPT}=require('../src/sv/summarize');
  const M=require('../src/sv/mask');
  const items=Array.from({length:12},(_,i)=>({n:i+1,head:`[확인서${i+1}] 작성: [${i?'가해관련'+i:'피해관련A'}] (최초)`,text:i?'짧게 부인함':'아주 길게 쓴 신고 내용 '.repeat(80)}));
  const calls=[];let empty=1;
  const call=async(system,user)=>{
    calls.push({system,len:user.length});
    if(system===STATEMENT_PROMPT){
      if(empty-->0)return{result:''}; // 첫 답은 비어 있어도 다시 묻는다
      const nums=[...user.matchAll(/\[확인서(\d+)\]/g)].map(m=>Number(m[1])).filter(n=>n!==7); // 7번은 AI가 빠뜨림
      return{result:JSON.stringify({'확인서별':nums.map(n=>({'확인서':'확인서'+n,'학생':'[x]','주장':'주장'+n+'라고 진술함'}))})};
    }
    assert(user.includes('(정리되지 않아 원문 일부)'),'빠진 확인서는 원문으로 넘김');
    return{result:JSON.stringify({'접수요약':'요약(확인서1, 확인서2)','쟁점':[],'학생별':[]})};
  };
  const steps=[];const r=await summarizeStatements(items,call,s=>steps.push(s));
  assert.equal(r.staged,true);assert.deepEqual(r.missing,[7]);
  const out=JSON.parse(r.result);
  assert.equal(out['학생별'].length,12,'확인서마다 한 줄');
  assert.deepEqual(out['학생별'].map(x=>x['확인서']),items.map(it=>'확인서'+it.n));
  assert(calls.filter(c=>c.system===STATEMENT_PROMPT).every(c=>c.len<9000),'한 번에 보내는 양을 나눔');
  assert(steps.includes('전체 요약')&&steps.some(s=>s.startsWith('확인서 정리')));
  // 두 번 모두 빈 답이면 어느 단계에서 멈췄는지 알려 준다
  const fail=await summarizeStatements(items,async()=>({result:''}));
  assert.match(fail.error,/빈 답/);assert.match(fail.stage,/1단계/);
  // 확인서가 적으면 한 번에 요약
  const one=await summarizeStatements(items.slice(1,3),async()=>({result:'{"접수요약":"a"}'}));
  assert.equal(one.staged,false);
  // 중립성 점검: 요약에 빠진 확인서와 출처 없는 단정 문장을 찾는다
  const w=M.balanceCheck({'접수요약':'[가해관련1]이 따돌렸다(확인서1).','학생별':[{'확인서':'확인서1'}]},[1,2]);
  assert(w.some(t=>t.includes('확인서2')));assert(w.some(t=>t.includes('누가 한 말인지')));
  assert(M.SUMMARY_PROMPT.includes('같은 무게'));
});

test('related students sort by school, grade, class and number', () => {
  const {sortStudents}=require('../src/sv/core');
  const list=[{name:'다',grade:'2',cls:'3',num:'12'},{name:'타교',school:'사랑중학교',grade:'1',cls:'1',num:'1'},{name:'가',grade:'2',cls:'3',num:'2'},{name:'빈칸',grade:'',cls:'',num:''},{name:'나',grade:'1',cls:'10',num:'5'},{name:'라',school:'행복중학교',grade:'2',cls:'1',num:'30'}];
  assert.deepEqual(sortStudents(list,'행복중학교').map(s=>s.name),['나','라','가','다','빈칸','타교']);
});

test('school violence deadlines follow the guidebook counting rules', () => {
  const core=require('../src/sv/core');
  const d=core.deadlines({receivedDate:'2026-03-04',receivedTime:'14:30'});
  assert.equal(d.report48,'2026. 3. 6.(금) 14:30');assert.equal(d.sep7,'2026-03-10');assert.equal(d.d14,'2026-03-18');assert.equal(d.d21,'2026-03-25');assert.equal(d.d28,'2026-04-01');
  assert.equal(core.deadlines({receivedDate:'2026-03-07'}).d14,'2026-03-23'); // 말일이 토요일이면 다음 월요일
});

test('shared profile follows updated homeroom and period settings without hiding saved classes or periods', async () => {
  const settings={school_profile:JSON.stringify({type:'초등학교',homeroom:'1학년 1반',classes:['1학년 1반'],subject:'음악'}),class_year:'6',class_num:'12',period_count:'6'};
  const ctx=context({window:{},api:{getAllSettings:async()=>settings,getSetting:async(k,d)=>settings[k]??d}});
  vm.runInContext(read('src/school_profile.js'),ctx);
  const profile=ctx.window.schoolProfile;
  assert.equal((await profile.load()).homeroom,'6학년 12반');
  assert.deepEqual(Array.from(await profile.classes([{class_group:'2학년 3반'}])),['1학년 1반','2학년 3반','6학년 12반']);
  assert.equal(await profile.periods(),6);
  assert.equal(await profile.periods([{period:9}]),9);
  settings.period_count='12';assert.equal(await profile.periods(),12);
  settings.class_year='';settings.class_num='';
  assert.equal((await profile.load()).homeroom,'');
  assert.equal((await profile.load()).subject,'음악');
});

test('lesson material defaults use school profile while keeping user selections', async () => {
  const state={school:[],subject:[],grade:[]};
  const ctx=context({state,schoolProfile:{load:async()=>({type:'초등학교',subject:'음악',homeroom:'6학년 12반'})}});
  vm.runInContext(section(read('src/pages/lesson_materials.js'),'  async function applyProfileDefaults','  async function init'),ctx);
  await ctx.applyProfileDefaults();
  assert.equal(state.school[0],'초등학교');assert.equal(state.subject[0],'음악');assert.equal(state.grade[0],'6학년');
  state.subject=['미술'];state.grade=['2학년'];await ctx.applyProfileDefaults();
  assert.equal(state.subject[0],'미술');assert.equal(state.grade[0],'2학년');
});

test('cloud AI never receives student names, student numbers or class-number pairs', () => {
  const privacy = require(path.join(root, 'src/ai_privacy.js'));
  const roster = privacy.buildRoster({
    students: [{ number: 5, name: '김민준', phone: '010-1234-5678' }, { number: 6, name: '박서연' }],
    careers: [{ name: '이도윤', schoolNumber: '30105' }]
  });
  const samples = [
    '학생: 김민준 (5번)',
    '3학년 1반 5번 학생이 발표함',
    '1반 5번 학생',
    '학번 305 학생',
    '민준 발표 우수',
    '민준이와 서연이가 토론함',
    '김 민 준 학생 상담',
    '30105 이도윤 취업 확정',
    '3-1-5번 학생 지각',
    '연락처 010-1234-5678'
  ];
  for (const s of samples) {
    const out = privacy.maskStudentText(s, roster);
    for (const bad of ['김민준', '민준', '서연', '이도윤', '30105', '305', '5번', '1반', '010-1234-5678']) {
      assert(!out.replace(/\s/g, '').includes(bad.replace(/\s/g, '')), `"${s}" -> "${out}" still contains ${bad}`);
    }
    assert.deepEqual(privacy.findLeftovers(out, roster), [], `${s} -> ${out}`);
  }
  assert.equal(privacy.maskStudentText('민준이는 발표를 잘함', roster), '학생A이는 발표를 잘함');
});

test('final cloud guard masks names in any request and restores them in the answer', () => {
  const privacy = require(path.join(root, 'src/ai_privacy.js'));
  const roster = privacy.buildRoster({ students: [{ name: '김민준' }] });
  const masked = privacy.maskForAnyCloud('내일 김민준 학부모 상담, 2학년 3반 14번, 예산 2026년 13,500원', roster, () => '[이름1]');
  assert.equal(masked, '내일 [이름1] 학부모 상담, [학년반번호], 예산 2026년 13,500원');
  assert.deepEqual(privacy.findLeftovers(masked, roster), []);
  assert.equal(privacy.restore('[이름1] 상담 준비', [{ from: '[이름1]', to: '김민준' }]), '김민준 상담 준비');
  const main = read('main.js');
  const body = section(main, 'async function runAiProvider(', '\n}\n');
  assert.match(body, /guardCloudPayload\(text, options\)/);
  assert.match(body, /if \(guard\.error\) return/);
  assert.doesNotMatch(read('src/pages/ai_analysis.js'), /s\.number\}번/);
});

test('record checker counts NEIS bytes and flags 2026 기재요령 prohibitions', () => {
  const R = require(path.join(root, 'src/record_rules.js'));
  assert.equal(R.neisBytes('가a 1\r\n나'), 3 + 1 + 1 + 1 + 1 + 3);
  const long = R.check('가'.repeat(501), { area: 'subject' });
  assert.equal(long.length.maxBytes, 1500);
  assert.equal(long.length.over, true);
  assert.equal(R.check('가'.repeat(500), { area: 'subject' }).length.over, false);

  const labels = text => R.check(text, { area: 'subject', schoolName: '한빛고등학교', extraTerms: ['한빛제'] }).issues.map(i => i.rule);
  const cases = {
    language_test: 'TOEIC 점수를 바탕으로 발표함.',
    contest: '교내 과학경진대회에서 금상을 수상함.',
    certification: '컴퓨터활용능력 자격증을 취득함.',
    mock_exam: '모의고사 성적이 향상됨.',
    paper: '학술지에 투고함.',
    publishing: '자신의 책을 출간함.',
    ip: '아이디어로 특허를 출원함.',
    scholarship: '장학생으로 선발됨.',
    university: '연세대학교 탐방에 참여함.',
    school_identity: '한빛고 축제인 한빛제에서 부스를 운영함.',
    after_school: '방과후학교 수업에서 심화 학습함.',
    mooc: 'K-MOOC 강좌를 수강함.',
    lecturer: '교수님 김철수의 특강을 듣고 정리함.',
    parents: '아버지가 의사여서 의학에 관심을 가짐.'
  };
  for (const [rule, text] of Object.entries(cases)) assert(labels(text).includes(rule), `${rule}: ${text} -> ${labels(text)}`);

  for (const ok of ['학교 체육대회에서 학급을 이끌며 협력함.', '연구 대상을 정하고 자료를 분석함.', '건강체력평가(PAPS) 1등급을 받음.', '학교 도서관 자료로 탐구함.', '경기도교육청 주관 진로 캠프에 참여함.', '희망 대학교의 학과 정보를 조사함.']) {
    const hits = R.check(ok, { area: 'subject' }).issues.filter(i => i.severity !== 'info');
    assert.deepEqual(hits.map(i => i.rule + ':' + i.match), [], ok);
  }
  assert(R.check('영재학급에서 활동함.', { area: 'behavior' }).issues.some(i => i.rule === 'gifted_in_behavior'));
  assert(!R.check('영재학급에서 활동함.', { area: 'subject' }).issues.some(i => i.rule === 'gifted_in_behavior'));
});

test('record checker page is registered and loads its rules before pages', () => {
  assert.match(index, /<script src="record_rules\.js"><\/script>/);
  assert.match(index, /key: "record_check", label: "생기부 점검"/);
  assert.match(read('src/pages/record_check.js'), /window\.registerPage\('record_check'/);
});

test('record draft prompt keeps evidence ids and parses answers into sentences with valid evidence only', () => {
  const D = require(path.join(root, 'src/record_draft.js'));
  const p = D.buildPrompt({ area: 'subject', subject: '수학', evidence: [{ id: 'E1', kind: '관찰 기록', date: '2026-04-12', text: '꼭짓점 이동을 모둠원에게 설명함' }], traits: ['탐구심 강함'], targetBytes: 1200, maxChars: 500 });
  assert.match(p.user, /\[E1 · 관찰 기록 · 2026-04-12\] 꼭짓점 이동/);
  assert.match(p.user, /\[T1\] 탐구심 강함/);
  assert.match(p.system, /근거에 있는 사실만/);
  assert.match(p.system, /1080~1320바이트에 맞춥니다/);
  assert.match(p.system, /1500바이트는 절대 넘지/);
  const parsed = D.parseResult('```json\n{"sentences":[{"text":"학생A는 꼭짓점 이동을 설명함","evidence":["E1","E9"]},{"text":"탐구심이 강함.","evidence":[]}]}\n```', ['E1', 'T1']);
  assert.equal(parsed.structured, true);
  assert.deepEqual(parsed.sentences, [{ text: '꼭짓점 이동을 설명함.', evidence: ['E1'] }, { text: '탐구심이 강함.', evidence: [] }]);
  assert.equal(D.parseResult('수업에 성실히 참여함. 발표를 주도함.', ['E1']).sentences.length, 2);
});

test('record draft request is masked on this PC before any AI call', () => {
  const main = read('main.js');
  const src = section(main, '// 클라우드로 보낼 때 가릴 학생 명단', '// 학생 식별정보를 클라우드로')
    + section(main, 'function buildRecordDraftRequest', "ipcMain.handle('record-draft-preview'");
  const db = { getStudents: () => [{ id: 1, number: 5, name: '김민준', phone: '010-1234-5678' }, { id: 2, number: 6, name: '박서연' }], getCareerRecords: () => [] };
  const build = new Function('db', 'aiPrivacy', 'recordDraft', src + '\nreturn buildRecordDraftRequest;')(db, require(path.join(root, 'src/ai_privacy.js')), require(path.join(root, 'src/record_draft.js')));
  const { prompt, refs } = build({
    subject: '수학', memo: '민준이가 3학년 1반 5번 서연이와 함께 발표함',
    evidence: [{ ref: 'ob:7', kind: '관찰 기록', date: '2026-04-12', text: '김민준 학생이 박서연에게 그래프를 설명함 (010-1234-5678)' }],
    traits: ['성실함'], style: '김 민 준 학생은 성실함.'
  });
  const sent = prompt.system + prompt.user;
  for (const bad of ['김민준', '민준', '박서연', '서연', '010-1234-5678', '5번', '1반']) assert(!sent.includes(bad), `${bad} leaked: ${prompt.user}`);
  assert.deepEqual(refs, { E1: 'ob:7', M1: 'memo', T1: 'trait:성실함' });
});

test('record draft page is registered after its rules and offers confirmation before copy', () => {
  assert.match(index, /key: "record_draft", label: "생기부 작성"/);
  const page = read('src/pages/record_draft.js');
  assert.match(page, /window\.registerPage\('record_draft'/);
  assert.match(page, /copyBtn\.disabled=blocked/);
  assert.match(read('preload.js'), /recordDraftGenerate: \(payload\) => ipcRenderer\.invoke\('record-draft-generate'/);
});

test('AI responses are decoded after joining bytes so Korean split across chunks is not garbled', () => {
  const main = read('main.js');
  assert.doesNotMatch(main, /(?:data|raw) \+= chunk/);
  const { EventEmitter } = require('node:events');
  const src = section(main, 'function httpsPostJson(', '\n// httpsPostJson과 동일한 이유로');
  const bytes = Buffer.from('{"text":"긍정적으로 성장함"}', 'utf8');
  const cut = bytes.indexOf(Buffer.from('으', 'utf8')) + 1; // '으' 가운데에서 자른다
  const electronNet = { request: () => { const req = new EventEmitter(); req.setHeader = () => {}; req.write = () => {};
    req.end = () => { const res = new EventEmitter(); res.statusCode = 200; req.emit('response', res); res.emit('data', bytes.subarray(0, cut)); res.emit('data', bytes.subarray(cut)); res.emit('end'); }; return req; } };
  const post = new Function('electronNet', src + '\nreturn httpsPostJson;')(electronNet);
  return post('https://example.test/x', undefined, {}, '{}').then(r => assert.equal(JSON.parse(r.data).text, '긍정적으로 성장함'));
});

test('student reports are stored per student and removed with the student', () => {
  const db=database();
  try {
    const a=db.addStudent({number:1,name:'가상학생',class_group:'2학년 1반'});
    const b=db.addStudent({number:2,name:'다른학생',class_group:'2학년 1반'});
    const id=db.addReport({student_id:a,subject:'수학',title:'탐구',date:'2026-05-01',source_type:'pdf',file_name:'x.pdf',content:'본문',teacher_note:'메모'});
    db.addReport({student_id:b,subject:'국어',content:'다른 본문'});
    assert.equal(db.getReports({student_id:a}).length,1);
    assert.equal(db.getReports({subject:'국어'})[0].name,'다른학생');
    db.updateReport(id,{student_id:a,subject:'수학',title:'고친 제목',date:'2026-05-02',content:'새 본문',teacher_note:''});
    assert.equal(db.getReports({student_id:a})[0].title,'고친 제목');
    assert.throws(()=>db.addReport({content:'학생 없음'}));
    db.deleteStudent(b);
    assert.equal(db.getReports({}).length,1);
  } finally { db.close?.(); }
});

test('report extraction reads Word/HWPX text and matches students by file name', () => {
  const rx=require(path.join(root,'src/report_extract.js'));
  assert.equal(rx.xmlToText('<w:p><w:r><w:t>첫 문단 &amp; 기호</w:t></w:r></w:p><w:p><w:r><w:t>둘째</w:t></w:r></w:p>','w:p'),'첫 문단 & 기호\n둘째\n');
  assert.equal(rx.tidy(rx.xmlToText('<hp:p><hp:run><hp:t>한글  문서</hp:t></hp:run></hp:p>\n\n\n<hp:p><hp:t>끝</hp:t></hp:p>','hp:p')),'한글 문서\n\n끝');
  const students=[{id:1,number:5,name:'김민준'},{id:2,number:7,name:'박서연'},{id:3,number:9,name:'김민준'},{id:4,number:12,name:'이하늘'}];
  assert.equal(rx.matchStudentByFileName('박서연 보고서.pdf',students).id,2);
  assert.equal(rx.matchStudentByFileName('20305_김민준.hwpx',students).id,1);
  assert.equal(rx.matchStudentByFileName('9번 김민준.jpg',students).id,3);
  assert.equal(rx.matchStudentByFileName('김민준.jpg',students),null);
  assert.equal(rx.matchStudentByFileName('12번_보고서.docx',students).id,4);
  assert.equal(rx.matchStudentByFileName('탐구보고서.pdf',students),null);
  assert.equal(rx.matchStudentByFileName('7번_박서연.pdf'.normalize('NFD'),students).id,2);
});

test('report page is registered and record draft flags sentences copied from a report', () => {
  assert.match(index,/"student_reports"/);
  assert.match(index,/key: "student_reports", label: "학생 보고서"/);
  const page=read('src/pages/record_draft.js');
  const copiedFrom=new Function(section(page,'function copiedFrom(','\n// ── 오른쪽')+'\nreturn copiedFrom;')();
  const ev=[{report:'나는 분수대 물줄기를 이차함수로 모델링하여 꼭짓점을 구하였다'}];
  assert.equal(copiedFrom('분수대 물줄기를 이차함수로 모델링하여 꼭짓점을 구함.',ev),true);
  assert.equal(copiedFrom('실생활 현상을 함수로 해석하는 탐구를 수행함.',ev),false);
  assert.match(read('src/record_draft.js'),/학생의 문장을 그대로 옮기거나/);
});

test('batch drafting stops on errors that waiting cannot fix (spending cap, bad key)', () => {
  const page=read('src/pages/record_draft.js');
  const FATAL=new Function(section(page,'const FATAL=','\n')+'\nreturn FATAL;')();
  assert.match('Gemini 월 지출 한도에 도달했습니다. Google AI Studio…',FATAL);
  assert.match('Claude API 키가 올바르지 않습니다. 설정 → AI에서 키를 다시 붙여 넣어 주세요.',FATAL);
  assert.doesNotMatch('Gemini 무료 한도 초과입니다. 설정에서 모델을 바꿔보세요.',FATAL);
  assert.match(read('main.js'),/spending cap\|spend cap/);
});

test('each external AI keeps its own key and model when switching providers', () => {
  const store={ai_engine:'claude',ai_provider:'claude',ai_api_key:'sk-ant-old',ai_model:'claude-haiku-4-5'};
  const db={getSetting:(k,d)=>store[k]??d,setSetting:(k,v)=>{store[k]=String(v);return true;}};
  const src=section(read('main.js'),'const EXTERNAL_AI_PROVIDERS','\nipcMain.handle(\'set-setting\'');
  const {set,keyFor}=new Function('db',src+'\nreturn {set:setSettingWithAiSlots,keyFor:aiKeyFor};')(db);
  set('ai_engine','gemini');set('ai_provider','gemini');
  assert.equal(store.ai_api_key,'');
  set('ai_api_key','AIza-gem');set('ai_model','gemini-2.5-flash');
  set('ai_engine','claude');set('ai_provider','claude');
  assert.equal(store.ai_api_key,'sk-ant-old');assert.equal(store.ai_model,'claude-haiku-4-5');
  set('ai_engine','gemini');
  assert.equal(store.ai_api_key,'AIza-gem');assert.equal(store.ai_model,'gemini-2.5-flash');
  set('ai_engine','local_lite');
  assert.equal(store.ai_api_key,'AIza-gem');
  assert.equal(keyFor('claude'),'sk-ant-old');
  set('ai_engine','claude');set('ai_api_key','');
  assert.equal(keyFor('claude'),'');assert.equal(JSON.parse(store.ai_api_keys).gemini,'AIza-gem');
});

test('old Claude models are replaced by the current ones in saved settings and requests', () => {
  const cm=require(path.join(root,'src/claude_models.js'));
  const store={ai_model:'claude-haiku-4-5-20251001',ai_models:'{"claude":"claude-opus-5","gemini":"gemini-2.5-flash"}'};
  cm.upgradeSavedClaudeModels({getSetting:(k,d)=>store[k]??d,setSetting:(k,v)=>{store[k]=v;}});
  assert.equal(store.ai_model,'claude-haiku-5-5');
  assert.deepEqual(JSON.parse(store.ai_models),{claude:'claude-opus-5-5',gemini:'gemini-2.5-flash'});
  assert.equal(cm.upgradeClaudeModel('claude-sonnet-5'),'claude-sonnet-5-5');
  for (const id of ['gemini-2.5-flash','openai/gpt-oss-20b','']) assert.equal(cm.upgradeClaudeModel(id),id);
  const rb=require(path.join(root,'src/record_batch.js'));
  const p=rb.buildCreate('claude','claude-haiku-4-5',[{cid:'s0',system:'a',user:'b'}],'x').body.requests[0].params;
  assert.equal(p.model,'claude-haiku-5-5');assert.ok(p.max_tokens>1600);
  // 화면의 두 모델 목록이 최신 모델과 같아야 한다
  for (const file of ['src/index.html','src/pages/settings.js']) {
    const ids=[...read(file).matchAll(/value: '(claude-[^']+)'/g)].map(m=>m[1]);
    assert.deepEqual(ids,Object.values(cm.CLAUDE_MODELS));
  }
  assert.match(cm.emptyAnswerReason({stop_reason:'refusal'}),/안전 기준/);
});

test('batch API requests and responses are built and read for Gemini and Claude', () => {
  const rb=require(path.join(root,'src/record_batch.js'));
  const items=[{cid:'s0',system:'지침',user:'근거1'},{cid:'s1',system:'지침',user:'근거2'}];
  const g=rb.buildCreate('gemini','gemini-2.5-flash',items,'x');
  assert.match(g.url,/models\/gemini-2\.5-flash:batchGenerateContent$/);
  const req=g.body.batch.inputConfig.requests.requests;
  assert.equal(req.length,2);assert.equal(req[1].metadata.key,'s1');
  assert.equal(req[0].request.systemInstruction.parts[0].text,'지침');
  assert.equal(req[0].request.generationConfig.thinkingConfig.thinkingBudget,0);
  const c=rb.buildCreate('claude','claude-haiku-4-5',items,'x');
  assert.equal(c.body.requests[0].custom_id,'s0');assert.equal(c.body.requests[0].params.system,'지침');
  assert.equal(rb.parseCreate('gemini',{name:'batches/abc'}),'batches/abc');
  assert.equal(rb.parseCreate('claude',{id:'msgbatch_1'}),'msgbatch_1');
  assert.equal(rb.parseStatus('gemini',{name:'batches/abc',metadata:{state:'JOB_STATE_RUNNING'}}).state,'running');
  assert.equal(rb.parseStatus('gemini',{metadata:{state:'JOB_STATE_EXPIRED'},done:true}).state,'failed');
  const resp=t=>({candidates:[{content:{parts:[{text:t}]}}]});
  for (const shape of [{response:{inlinedResponses:{inlinedResponses:[]}}},{response:{output:{inlinedResponses:{inlinedResponses:[]}}}}]) {
    const list=shape.response.inlinedResponses?shape.response.inlinedResponses.inlinedResponses:shape.response.output.inlinedResponses.inlinedResponses;
    list.push({response:resp('{"a":1}'),metadata:{key:'s1'}},{error:{message:'bad'}});
    const st=rb.parseStatus('gemini',{done:true,metadata:{state:'JOB_STATE_SUCCEEDED'},...shape});
    assert.equal(st.state,'done');
    const out=rb.parseResults('gemini',st.inline,items);
    assert.deepEqual(out[0],{cid:'s1',text:'{"a":1}'});assert.equal(out[1].cid,'s1'===out[0].cid?'s1':'s0');
    assert.match(out[1].error,/bad/);
  }
  assert.deepEqual(rb.parseResults('gemini',[{response:resp('x')}],items)[0],{cid:'s0',text:'x'});
  assert.equal(rb.parseStatus('claude',{processing_status:'in_progress',request_counts:{processing:2}}).state,'running');
  const done=rb.parseStatus('claude',{processing_status:'ended',results_url:'https://u'});
  assert.equal(done.resultsUrl,'https://u');
  const jsonl=[JSON.stringify({custom_id:'s1',result:{type:'succeeded',message:{content:[{type:'text',text:'ok'}]}}}),JSON.stringify({custom_id:'s0',result:{type:'expired'}})].join('\n');
  assert.deepEqual(rb.parseResults('claude',jsonl,items),[{cid:'s1',text:'ok'},{cid:'s0',error:'시간 안에 끝나지 않았습니다.'}]);
  assert.match(rb.errorMessage('gemini',{error:{message:'Your project has exceeded its monthly spending cap.'}},429),/월 지출 한도/);
  assert.match(rb.errorMessage('claude',{error:{type:'authentication_error'}},401),/키가 올바르지/);
});

test('length range is in NEIS bytes: min/max from the chosen target, fix prompts, and trimming over the limit', () => {
  const D=require(path.join(root,'src/record_draft.js'));
  const g=D.lengthRange(1500,500);
  assert.deepEqual(g,{target:1500,min:1350,max:1500,maxBytes:1500,chars:{min:529,max:566}});
  assert.equal(D.lengthRange(undefined,500).target,1500);
  assert.deepEqual([D.lengthRange(900,500).min,D.lengthRange(900,500).max],[810,990]);
  const short={sentences:[{text:'가'.repeat(139)+'.',evidence:['E1']}]};short.text=short.sentences[0].text;
  assert.equal(D.measure(short.text).bytes,418);
  assert.equal(D.fits(short.text,g),false);
  assert.equal(D.lengthGap(short.text,g),932);
  const ask=D.lengthFixPrompt(short,g,['E2']);
  assert.match(ask,/418바이트\(140자\)로 NEIS 1350~1500바이트.*보다 짧습니다/);assert.match(ask,/문장은 고치지 말고 그대로 두고, 새 문장 8개/);assert.match(ask,/E2/);assert.match(ask,/지어내지 말고/);
  const longS=[1,2,3,4].map(()=>({text:'나'.repeat(149)+'.',evidence:['E1']}));
  const long={sentences:longS,text:longS.map(s=>s.text).join(' ')};
  assert.match(D.lengthFixPrompt(long,g),/보다 깁니다/);
  // 길면 AI에 다시 묻지 않고 이 PC에서 문장을 빼서 맞춘다: 다른 문장이 다루지 않는 근거(E9)는 남긴다
  const five=[...longS.slice(0,3),{text:'라'.repeat(99)+'.',evidence:['E9']},{text:'마'.repeat(99)+'.',evidence:['E1']}];
  const fit=D.fitByDropping({sentences:five,text:five.map(s=>s.text).join(' ')},D.lengthRange(1500,500));
  assert(fit);assert(fit.sentences.some(s=>s.evidence.includes('E9')));assert.equal(D.fits(fit.text,g),true);
  assert.equal(D.fitByDropping(short,g),null);
  const cut=D.trimToMax(long,g);
  assert.equal(cut.sentences.length,3);assert(D.measure(cut.text).bytes<=1500);
  // 띄어쓰기가 섞인 600자 글도 1,500Byte 안이면 범위 안(글자수가 아니라 바이트로 잰다)
  const mixed=('가나다라 '.repeat(115)).trim();
  assert(D.measure(mixed).chars>500);assert.equal(D.fits(mixed,g),true);
});

test('record drafts export to a readable xlsx: a sheet per class, wrapped text, no formulas', () => {
  const E=require(path.join(root,'src/record_export.js')),X=require('xlsx');
  const long='탐구 과정을 <그래프>로 & 설명함. '.repeat(40).trim();
  const buf=E.buildWorkbook([
    {class_group:'1학년 10반',number:1,name:'가',subject:'음악',text:'=1+1',bytes:4,chars:4,state:'확인 필요',check:'통과'},
    {class_group:'1학년 2반',number:3,name:'나',subject:'음악',text:long,bytes:1400,chars:600,state:'확인함',check:'통과'},
    {class_group:'',number:2,name:'다',subject:'음악',text:'',state:'문장 없음'}]);
  const wb=X.read(buf,{type:'buffer',cellFormula:true});
  assert.deepEqual(wb.SheetNames,['1학년 2반','1학년 10반','학급 미지정']);
  const rows=X.utils.sheet_to_json(wb.Sheets['1학년 2반']);
  assert.equal(rows[0]['세부능력 및 특기사항'],long);assert.equal(rows[0]['번호'],3);assert.equal(rows[0].Byte,1400);
  const c=wb.Sheets['1학년 10반'].E2;assert.equal(c.v,'=1+1');assert.equal(c.f,undefined);
  const zip=X.CFB.read(buf,{type:'buffer'});const xml=n=>Buffer.from(X.CFB.find(zip,n).content).toString();
  assert.match(xml('/xl/styles.xml'),/wrapText="1"/);assert.match(xml('/xl/worksheets/sheet1.xml'),/<c r="E2" s="1"/);assert.match(xml('/xl/worksheets/sheet1.xml'),/state="frozen"/);
  const used=new Set();assert.equal(E.sheetName('1/2반',used),'1 2반');assert.equal(E.sheetName('1:2반',used),'1 2반 (2)');
  assert.equal(E.fileName(['생기부','1학년 2반','음악/미술']),'생기부_1학년 2반_음악 미술.xlsx');
  assert.throws(()=>E.buildWorkbook([]),/내보낼 학생이 없습니다/);
});

test('similar sentences between students are found locally, grouped, and located in the text', () => {
  const M=require(path.join(root,'src/record_similarity.js'));
  const lv=(a,b)=>{const h=M.compare(a,b);return h&&h.level;};
  assert.equal(lv('수업 활동에 성실히 참여하는 태도를 보임.','수업활동에 성실히 참여하는 태도를 보임'),'same');
  assert.equal(lv('굿거리 장단의 강세를 직접 연주하며 온몸으로 체득함.','세마치 장단의 강세를 직접 연주하며 온몸으로 체득함.'),'near');
  assert.equal(lv('굿거리 장단의 1박과 9박에 들어가는 강한 액센트를 귀로 듣고 구분하며 친구에게 설명하는 과정에서 전달력을 기름.','굿거리 장단의 1박과 9박에 들어가는 강한 액센트를 악보에 표시한 뒤 자신만의 변형 장단을 만들어 발표함.'),'phrase');
  assert.equal(lv('환경 자료의 출처를 비교하여 신뢰할 수 있는 근거를 가려내는 태도를 보임.','멀리뛰기 도약 각도를 바꾸어 가며 기록을 비교하는 태도를 보임.'),null);
  assert.equal(lv('성실함.','성실함.'),null);
  assert.deepEqual(M.splitSentences('부회장(2026.03.01.-2026.08.18.)으로 활동함. 기록이 3.5m 늘어남.다음도 함').map(s=>s.text),['부회장(2026.03.01.-2026.08.18.)으로 활동함.','기록이 3.5m 늘어남.','다음도 함']);
  const same='모둠원의 의견을 끝까지 듣고 정리하여 발표함.';
  const docs=[1,2,3].map(id=>({key:'k'+id,studentId:id,text:`학생마다 다른 첫 문장 ${'가나다라마'.repeat(id)}임. ${same}`}));
  docs.push({key:'k1b',studentId:1,text:same}); // 같은 학생의 다른 영역 글끼리는 견주지 않는다
  const r=M.findSimilar(docs);
  const g=r.groups.find(x=>x.level==='same');assert.deepEqual([...new Set(g.items.map(i=>i.doc.studentId))].sort(),[1,2,3]);
  g.items.forEach(i=>assert.equal(i.doc.text.slice(i.start,i.end),same));
  assert.equal(M.findSimilar([docs[0],docs[3]]).groups.length,0);
  assert.equal(M.stillSimilar(same,9,M.sentencesOf(docs)).level,'same');assert.equal(M.stillSimilar('전혀 새로운 관찰 내용을 적어 둠.',9,M.sentencesOf(docs)),null);
  assert.deepEqual(M.commonRanges('앞은 다르고 의견을 끝까지 들음','의견을 끝까지 들음').map(([a,b])=>'앞은 다르고 의견을 끝까지 들음'.slice(a,b)),['의견을 끝까지 들음']);
  assert.match(read('src/index.html'),/<script src="record_similarity\.js"><\/script>/);
});

test('AI rewrite of a similar sentence keeps to known facts and never stores by itself', () => {
  const D=require(path.join(root,'src/record_draft.js'));
  const p=D.buildRewritePrompt({area:'subject',subject:'음악',sentence:'장단을 익힘.',evidence:[{id:'E1',kind:'관찰 기록',text:'친구에게 박을 짚어 줌'}],traits:['성실함'],avoid:['다른 학생 문장임.'],minBytes:90,maxBytes:150});
  assert.match(p.system,/지어내지 않습니다/);assert.match(p.system,/90~150바이트/);assert.match(p.user,/친구에게 박을 짚어 줌/);assert.match(p.user,/피할 문장[^\n]*\n- 다른 학생 문장임\./);
  assert.equal(D.parseRewrite('```json\n{"sentence":"박을 짚어 줌"}\n```'),'박을 짚어 줌.');assert.equal(D.parseRewrite('할 수 없습니다.'),'');
  assert.deepEqual(D.newNumbers('3번 연습해 12.5점을 얻음',['3번 연습함']),['12.5']);
  const h=section(read('main.js'),"ipcMain.handle('record-sentence-rewrite'","ipcMain.handle('record-draft-generate'");
  assert.doesNotMatch(h,/setSetting/);assert.match(h,/maskStudentText/);assert.match(h,/useReportSummaries/);
});

test('record areas: each has its own guide, NEIS limit, and check rules', () => {
  const D=require(path.join(root,'src/record_draft.js')),R=require(path.join(root,'src/record_rules.js'));
  const page=read('src/pages/record_draft.js');
  for(const [k,max] of [['subject',500],['autonomy',500],['club',500],['career',500],['behavior',300]]){
    assert.equal(R.AREAS.find(a=>a.key===k).maxChars,max);assert(D.AREA_GUIDE[k],k);assert(page.includes(`{key:'${k}'`),k);
    const p=D.buildPrompt({area:k,subject:k==='club'?'영어회화반':'',evidence:[{id:'E1',text:'맡은 일을 해냄'}],traits:[],maxChars:max});
    assert.equal(p.range.maxBytes,max*3);assert(p.system.includes(D.AREA_GUIDE[k].label));
    assert.equal(p.user.includes('과목:'),false);
  }
  assert.match(D.buildPrompt({area:'club',subject:'영어회화반',evidence:[{id:'E1',text:'x'}],maxChars:500}).user,/동아리: 영어회화반/);
  const t=D.buildPrompt({area:'behavior',evidence:[],traits:['예의 바름'],maxChars:300});
  assert.match(t.user,/학교생활 전반/);assert.doesNotMatch(t.user,/수업에서 드러나는/);
  assert.match(D.AREA_GUIDE.autonomy.focus,/재임기간/);assert.match(D.AREA_GUIDE.behavior.focus,/사적인 사정은 옮기지 않는다/);
  const main=read('main.js');
  assert.match(main,/const key = `\$\{item\.studentId\}\|\$\{jobArea\}\|\$\{job\.subject\}`/);
  const E=require(path.join(root,'src/record_export.js')),X=require('xlsx');
  const wb=X.read(E.buildWorkbook([{class_group:'1반',number:1,name:'가',subject:'영어회화반',text:'참여함.'}],{subject:'동아리',text:'동아리활동 특기사항'}),{type:'buffer'});
  assert.equal(X.utils.sheet_to_json(wb.Sheets['1반'])[0]['동아리활동 특기사항'],'참여함.');
});

test('traits-only students get a draft sized to their traits, and refusals are not saved as drafts', () => {
  const D=require(path.join(root,'src/record_draft.js'));
  const p=D.buildPrompt({area:'subject',subject:'음악',evidence:[],traits:['성실함','수업 태도 바름','꾸준히 향상됨','자기주도적임'],targetBytes:1500,maxChars:500});
  assert.equal(p.traitsOnly,true);assert.equal(p.capped,true);
  assert.equal(p.range.target,D.TRAITS_ONLY_BASE+4*D.TRAITS_ONLY_PER);
  assert.match(p.user,/거절하거나 자료를 요청하지 말고/);assert.match(p.user,/고르지 않은 특성/);
  const small=D.buildPrompt({area:'subject',evidence:[],traits:['성실함'],targetBytes:300,maxChars:500});
  assert.equal(small.capped,false);
  const withEv=D.buildPrompt({area:'subject',evidence:[{id:'E1',text:'발표함'}],traits:['성실함'],targetBytes:1500,maxChars:500});
  assert.equal(withEv.traitsOnly,false);assert.equal(withEv.range.target,1500);
  const raw='근거 자료가 없어 작성할 수 없습니다. **다음 자료 중 하나 이상이 필요합니다:**\n1. 교사 관찰 기록';
  assert.equal(D.looksLikeRefusal(D.parseResult(raw,['T1']),raw),true);
  const ok='{"sentences":[{"text":"수업에 성실히 참여함.","evidence":["T1"]}]}';
  assert.equal(D.looksLikeRefusal(D.parseResult(ok,['T1']),ok),false);
  const main=read('main.js');
  assert.match(main,/if \(recordDraft\.looksLikeRefusal\(parsed, first\.raw\)\)/);
  assert.match(main,/if \(recordDraft\.looksLikeRefusal\(parsed, r\.text\)\) \{ out\.failed/);
});

test('drafts are fitted to the chosen length range and reports are summarized for cloud', () => {
  const main=read('main.js');
  assert.match(main,/for \(let i = 0; i < 2 && parsed\.text && !recordDraft\.fits\(parsed\.text, range\); i\+\+\)/);
  assert.match(main,/parsed = recordDraft\.trimToMax\(parsed, range\)/);
  assert.match(main,/const fitLocally = p => \(p\.text && recordDraft\.fitByDropping\(p, range\)\) \|\| p;/);
  assert.match(main,/if \(item\.range\) parsed = recordDraft\.trimToMax\(\(parsed\.text && item\.range\.min && recordDraft\.fitByDropping\(parsed, item\.range\)\) \|\| parsed, item\.range\)/);
  assert.match(main,/buildRecordDraftRequest\(await useReportSummaries\(payload, route\)\)/);
  assert.match(main,/if \(!route\.cloud \|\| !Array\.isArray\(payload\.evidence\)\) return payload;/);
});

test('no built-in passwords: grades stay locked until set and resets go by email', async () => {
  const load=secret=>{
    class HttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
    const updates=[];
    const doc=(col,id)=>({
      get:async()=>col==='users'?{exists:true,data:()=>({role:'admin'})}:{exists:!!secret.value,data:()=>secret.value},
      set:async v=>{ if(col==='appSecrets')secret.value=v; },
      collection:c=>({doc:i=>doc(c,i)})
    });
    const firestore=()=>({collection:c=>({doc:i=>doc(c,i)})});
    firestore.FieldValue={serverTimestamp:()=>0};
    firestore.Timestamp={fromMillis:n=>({toMillis:()=>n})};
    const admin={initializeApp(){},firestore,auth:()=>({verifyIdToken:async()=>({uid:'u'}),updateUser:async(...a)=>updates.push(a)})};
    const functions={https:{HttpsError,onCall:f=>f,onRequest:f=>f}};functions.region=functions.runWith=()=>functions;functions.firestore={document:()=>({onWrite:f=>f})};
    const ctx=context({exports:{},Buffer,require:n=>n==='firebase-admin'?admin:n==='firebase-functions'?functions:n==='./school'||n==='./neis'?require(path.join(root,'functions',n)):require(n)});
    vm.runInContext(read('functions/index.js'),ctx);
    const call=async(name,body)=>{
      const out={}; const res={set(){},status(s){out.status=s;return this;},json(b){out.body=b;}};
      await ctx.exports[name]({method:'POST',body,get:()=>'Bearer t'},res); return out;
    };
    return {call,updates};
  };
  const {call,updates}=load({});
  const locked=await call('verifyGradesPasswordHttp',{password:'anything',deviceId:'d'});
  assert.equal(locked.status,400); assert.equal(locked.body.code,'failed-precondition');
  assert.equal((await call('setGradesPasswordHttp',{password:'test-only-pw'})).status,200);
  assert.equal((await call('verifyGradesPasswordHttp',{password:'wrong',deviceId:'d'})).status,403);
  assert.equal((await call('verifyGradesPasswordHttp',{password:'test-only-pw',deviceId:'d'})).status,200);
  assert.equal((await call('adminResetPasswordHttp',{targetUid:'x'})).status,410);
  assert.equal(updates.length,0);

  const sent=[];
  const ctx=context({window:{},ensureFirebase(){},authProfile:{role:'admin'},isAdminProfile:p=>p.role==='admin',
    normalizeEmail:v=>String(v||'').trim().toLowerCase(),parseFirebaseError:(e,m)=>m,
    firebaseAuth:{sendPasswordResetEmail:async e=>{sent.push(e);}}});
  vm.runInContext(section(index,'window.appAuthAdminSendPasswordReset','window.appNoticeGet'),ctx);
  await ctx.window.appAuthAdminSendPasswordReset(' T@Example.com ');
  assert.deepEqual(sent,['t@example.com']);
  ctx.authProfile={role:'user'};
  await assert.rejects(ctx.window.appAuthAdminSendPasswordReset('t@example.com'));
  assert.equal(sent.length,1);
  assert.doesNotMatch(read('src/pages/user_management.js'),/000000|기본값:/);
});

test('neis timetable server hides the key, reads every page and validates input', async () => {
  const {createTimetableApi}=require(path.join(root,'functions/neis.js'));
  const now=()=>Date.UTC(2026,11,28);const urls=[];
  const row=(p,c='3')=>({ALL_TI_YMD:'20261228',CLASS_NM:c,PERIO:String(p),ITRT_CNTNT:' 과학 '});
  const fetchJson=async url=>{urls.push(url);const u=new URL(url);
    if(url.includes('schoolInfo'))return {schoolInfo:[{head:[{list_total_count:1}]},{row:[{SCHUL_KND_SC_NM:'중학교'}]}]};
    return {misTimetable:[{head:[{list_total_count:3}]},{row:u.searchParams.get('pIndex')==='1'?[row(1),row(1)]:[row(2)]}]};};
  const get=createTimetableApi({getKey:()=>'secret-key',fetchJson,now});
  const body={eduCode:'B10',schoolCode:'7000000',grade:2,from:'20261228'};
  const out=await get(body);
  assert.deepEqual(out.entries.map(e=>[e.period,e.subject]),[[1,'과학'],[2,'과학']]);
  assert.equal(new URL(urls[1]).searchParams.get('TI_TO_YMD'),'20270101');
  const count=urls.length;await get(body);assert.equal(urls.length,count);
  for(const bad of [{schoolCode:'1&KEY=x'},{grade:9},{from:'20200101'},{eduCode:''}])await assert.rejects(get({...body,...bad}),{code:'invalid-argument'});
  const broken=createTimetableApi({getKey:()=>'secret-key',fetchJson:async url=>{throw new Error(url);},now});
  await assert.rejects(broken(body),error=>error.status===503&&!error.message.includes('secret-key'));
});

test('neis timetable week, teacher lessons and manual edits', () => {
  const lib=require(path.join(root,'src/neis_timetable.js'));
  const dates=lib.weekDates(0,new Date(2026,11,31));
  assert.deepEqual(dates,['20261228','20261229','20261230','20261231','20270101']);
  assert.equal(lib.weekDates(0,new Date(2027,0,3))[0],'20261228');assert.equal(lib.weekDates(1,new Date(2026,11,28))[0],'20270104');
  assert.equal(lib.sourceOf({}),'neis_auto');assert.equal(lib.sourceOf({class_timetable_json:'[{"subject":"국어"}]'}),'neis_excel');
  assert.equal(lib.sourceOf({timetable_source:'comcigan'}),'comcigan');
  const e=(date,classNum,period,subject)=>({date,classNum,period,subject});
  const rows=[e(dates[0],'03',1,'과학'),e(dates[0],'4',1,'과학'),e(dates[0],'3',2,'화학A'),e(dates[0],'3',2,'물리B'),e('20270104','3',3,'과학')];
  assert.deepEqual(lib.classCells(rows,dates,'3').map(c=>[c.period,c.subject]),[[1,'과학'],[2,'화학A / 물리B']]);
  let config=lib.parseConfig(JSON.stringify({enabled:true,lessons:[{grade:'2',classNum:'3',subject:'과학'}]}));
  const view=entries=>lib.teacherCells(config,{2:entries},dates).map(c=>[c.day_of_week,c.period,c.subject]);
  assert.deepEqual(view(rows),[[0,1,'203 과학']]);
  const now=new Date(2026,11,28);
  // 매주 회의: 그 시간에 수업이 새로 들어오면 수업을 가리지 않는다.
  config=lib.editCell(config,{date:dates[1],day:1,period:4,auto:'',text:'회의',mode:'weekly'},now);
  assert.deepEqual(view(rows),[[0,1,'203 과학'],[1,4,'회의']]);
  assert.deepEqual(view([e(dates[1],'3',4,'과학')]),[[1,4,'203 과학']]);
  // 그 날만 고친 칸은 자동 내용이 바뀌어도 남고, 다른 주에는 영향이 없다.
  config=lib.editCell(config,{date:dates[0],day:0,period:1,auto:'203 과학',text:'보강',mode:'date'},now);
  assert.equal(view([])[0][2],'보강');
  assert.equal(lib.teacherCells(config,{2:[e('20270104','3',1,'과학')]},lib.weekDates(1,now))[0].subject,'203 과학');
  config=lib.editCell(config,{date:dates[0],day:0,period:1,auto:'203 과학',text:'',mode:'none'},now);
  config=lib.editCell(config,{date:dates[1],day:1,period:4,auto:'',text:'',mode:'none'},now);
  assert.deepEqual(config.dates,{});assert.deepEqual(config.weekly,{});
});

test('neis week cache survives failures and is not sent to the cloud', async () => {
  const settings={edu_office_code:'B10',school_code:'7000000',class_year:'2',class_num:'3'};let fail=false,calls=0;
  const nativeApi={getSetting:async(k,d)=>settings[k]??d,setSetting:async(k,v)=>{settings[k]=v;},getAllSettings:async()=>settings};
  const ctx=context({AbortSignal,window:{nativeApi,api:{setSetting:()=>assert.fail('cache must stay local')},__neisTimetableUrl:'x',firebase:{auth:()=>({currentUser:{getIdToken:async()=>'t'}})}},
    fetch:async(_,o)=>{calls++;if(fail)throw new Error('offline');const {from}=JSON.parse(o.body);return {ok:true,json:async()=>({ok:true,entries:[{date:from,classNum:'3',period:1,subject:'과학'}]})};}});
  vm.runInContext(read('src/neis_timetable.js'),ctx);const lib=ctx.window.neisTimetable;
  await Promise.all([lib.classWeek(0),lib.classWeek(0)]);assert.equal(calls,1);
  fail=true;const week=await lib.classWeek(0,{force:true});
  assert.equal(week.cells[0].subject,'과학');assert.match(week.warning,/연결/);
  await assert.rejects(lib.classWeek(1),/연결/);
  assert.equal((await lib.classWeek(1,{cacheOnly:true})).cells.length,0);
});

test('school search expands short names and splits by office past the five-row limit', async () => {
  const {searchSchools}=require(path.join(root,'src/neis-api.js'));const urls=[];
  const row=(name,office,code)=>({SCHUL_NM:name,ATPT_OFCDC_SC_CODE:office,SD_SCHUL_CODE:code,ATPT_OFCDC_SC_NM:office,ORG_RDNMA:'주소'});
  const all=[...Array(7)].map((_,i)=>row(`중앙${i}초등학교`,'J10',`100000${i}`)).concat(row('가람중앙초등학교','G10','2000000'),row('가람여자고등학교','B10','3000000'));
  const fetcher=async url=>{urls.push(url);const p=new URL(url).searchParams,office=p.get('ATPT_OFCDC_SC_CODE');
    const hit=all.filter(r=>r.SCHUL_NM.includes(p.get('SCHUL_NM'))&&(!office||r.ATPT_OFCDC_SC_CODE===office));
    return hit.length?{schoolInfo:[{head:[{list_total_count:hit.length}]},{row:hit.slice(0,5)}]}:{RESULT:{CODE:'INFO-200'}};};
  assert.equal((await searchSchools('가람여고',fetcher))[0].schoolName,'가람여자고등학교');
  assert((await searchSchools('초등학교',fetcher)).some(s=>s.schoolCode==='2000000'));
  urls.length=0;const local=await searchSchools(' 대전  중앙초 ',fetcher);
  assert.deepEqual(local.map(s=>s.schoolCode),['2000000']);assert(urls.length<=4&&urls[0].includes('G10'));
  assert.deepEqual(await searchSchools('  ',fetcher),[]);
});

test('department room manual follows the menu switch', () => {
  const vm=require('node:vm');const source=fs.readFileSync(path.join(root,'src/app_manual.js'),'utf8');
  const keys=enabled=>{const window={schoolNet:{enabled}};vm.runInNewContext(source,{window});return window.APP_MANUAL.sections.map(s=>s.key);};
  assert(keys(true).includes('dept_room')&&keys(true).includes('my_school'));
  assert(!keys(false).includes('dept_room')&&!keys(false).includes('my_school'));
  const on=/const ENABLED = true;/.test(fs.readFileSync(path.join(root,'src/school_network.js'),'utf8'));
  assert.equal(require(path.join(root,'src/app_manual.js')).sections.some(s=>s.key==='dept_room'),on);
});
