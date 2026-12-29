// 실제 서버에서 학교 네트워크를 직접 눌러 보는 시험용 창. 실행: npm run check:school
// 앱 전체가 아니라 학교 화면만 띄운다. 자료 동기화와 기기 로그인 처리(다른 기기 로그아웃)가 들어 있지 않고,
// 로그인 정보는 메모리에만 두어 창을 닫으면 사라진다. 순서는 docs/school-live-check.md 참고.
const { app, BrowserWindow, ipcMain, screen, shell } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..'), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'school-live-'));
const selfTest = process.argv.includes('--self-test'), emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
app.setPath('userData', temp);
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
for (const type of ['uncaughtException', 'unhandledRejection']) process.on(type, error => { console.error(error); app.exit(1); });
const neis = require('../src/neis-api.js');
ipcMain.handle('open', (_, url) => { if (/^https:\/\/school-2d277\.web\.app\/(privacy|terms)$/.test(url)) shell.openExternal(url); });
ipcMain.handle('neis', (_, keyword) => neis.searchSchools(String(keyword)));
const file = p => pathToFileURL(path.join(root, p)).href;
fs.writeFileSync(path.join(temp, 'preload.js'), `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('api',{getSetting:async()=>'',openUrl:u=>ipcRenderer.invoke('open',u),neisSearchSchools:q=>ipcRenderer.invoke('neis',q)});`);
fs.writeFileSync(path.join(temp, 'page.html'), `<!doctype html><html lang="ko"><meta charset="utf-8"><title>쌤포트 학교 시험</title><link rel="stylesheet" href="${file('src/styles.css')}">
<body style="overflow:hidden;background:var(--bg);display:flex;flex-direction:column;height:100vh">
<div style="flex:0 0 auto;padding:10px 24px;border-bottom:1px solid var(--border);display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b id="who">로그인 전</b><span style="flex:1"></span><span id="nav" class="flex gap-2"></span></div>
<main id="page-content" style="flex:1;padding:24px;overflow:auto"></main><div id="toasts" style="position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:99999;display:grid;gap:8px"></div>
${['app', 'auth', 'firestore'].map(n => `<script src="${file(`node_modules/firebase/firebase-${n}-compat.js`)}"></script>`).join('')}
<script src="${file('src/firebase/config.js')}"></script>
<script>
${emulator ? `window.__firebaseConfig={apiKey:'demo',projectId:'demo-ssamport'};window.__schoolApiUrl='http://127.0.0.1:1/';` : ''}
firebase.initializeApp(__firebaseConfig);
${emulator ? `firebase.auth().useEmulator('http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}',{disableWarnings:true});firebase.firestore().useEmulator('127.0.0.1',8085);` : ''}
const auth=firebase.auth(),store=firebase.firestore(),$=id=>document.getElementById(id);
const ready=auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
let state={isAdmin:false},current='my_school';
const FIRST=location.hash==='#0',WHO=FIRST?['1번 창: 쌤포트 운영자','평소 쓰는 쌤포트 운영자 계정으로 로그인해 주세요. 체험이 아니라 실제 서버입니다.']:['2번 창: 초대받은 선생님','아직 쓰지 않습니다. 1번 창에서 학교를 열고 부서를 만든 다음에 새 계정을 만듭니다.'];
window.__pages={};window.registerPage=(k,m)=>{__pages[k]=m;};window.appAuthGetState=()=>state;
window.toast=(m,type,ms)=>{const e=document.createElement('div');e.className='toast '+(type||'');e.textContent=m;$('toasts').append(e);setTimeout(()=>e.remove(),ms||3000);};
window.showModal=(h,onClose)=>{const o=document.createElement('div');o.className='modal-overlay';o.innerHTML='<div class="modal">'+h+'</div>';document.body.append(o);const close=()=>{if(!o.isConnected)return;o.remove();onClose&&onClose();};o.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);return{close,el:o};};
window.navigateTo=async k=>{current=k;await __pages[k].render($('page-content'));await __pages[k].init();drawNav();};
function drawNav(){const tabs=[['my_school','우리 학교'],['dept_room','부서실']];if(state.isAdmin)tabs.push(['school_admin','학교 코드 관리']);
$('nav').innerHTML=tabs.map(([k,l])=>'<button class="btn btn-sm '+(k===current?'btn-primary':'btn-secondary')+'" data-k="'+k+'">'+l+'</button>').join('')+'<button class="btn btn-sm btn-secondary" id="out">로그아웃</button>';
document.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>navigateTo(b.dataset.k));$('out').onclick=()=>auth.signOut();}
const WHY={'auth/email-already-in-use':'이미 가입된 이메일입니다. 로그인을 눌러 주세요.','auth/weak-password':'비밀번호는 6자 이상이어야 합니다.','auth/invalid-email':'이메일 형식을 확인해 주세요.','auth/too-many-requests':'시도가 많습니다. 잠시 후 다시 해 주세요.','auth/network-request-failed':'인터넷 연결을 확인해 주세요.'};
function drawLogin(){$('who').textContent='로그인 전';$('nav').innerHTML='';
$('page-content').innerHTML='<section class="card settings-card" style="max-width:460px;margin:40px auto"><div class="settings-title" style="font-size:20px">'+WHO[0]+'</div><div class="settings-note mb-3" style="line-height:1.7">'+WHO[1]+'</div><form id="login"><div class="form-row"><label for="em">이메일</label><input class="input" id="em" type="email" autocomplete="off"></div><div class="form-row"><label for="pw">비밀번호</label><input class="input" id="pw" type="password" autocomplete="off"></div><div class="form-row"'+(FIRST?' hidden style="display:none"':'')+'><label for="nm">이름 (새로 가입할 때만)</label><input class="input" id="nm" maxlength="20"></div><div class="settings-note" id="msg" role="status" style="color:var(--danger)"></div><div class="settings-actions"><button type="button" class="btn btn-secondary" id="join"'+(FIRST?' style="display:none"':'')+'>새 계정 만들기</button><button class="btn btn-primary" id="go">로그인</button></div></form></section>';
const act=async join=>{$('msg').textContent='';if(join&&$('nm').value.trim().length<2){$('msg').textContent='이름을 적어 주세요.';return;}window.newName=join?$('nm').value.trim():'';$('go').disabled=$('join').disabled=true;
try{await ready;await auth[join?'createUserWithEmailAndPassword':'signInWithEmailAndPassword']($('em').value.trim(),$('pw').value);}catch(e){$('msg').textContent=WHY[e.code]||'이메일이나 비밀번호를 확인해 주세요.';$('go').disabled=$('join').disabled=false;}};
$('login').onsubmit=e=>{e.preventDefault();act(false);};$('join').onclick=()=>act(true);}
auth.onAuthStateChanged(async user=>{document.querySelectorAll('.modal-overlay').forEach(x=>x.remove());
if(!user){state={isAdmin:false};drawLogin();return;}
try{const ref=store.doc('users/'+user.uid);let doc=await ref.get();
// 새 계정만 회원 정보를 만든다. 이미 있는 계정의 정보는 읽기만 한다.
if(!doc.exists){const t=firebase.firestore.FieldValue.serverTimestamp();await ref.set({email:user.email.toLowerCase(),displayName:window.newName||'',approved:true,active:true,gradeAccess:false,role:'user',createdAt:t,lastLoginAt:t});doc=await ref.get();}
state={isAdmin:doc.data().role==='admin'};$('who').textContent=user.email+(state.isAdmin?' · 쌤포트 운영자':'');await navigateTo('my_school');}
catch(e){toast('회원 정보를 읽지 못했습니다: '+(e.code||e.message),'error',8000);}});
</script>
${['src/school_network.js', 'src/pages/my_school.js', 'src/pages/school_admin.js', 'src/pages/dept_room.js'].map(p => `<script src="${file(p)}"></script>`).join('')}</body></html>`);

