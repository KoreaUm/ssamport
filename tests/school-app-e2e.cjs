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
process.env.GCLOUD_PROJECT = 'demo-ssamport';
const { schoolApi } = require('../functions/index.js'); // 여기서 admin도 준비된다
const admin = require('../functions/node_modules/firebase-admin');
const server = require('node:http').createServer((req, res) => {
  let raw = '';
  req.on('data', d => { raw += d; });
  req.on('end', () => {
    req.body = raw ? JSON.parse(raw) : {}; req.get = name => req.headers[String(name).toLowerCase()];
    res.set = (k, v) => res.setHeader(k, v); res.status = code => { res.statusCode = code; return res; };
    res.json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    schoolApi(req, res);
  });
});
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
  await js(`const b=await until(()=>document.querySelector('[data-auth-mode="signup"]'),'로그인 화면');b.click();await until(()=>document.getElementById('auth-name'),'가입 화면');document.getElementById('auth-email').value='app@example.test';document.getElementById('auth-password').value='test-only-app';document.getElementById('auth-name').value='김교사';document.getElementById('auth-submit-btn').click();await until(()=>document.getElementById('auth-agree-msg').textContent.includes('동의'),'동의 요청');if(document.getElementById('auth-name').value!=='김교사'||appAuthGetState().uid)throw Error('동의 없이 가입되거나 입력이 지워짐');document.getElementById('auth-agree').checked=true;document.getElementById('auth-submit-btn').click();await until(()=>!document.getElementById('auth-overlay'),'가입 완료')`);
  const uid = await js(`return appAuthGetState().uid`), S = 'schools/M10_0000008', db = admin.firestore();
  for (let i = 0; i < 40 && !(await db.doc(`users/${uid}/settings/consent`).get()).exists; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal((await db.doc(`users/${uid}/settings/consent`).get()).data().signup.version, 1);
  assert.equal((await db.doc(`users/${uid}`).get()).data().displayName, '김교사'); // 가입할 때 적은 이름이 빠지지 않는다
  await js(`await navigateTo('my_school');await until(()=>document.getElementById('page-content').innerText.includes('이메일 인증'),'미인증 안내')`);
  await Promise.all([admin.auth().updateUser(uid, { emailVerified: true }), db.doc(S).set({ name: '한누리고등학교', status: 'active' }), db.doc(`${S}/departments/r`).set({ name: '연구부', kind: 'dept', archived: false }), db.doc(`${S}/departments/g`).set({ name: '2학년 교무실', kind: 'grade', archived: false }),
    db.doc(`${S}/members/${uid}`).set({ name: '김교사', status: 'active', isManager: true, isLeader: false, depts: { r: 'head', g: 'member' } }), db.doc(`memberships/${uid}`).set({ status: 'active', schoolId: 'M10_0000008', schoolName: '한누리고등학교' })]);
  await js(`await schoolNet.refreshVerification();await navigateTo('my_school');(await until(()=>document.getElementById('ms-room'),'우리 학교')).click();await until(()=>document.getElementById('dr-add'),'부서실');`);
  assert.equal(await js(`return document.querySelector('#page-content h1').textContent`), '부서실');
  // 진짜 대화상자로 저장
  await js(`document.getElementById('dr-add').click();await until(()=>document.getElementById('dr-form'),'입력 창');document.getElementById('dr-title').value='교내 연수 준비';document.getElementById('dr-who').value='${uid}';document.getElementById('dr-save').click();await until(()=>!document.getElementById('dr-form')&&document.querySelector('.dr-chip[data-item]'),'저장')`);
  // 메뉴에서 찾을 수 있다
  await js(`(await until(()=>document.querySelector('.rail-btn[data-group-key="school"]'),'부서실 메뉴')).click();await until(()=>{const f=document.getElementById('menu-flyout');return !f.hidden&&f.innerText.includes('부서실')&&f.innerText.includes('우리 학교');},'메뉴 항목')`);
  const shot = async n => { if (process.env.SHOTS) { await new Promise(r => setTimeout(r, 400)); fs.writeFileSync(path.join(process.env.SHOTS, n), (await win.webContents.capturePage()).toPNG()); } };
  await shot('11-app-menu.png');
  // 저장해 둔 메뉴가 어떤 모양이든 부서실이 한 번만 들어가고, 직접 바꾼 묶음은 그대로 남는다
  const rail = saved => js(`await window.api.setSetting('menu_groups_config',${JSON.stringify(saved === '' ? '' : JSON.stringify(saved))});await reloadTopNavigation();return [...document.querySelectorAll('#page-tabs .rail-btn')].map(b=>b.dataset.groupKey+':'+b.innerText.trim())`);
  const basic = ['학급', '수업·평가', '기록·생기부', '부서실', '업무', '설정'];
  const names = rows => rows.slice(1).map(r => r.split(':')[1]);
  const groups = await js(`return APP_MENU_DEFAULTS.groups`), without = groups.filter(g => g.key !== 'school');
  assert.deepEqual(names(await rail('')), basic);
  assert.deepEqual(names(await rail(without)), basic);
  const v163 = without.map(g => g.key === 'work' ? { ...g, items: ['dept_room', 'my_school', ...g.items] } : g);
  assert.deepEqual(names(await rail(v163)), basic);
  const mine = [{ key: 'group_9', label: '매일', items: ['todos', 'students'] }, { key: 'work', label: '내 업무', items: ['official_document'] }, { key: 'settings', label: '설정', items: ['settings'] }];
  assert.deepEqual(names(await rail(mine)), ['매일', '부서실', '내 업무', '설정']);
  assert.deepEqual(names(await rail([{ ...mine[0], items: ['dept_room', ...mine[0].items] }, ...mine.slice(1)])), ['매일', '내 업무', '설정']); // 이미 옮겨 둔 것은 건드리지 않는다
  assert.deepEqual(names(await rail('')), basic);
  await js(`await navigateTo('dashboard');await navigateTo('dept_room');await until(()=>document.body.innerText.includes('교내 연수 준비'),'다시 열기')`);
  win.webContents.invalidate();
  await shot('12-app-room.png');

  // 설정에서 내 계정을 지우면 로그인 화면으로 돌아가고 서버에 남지 않는다
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const at = `window.__schoolApiUrl='http://127.0.0.1:${server.address().port}/';window.confirm=()=>true;`;
  await js(`${at}await navigateTo('settings');(await until(()=>document.getElementById('account-delete-btn'),'계정 삭제 단추')).click();await until(()=>document.getElementById('sn-delete-pw'),'확인 창')`);
  await shot('16-app-delete.png');
  await js(`document.getElementById('sn-delete-pw').value='test-only-app';document.getElementById('sn-ask-ok').click();await until(()=>document.getElementById('auth-overlay')&&document.body.innerText.includes('계정을 삭제했습니다'),'로그인 화면')`);
  await shot('17-app-deleted.png');
  await new Promise(r => setTimeout(r, 1500)); // 늦게 저장되는 것이 있어도 되살아나지 않아야 한다
  assert.equal((await db.doc(`users/${uid}`).get()).exists, false);
  assert.equal((await db.doc(`users/${uid}`).listCollections()).length, 0);
  await assert.rejects(admin.auth().getUser(uid), { code: 'auth/user-not-found' });

  // 운영자가 회원 관리에서 대신 지운다. 자기 계정에는 삭제 단추가 없다
  const make = async (name, role) => { const u = await admin.auth().createUser({ email: `${name}@example.test`, password: `test-only-${name}`, emailVerified: true });
    await db.doc(`users/${u.uid}`).set({ email: `${name}@example.test`, displayName: name, role, active: true, approved: true, gradeAccess: false }); return u.uid; };
  const op = await make('appop', 'admin'), victim = await make('appvictim', 'user');
  await js(`(document.querySelector('[data-auth-mode="login"]')||{click(){}}).click();document.getElementById('auth-email').value='appop@example.test';document.getElementById('auth-password').value='test-only-appop';document.getElementById('auth-submit-btn').click();await until(()=>!document.getElementById('auth-overlay')&&appAuthGetState().isAdmin,'운영자 로그인')`);
  await js(`await navigateTo('settings');await until(()=>document.getElementById('auth-logout-btn'),'설정');if(document.getElementById('account-delete-btn'))throw Error('운영자에게 본인 삭제 단추가 보임');await navigateTo('user_management');(await until(()=>document.querySelector('.user-delete-btn[data-uid="${victim}"]'),'삭제 단추')).click();if(document.querySelector('.user-delete-btn[data-uid="${op}"]'))throw Error('본인 삭제 단추')`);
  await js(`await until(()=>!document.querySelector('.user-delete-btn[data-uid="${victim}"]')&&document.querySelector('#page-content').innerText.includes('appop'),'목록에서 사라짐')`);
  assert.equal((await db.doc(`users/${victim}`).get()).exists, false);
  console.log('school app e2e passed');
  quit();
})().catch(quit);
