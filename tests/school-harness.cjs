// 여러 사람의 창을 동시에 띄워 화면을 시험하는 공통 준비 코드. 로컬 에뮬레이터 전용.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
// 오류가 나면 화면에 창을 띄우지 않고 바로 끝낸다.
for (const type of ['uncaughtException', 'unhandledRejection']) process.on(type, error => { console.error(error); app.exit(1); });
const root = path.resolve(__dirname, '..'), project = 'demo-ssamport';
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('에뮬레이터에서만 실행합니다.');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'school-e2e-'));
app.setPath('userData', temp);
process.env.GCLOUD_PROJECT = project;
const realNow = Date.now, clock = { offset: 0, real: realNow }; Date.now = () => realNow() + clock.offset;
const realFetch = global.fetch;
global.fetch = (url, ...rest) => String(url).startsWith('https://open.neis.go.kr/')
  ? Promise.resolve(new Response(JSON.stringify({ schoolInfo: [{}, { row: [{ SCHUL_NM: '한국고등학교', ORG_RDNMA: '가상시 가상로 1', ORG_TELNO: '043-000-0000' }] }] }))) : realFetch(url, ...rest);
const { schoolApi, syncSchoolItem } = require('../functions/index.js');
const { codeAt, STEP_MS } = require('../functions/mfa.js');
const admin = require('../functions/node_modules/firebase-admin');

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', d => { raw += d; });
  req.on('end', () => {
    req.body = raw ? JSON.parse(raw) : {};
    req.get = name => req.headers[String(name).toLowerCase()];
    res.set = (k, v) => res.setHeader(k, v);
    res.status = code => { res.statusCode = code; return res; };
    res.json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    schoolApi(req, res);
  });
});

const file = p => pathToFileURL(path.join(root, p)).href;
const html = port => `<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="${file('src/styles.css')}">
<body style="overflow:auto;background:var(--bg)"><main id="page-content" style="padding:24px;overflow:auto;height:100vh;box-sizing:border-box"></main>
${['app', 'auth', 'firestore'].map(n => `<script src="${file(`node_modules/firebase/firebase-${n}-compat.js`)}"></script>`).join('')}
<script src="${file('node_modules/qrcode-generator/dist/qrcode.js')}"></script>
<script>
window.__firebaseConfig={apiKey:'demo',projectId:'${project}'};window.__schoolApiUrl='http://127.0.0.1:${port}/';
firebase.initializeApp(__firebaseConfig);firebase.auth().useEmulator('http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}',{disableWarnings:true});firebase.firestore().useEmulator('127.0.0.1',8085);
window.gone=[];window.navigateTo=k=>gone.push(k);window.toasts=[];window.toast=m=>toasts.push(m);window.confirm=()=>true;window.__pages={};window.registerPage=(k,m)=>{__pages[k]=m;};
window.api={getSetting:async()=>'',neisSearchSchools:async()=>[{schoolName:'한국고등학교',eduCode:'M10',schoolCode:'0000001',address:'가상시 가상로 1'}]};
window.showModal=(h,onClose)=>{const o=document.createElement('div');o.className='modal-overlay';o.innerHTML='<div class="modal">'+h+'</div>';document.body.append(o);const close=()=>{if(!o.isConnected)return;o.remove();onClose&&onClose();};o.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);return{close,el:o};};
window.open_=async k=>{const c=document.getElementById('page-content');await __pages[k].render(c);await __pages[k].init();};
window.until=async(f,label)=>{const end=Date.now()+8000;while(Date.now()<end){try{const v=f();if(v)return v;}catch(e){}await new Promise(r=>setTimeout(r,40));}throw Error('기다렸지만 나오지 않음: '+label+' | '+document.body.innerText.slice(0,600)+' | '+toasts.join(' / '));};
window.see=t=>until(()=>document.body.innerText.includes(t),t);
window.press=async sel=>{const b=await until(()=>{const x=document.querySelector(sel);return x&&!x.disabled&&x;},sel);b.click();};
window.fill=async(sel,v)=>{(await until(()=>document.querySelector(sel),sel)).value=v;};
</script>
${['src/school_network.js', 'src/pages/my_school.js', 'src/pages/school_admin.js', 'src/pages/dept_room.js'].map(p => `<script src="${file(p)}"></script>`).join('')}</body></html>`;

// 실제 서버에서는 Firestore가 업무 변경을 알려 준다. 여기서는 변경을 지켜보다가 같은 함수를 부른다.
function runTriggers() {
  return admin.firestore().collectionGroup('items').onSnapshot(snap => snap.docChanges().forEach(({ doc }) => {
    const [, schoolId, , deptId, , itemId] = doc.ref.path.split('/');
    syncSchoolItem.run(null, { params: { schoolId, deptId, itemId } }).catch(error => { console.error(error); app.exit(1); });
  }));
}

// 휴대폰 인증 앱 대신 번호를 계산해 넣는다.
const phoneCode = p => codeAt(p.secret, Math.floor(Date.now() / STEP_MS));
async function enroll(p, label) {
  p.secret = await p.js(`return (await until(()=>document.getElementById('sn-secret'),'2단계 인증 설정')).textContent.replace(/\\s/g,'')`);
  if (label) await p.shot(label);
  await p.js(`if(!document.querySelector('#sn-qr svg'))throw Error('QR 그림이 없음');await fill('#sn-code','${phoneCode(p)}');await press('#sn-ask-ok');await until(()=>document.querySelectorAll('#sn-recovery b').length===8,'복구 코드');await press('#sn-ask-ok');await until(()=>!document.getElementById('sn-ask'),'설정 끝')`);
}

module.exports = function start(name, scenario) {
  const errors = [];
  app.whenReady().then(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const page = path.join(temp, 'page.html');
    fs.writeFileSync(page, html(server.address().port));
    async function person(name, role = 'user') {
      const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { partition: name, backgroundThrottling: false } });
      win.webContents.on('console-message', (_, level, message) => { if (level === 3) errors.push(`${name}: ${message}`); });
      await win.loadFile(page);
      const js = async code => { try { return await win.webContents.executeJavaScript(`(async()=>{${code}})()`); } catch (e) { throw new Error(`[${name}] ${code}\n${e.message}`); } };
      const uid = await js(`return (await firebase.auth().createUserWithEmailAndPassword('${name}@example.test','test-only-${name}')).user.uid`);
      await admin.firestore().doc(`users/${uid}`).set({ role, active: true });
      await js(`window.appAuthGetState=()=>({isAdmin:${role === 'admin'}})`);
      const shot = async label => { if (process.env.SHOTS) { await new Promise(r => setTimeout(r, 200)); fs.writeFileSync(path.join(process.env.SHOTS, `${label}.png`), (await win.webContents.capturePage()).toPNG()); } };
      return { js, uid, win, shot };
    }
    await scenario({ enroll, phoneCode, person, admin, clock, realFetch, project, runTriggers });
    const unexpected = errors.filter(e => !/status of 4\d\d|permission-denied|insufficient permissions/i.test(e));
    assert.deepEqual(unexpected, []);
    console.log(`${name} e2e passed`);
    app.exit(0);
  }).catch(error => { console.error(error); console.error(`화면 오류:\n${errors.slice(-12).join('\n')}`); app.exit(1); });
  setTimeout(() => { console.error('시간 초과'); app.exit(1); }, 90000);
};
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