app.whenReady().then(async () => {
  const names = ['1번 창 (운영자·학교 관리자)', '2번 창 (초대받은 선생님)'], errors = [], area = screen.getPrimaryDisplay().workArea, width = Math.min(1050, Math.floor(area.width / 2));
  const windows = await Promise.all((selfTest ? names.slice(0, 1) : names).map(async (title, i) => {
    const win = new BrowserWindow({ show: !selfTest, x: area.x + i * width, y: area.y, width, height: Math.min(900, area.height), title, webPreferences: { partition: `live-${i}`, preload: path.join(temp, 'preload.js') } });
    win.on('page-title-updated', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('console-message', (_, level, message) => { if (level === 3) errors.push(message); });
    await win.loadFile(path.join(temp, 'page.html'), { hash: String(i) });
    return win;
  }));
  if (!selfTest) return;
  const js = code => windows[0].webContents.executeJavaScript(`(async()=>{const until=async(f,l)=>{const e=Date.now()+9000;while(Date.now()<e){try{if(f())return;}catch(_){}await new Promise(r=>setTimeout(r,50));}throw Error('나오지 않음: '+l+' | '+document.body.innerText.slice(0,300));};${code}})()`);
  await js(`await until(()=>document.getElementById('login'),'로그인 화면')`);
  if (emulator) {
    await js(`em.value='Live@example.test';pw.value='test-only-live';nm.value='김교사';document.getElementById('join').click();await until(()=>document.body.innerText.includes('이메일 인증'),'인증 화면');document.getElementById('out').click();await until(()=>document.getElementById('login'),'로그아웃')`);
    await js(`em.value='live@example.test';pw.value='test-only-live';document.getElementById('go').click();await until(()=>document.body.innerText.includes('이메일 인증'),'다시 로그인')`);
  } else if (!(await js(`return (await window.api.neisSearchSchools('서울고등학교')).length`))) throw new Error('학교 검색 결과가 없음');
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `live-${emulator ? 'emulator' : 'real'}.png`), (await windows[0].webContents.capturePage()).toPNG());
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`live check self-test passed (${emulator ? 'emulator' : 'real server, not signed in'})`);
  app.exit(0);
});
app.on('window-all-closed', () => app.quit());
