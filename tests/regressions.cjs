const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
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
    const ctx=context({db:active,activeDbUserId:'same',AppDatabase:class extends D {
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
