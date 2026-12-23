// 진짜 쌤포트 앱(main.js)을 임시 자료 폴더와 로컬 에뮬레이터에 연결하고, 학교 메뉴를 켠 상태로 확인한다.
const { app, BrowserWindow, Menu, session, dialog } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('에뮬레이터에서만 실행합니다.');
const root = path.resolve(__dirname, '..'), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'school-app-e2e-'));
app.setPath('userData', temp);
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
// 닫히는 도중에 생긴 오류로 종료를 되풀이하면 앱이 끝나지 않으므로 한 번만 처리한다.
let quitting = false;
const quit = async error => {
  if (quitting) return;
  quitting = true;
  if (error) console.error(error);
  await Promise.race([admin.app().delete().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  // app.exit는 정리 도중 멈출 때가 있어, 임시 자료를 직접 지우고 바로 끝낸다.
  fs.rmSync(temp, { recursive: true, force: true });
  process.reallyExit(error ? 1 : 0);
};
for (const type of ['uncaughtException', 'unhandledRejection']) process.on(type, quit);
setTimeout(() => quit(new Error('시간 초과')), 80000);
// 쓰는 사람의 화면을 가리지 않도록 창과 대화상자를 띄우지 않는다.
BrowserWindow.prototype.show = BrowserWindow.prototype.focus = function () {};
dialog.showMessageBox = async () => ({ response: 0 });
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ projectId: 'demo-ssamport' });
const source = fs.readFileSync(path.join(root, 'src/school_network.js'), 'utf8');
assert.match(source, /const ENABLED = (true|false);/);
fs.writeFileSync(path.join(temp, 'school_network.js'), source.replace(/const ENABLED = \w+;/, 'const ENABLED = true;'));
fs.writeFileSync(path.join(temp, 'config.js'), `window.__firebaseConfig={apiKey:'demo',projectId:'demo-ssamport'};
(()=>{const init=firebase.initializeApp.bind(firebase);firebase.initializeApp=c=>{const a=init(c);firebase.auth().useEmulator('http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}',{disableWarnings:true});const d=firebase.firestore();d.useEmulator('127.0.0.1',8085);d.settings=()=>{};return a;};})();`);
const swap = { [pathToFileURL(path.join(root, 'src/school_network.js')).href]: 'school_network.js', [pathToFileURL(path.join(root, 'src/firebase/config.js')).href]: 'config.js' };
app.whenReady().then(() => {
  if (app.dock) app.dock.hide();
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    if (swap[details.url]) return done({ redirectURL: pathToFileURL(path.join(temp, swap[details.url])).href });
    done({ cancel: /^(https?|wss?):/.test(details.url) && new URL(details.url).hostname !== '127.0.0.1' });
  });
});
require('../main.js');
(async () => {
  await app.whenReady();
  let win;
  while (!(win = BrowserWindow.getAllWindows()[0])) await new Promise(r => setTimeout(r, 50));
  if (win.webContents.isLoading()) await new Promise(r => win.webContents.once('did-finish-load', r));
  const js = async code => { try { return await win.webContents.executeJavaScript(`(async()=>{const until=async(f,l)=>{const e=Date.now()+12000;while(Date.now()<e){try{const v=f();if(v)return v;}catch(_){}await new Promise(r=>setTimeout(r,50));}throw Error('나오지 않음: '+l+' | '+document.body.innerText.slice(0,500));};${code}})()`); } catch (e) { throw new Error(`${code}\n${e.message}`); } };
  await js(`const b=await until(()=>document.querySelector('[data-auth-mode="signup"]'),'로그인 화면');b.click();await until(()=>document.getElementById('auth-name'),'가입 화면');document.getElementById('auth-email').value='app@example.test';document.getElementById('auth-password').value='test-only-app';document.getElementById('auth-name').value='김교사';document.getElementById('auth-submit-btn').click();await until(()=>!document.getElementById('auth-overlay'),'가입 완료')`);
  const uid = await js(`return appAuthGetState().uid`), S = 'schools/M10_0000008', db = admin.firestore();
  await js(`await navigateTo('my_school');await until(()=>document.getElementById('page-content').innerText.includes('이메일 인증'),'미인증 안내')`);
  await Promise.all([admin.auth().updateUser(uid, { emailVerified: true }), db.doc(S).set({ name: '한누리고등학교', status: 'active' }), db.doc(`${S}/departments/r`).set({ name: '연구부', kind: 'dept', archived: false }), db.doc(`${S}/departments/g`).set({ name: '2학년 교무실', kind: 'grade', archived: false }),
    db.doc(`${S}/members/${uid}`).set({ name: '김교사', status: 'active', isManager: true, isLeader: false, depts: { r: 'head', g: 'member' } }), db.doc(`memberships/${uid}`).set({ status: 'active', schoolId: 'M10_0000008', schoolName: '한누리고등학교' })]);
  await js(`await schoolNet.refreshVerification();await navigateTo('my_school');(await until(()=>document.getElementById('ms-room'),'우리 학교')).click();await until(()=>document.getElementById('dr-add'),'부서실');`);
  assert.equal(await js(`return document.querySelector('#page-content h1').textContent`), '부서실');
  assert.equal(await js(`return typeof window.qrcode`), 'function'); // 2단계 인증 설정에 쓰는 QR
  // 진짜 대화상자로 저장
  await js(`document.getElementById('dr-add').click();await until(()=>document.getElementById('dr-form'),'입력 창');document.getElementById('dr-title').value='교내 연수 준비';document.getElementById('dr-who').value='${uid}';document.getElementById('dr-save').click();await until(()=>!document.getElementById('dr-form')&&document.querySelector('.dr-chip[data-item]'),'저장')`);
  // 메뉴에서 찾을 수 있다
  await js(`(await until(()=>document.querySelector('.rail-btn[data-group-key="work"]'),'업무 메뉴')).click();await until(()=>{const f=document.getElementById('menu-flyout');return !f.hidden&&f.innerText.includes('부서실')&&f.innerText.includes('우리 학교');},'메뉴 항목')`);
  const shot = async n => { if (process.env.SHOTS) { await new Promise(r => setTimeout(r, 400)); fs.writeFileSync(path.join(process.env.SHOTS, n), (await win.webContents.capturePage()).toPNG()); } };
  await shot('11-app-menu.png');
  await js(`await navigateTo('dashboard');await navigateTo('dept_room');await until(()=>document.body.innerText.includes('교내 연수 준비'),'다시 열기')`);
  win.webContents.invalidate();
  await shot('12-app-room.png');
  console.log('school app e2e passed');
  quit();
})().catch(quit);
