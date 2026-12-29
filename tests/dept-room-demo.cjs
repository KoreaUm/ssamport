// 체험판: 학교를 처음 여는 과정과 부서실을, 이 PC 안의 모의 서버에 만든 예시 선생님으로 한 창에서 바꿔 가며 본다.
// 실행: npm run demo:school (실제 서버에는 접속하지 않으며, 창을 닫으면 적은 내용이 모두 사라진다)
const { app, BrowserWindow, session } = require('electron');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  const { spawnSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
  const brewJava = '/opt/homebrew/opt/openjdk@21/bin', env = { ...process.env };
  if (fs.existsSync(brewJava)) env.PATH = brewJava + path.delimiter + env.PATH;
  const result = spawnSync('firebase', ['emulators:exec', '--only', 'firestore,auth', '--project', 'demo-ssamport', JSON.stringify(`npx electron tests/dept-room-demo.cjs ${process.argv.slice(2).filter(a => a.startsWith('--')).join(' ')}`)],
    { cwd: path.resolve(__dirname, '..'), stdio: 'inherit', env, shell: true });
  app.exit(result.status ?? 1);
} else run();

function run() {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const root = path.resolve(__dirname, '..'), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'school-demo-'));
  const selfTest = process.argv.includes('--self-test');
  app.setPath('userData', temp);
  process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
  for (const type of ['uncaughtException', 'unhandledRejection']) process.on(type, error => { console.error(error); app.exit(1); });
  process.env.GCLOUD_PROJECT = 'demo-ssamport';
  const realFetch = global.fetch;
  global.fetch = (url, ...rest) => String(url).startsWith('https://open.neis.go.kr/') && String(url).includes('0000010')
    ? Promise.resolve(new Response(JSON.stringify({ schoolInfo: [{}, { row: [{ SCHUL_NM: '새빛중학교(예시)', ORG_RDNMA: '가상시 가상로 1', ORG_TELNO: '043-000-0000' }] }] }))) : realFetch(url, ...rest);
  // 학교 이름 검색만 실제 나이스에 물어본다(공개 정보). 적은 내용은 이 PC 밖으로 나가지 않는다.
  const neis = require('../src/neis-api.js');
  const { syncSchoolItem, schoolApi } = require('../functions/index.js');
  const admin = require('../functions/node_modules/firebase-admin'), db = admin.firestore();
  const file = p => pathToFileURL(path.join(root, p)).href;

  const PEOPLE = [
    { id: 'operator', name: '운영자', label: '쌤포트 운영자', group: 'open', page: 'school_admin', tips: ['어떤 학교에서 쓰고 싶다고 요청이 왔다고 생각해 보세요. 그 학교를 검색해 누릅니다. 체험이라 실제로 만들어지지는 않습니다.', '‘확인했고, 학교 코드를 만듭니다’를 누릅니다.', '‘안내 문구 복사’를 누릅니다. 실제로는 이 문구를 요청한 선생님께 보냅니다.', '운영자가 할 일은 여기까지입니다. 위에서 ‘학교 코드를 받은 선생님’으로 바꿔 보세요.'] },
    { id: 'opener', name: '정하나', label: '학교 코드를 받은 선생님', group: 'open', page: 'my_school', tips: ['운영자가 만든 학교 코드를 넣고 ‘들어가기’를 누릅니다. 바로 학교가 열립니다.', '화면의 ‘우리 학교 준비하기’에서 지금 할 일 하나만 따라 합니다.', '초대 코드를 만든 뒤, 위에서 ‘초대받은 선생님’으로 바꿉니다.', '돌아와서 가입을 승인하고, 부서의 ‘관리’에서 부장을 정하면 준비가 끝납니다.'] },
    { id: 'invited', name: '오두리', label: '초대받은 선생님', group: 'open', page: 'my_school', tips: ['학교 코드를 받은 선생님 화면에 나온 초대 코드를 넣고 ‘들어가기’를 누릅니다.', '위에서 ‘학교 코드를 받은 선생님’으로 돌아가 승인하면 이 화면이 저절로 바뀝니다.'] },
    { id: 'head', name: '김부장', label: '연구부 부장', depts: { research: 'head' }, tips: ['‘업무 현황’에서 우리 부서 선생님들이 무슨 일을 하는지 한눈에 봅니다.', '‘공지 쓰기’로 부서 공지를 올려 보세요. 공지는 부장만 쓸 수 있습니다.', '아래 부서 캘린더의 ‘일정·업무 적기’로 할 일과 담당자를 정해 보세요.', '‘학교 전체 일정에 공개’를 켜면 다른 부서에도 제목만 보입니다.'] },
    { id: 'member', name: '이계원', label: '연구부 계원', depts: { research: 'member' }, tips: ['부장이 올린 공지와 부서 업무가 보입니다.', '내 업무를 눌러 ‘진행 중’이나 ‘완료’로 바꿔 보세요. 부장 화면에도 바로 바뀝니다.', '부장이 봐야 할 일은 업무를 누르고 ‘부장님께 확인 필요 표시’를 켜서 알립니다.'] },
    { id: 'other', name: '최교무', label: '교무부 계원', depts: { affairs: 'member' }, tips: ['교무부 내용만 보입니다. 연구부 탭도, 연구부 공지와 업무도 보이지 않습니다.', '‘학교 전체 일정’에는 다른 부서가 공개한 일의 제목만 보입니다.'] },
    { id: 'leader', name: '박교감', label: '교감', isLeader: true, depts: {}, tips: ['‘모든 부서’에서 전체 부서의 진행 상황을 모아 봅니다.', '보기만 할 수 있어서 쓰기 단추가 없습니다.', '부서 안에서 주고받는 ‘확인 필요’ 표시는 교감에게 보이지 않습니다.'] }
  ];
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const schoolYear = date => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 3 ? 1 : 0);

  async function seed() {
    const S = 'schools/M10_0000009', now = new Date(), uid = {};
    await Promise.all(PEOPLE.map(async p => { uid[p.id] = (await admin.auth().createUser({ email: `${p.id}@example.test`, password: `demo-only-${p.id}`, emailVerified: true })).uid; }));
    await Promise.all(PEOPLE.filter(p => p.group).map(p => db.doc(`users/${uid[p.id]}`).set({ role: p.id === 'operator' ? 'admin' : 'user', active: true })));
    await db.doc(S).set({ name: '한빛중학교(예시)', status: 'active' });
    for (const [id, name] of [['research', '연구부'], ['affairs', '교무부']]) await db.doc(`${S}/departments/${id}`).set({ name, kind: 'dept', archived: false });
    await Promise.all(PEOPLE.filter(p => !p.group).flatMap(p => [
      db.doc(`users/${uid[p.id]}`).set({ role: 'user', active: true }),
      db.doc(`${S}/members/${uid[p.id]}`).set({ name: p.name, status: 'active', isManager: false, isLeader: !!p.isLeader, depts: p.depts }),
      db.doc(`memberships/${uid[p.id]}`).set({ status: 'active', schoolId: 'M10_0000009', schoolName: '한빛중학교(예시)' })]));
    const item = (dept, title, from, to, who, status, shared = false) => db.collection(`${S}/departments/${dept}/items`).add({
      title, memo: '', startDate: day(from), endDate: day(to), assigneeUid: who ? uid[who] : '', status, shared, schoolYear: schoolYear(day(from)), authorUid: uid[dept === 'research' ? 'head' : 'other'], createdAt: now, updatedAt: now });
    await Promise.all([
      item('research', '교내 연수 계획서 작성', -1, 2, 'member', 'doing'), item('research', '수업 나눔의 날', 3, 3, 'head', 'planned', true),
      item('research', '평가 계획 취합', -6, -2, 'member', 'planned'), item('research', '도서 구입 목록 정리', 5, 8, '', 'planned'),
      item('affairs', '학사 일정 확정', 0, 4, 'other', 'doing', true), item('affairs', '시간표 변경 안내', 1, 1, 'other', 'planned'),
      db.collection(`${S}/departments/research/notices`).add({ title: '이번 주 연구부 협의회', body: '금요일 3시, 연구부 자료실에서 합니다.\n연수 계획서 초안을 가져와 주세요.', authorUid: uid.head, createdAt: now, updatedAt: now })
    ]);
  }

  // 화면이 부르는 관리 함수(schoolApi)를 이 PC 안에서 대신 받는다.
  const server = require('node:http').createServer((req, res) => {
    if (req.url.startsWith('/neis?')) {
      neis.searchSchools(new URL(req.url, 'http://x').searchParams.get('q')).catch(() => []).then(found => { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(found)); });
      return;
    }
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      req.body = raw ? JSON.parse(raw) : {}; req.get = name => req.headers[String(name).toLowerCase()];
      res.set = (k, v) => res.setHeader(k, v); res.status = code => { res.statusCode = code; return res; };
      res.json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
      schoolApi(req, res);
    });
  });

  const pageHtml = port => `<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="${file('src/styles.css')}">
<body style="overflow:hidden;background:var(--bg)"><main id="page-content" style="padding:24px;overflow:auto;height:100vh;box-sizing:border-box"></main>
<div id="toasts" style="position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:99999;display:grid;gap:8px"></div>
${['app', 'auth', 'firestore'].map(n => `<script src="${file(`node_modules/firebase/firebase-${n}-compat.js`)}"></script>`).join('')}
<script>
window.__firebaseConfig={apiKey:'demo',projectId:'demo-ssamport'};window.__schoolApiUrl='http://127.0.0.1:${port}/';
firebase.initializeApp(__firebaseConfig);firebase.auth().useEmulator('http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}',{disableWarnings:true});// 같은 주소로는 연결을 여섯 개까지만 열 수 있어 사람마다 주소를 나눈다(모두 이 PC를 가리킨다).
firebase.firestore().useEmulator(location.hash.slice(1)+'.localhost',8085);
// 실제로는 사람마다 PC가 다르다. 한 창에 모아 두었으므로 마지막에 본 부서 같은 기록을 사람별로 나눈다.
for(const m of ['getItem','setItem','removeItem']){const real=Storage.prototype[m];Storage.prototype[m]=function(k,...a){return real.call(this,location.hash+k,...a);};}
window.appAuthGetState=()=>({isAdmin:location.hash==='#operator'});window.__pages={};window.navigateTo=async k=>{const c=document.getElementById('page-content');await __pages[k].render(c);await __pages[k].init();};window.registerPage=(k,m)=>{__pages[k]=m;};
const WHO=${JSON.stringify(Object.fromEntries(PEOPLE.map(p => [p.id, { name: p.name, page: p.page || 'dept_room' }])))},me=()=>WHO[location.hash.slice(1)];
const kept={teacher_name:(me()||{}).name};window.api={openUrl:()=>toast('체험판에서는 웹 페이지를 열지 않습니다.','info'),neisSearchSchools:async q=>'새빛중학교(예시)'.includes(q)?[{schoolName:'새빛중학교(예시)',eduCode:'M10',schoolCode:'0000010',address:'가상시 가상로 1',phone:'043-000-0000'}]:(await fetch('http://127.0.0.1:${port}/neis?q='+encodeURIComponent(q))).json(),getSetting:async(k,d)=>kept[k]??d??'',setSetting:async(k,v)=>{kept[k]=v;}};
window.toast=(m,type,ms)=>{const e=document.createElement('div');e.className='toast '+(type||'');e.textContent=m;document.getElementById('toasts').append(e);setTimeout(()=>e.remove(),ms||3000);};
window.showModal=(h,onClose)=>{const o=document.createElement('div');o.className='modal-overlay';o.innerHTML='<div class="modal">'+h+'</div>';document.body.append(o);const close=()=>{if(!o.isConnected)return;o.remove();onClose&&onClose();};o.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);return{close,el:o};};
addEventListener('load',async()=>{const id=location.hash.slice(1),a=firebase.auth();await a.setPersistence(firebase.auth.Auth.Persistence.NONE);
await a.signInWithEmailAndPassword(id+'@example.test','demo-only-'+id);if(me())await navigateTo(me().page);});
</script>
${['src/school_network.js', 'src/pages/my_school.js', 'src/pages/school_admin.js', 'src/pages/dept_room.js'].map(p => `<script src="${file(p)}"></script>`).join('')}</body></html>`;

  const shell = `<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="${file('src/styles.css')}">
<style>body{margin:0;height:100vh;display:grid;grid-template:auto 1fr / 270px 1fr;overflow:hidden;background:var(--bg)}
header{grid-column:1/3;display:flex;gap:8px;align-items:center;padding:12px 20px;border-bottom:1px solid var(--border);background:var(--surface,#fff)}
aside{padding:20px;border-right:1px solid var(--border);overflow:auto;font-size:14px;line-height:1.6}aside li{margin-bottom:12px}
#frames{position:relative}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;visibility:hidden}iframe.on{visibility:visible}</style>
<body><header>${[['open', '학교 열기'], [undefined, '부서실 써 보기']].map(([group, title]) => `<div style="display:flex;gap:8px;align-items:center;margin-right:20px"><b style="font-size:13px">${title}</b>${PEOPLE.filter(p => p.group === group).map(p => `<button class="btn btn-sm" data-who="${p.id}">${p.label}</button>`).join('')}</div>`).join('')}</header>
<aside><b id="who"></b><ol id="tips" style="padding-left:18px;margin:12px 0 20px"></ol><div class="text-muted" style="font-size:13px">체험판입니다. 마음껏 눌러 보세요. 실제 서버에는 저장되지 않고, 창을 닫으면 모두 사라집니다.</div></aside>
<div id="frames">${PEOPLE.map(p => `<iframe id="f-${p.id}" src="page.html#${p.id}" title="${p.label} 화면" allow="clipboard-write"></iframe>`).join('')}</div>
<script>
const P=${JSON.stringify(PEOPLE)};function show(id){for(const p of P){document.getElementById('f-'+p.id).classList.toggle('on',p.id===id);document.querySelector('[data-who="'+p.id+'"]').className='btn btn-sm '+(p.id===id?'btn-primary':'btn-secondary');}
window.now=id;const p=P.find(x=>x.id===id);document.getElementById('who').textContent=p.label+' 화면';document.getElementById('tips').innerHTML=p.tips.map(t=>'<li>'+t+'</li>').join('');}
document.querySelectorAll('[data-who]').forEach(b=>b.onclick=()=>show(b.dataset.who));show('operator');</script></body></html>`;

  app.whenReady().then(async () => {
    // 모의 서버와 나이스 학교 검색 말고는 어디에도 연결하지 않는다.
    session.defaultSession.webRequest.onBeforeRequest((d, done) => done({ cancel: /^(https?|wss?):/.test(d.url) && !/^(127\.0\.0\.1|[a-z]+\.localhost|open\.neis\.go\.kr)$/.test(new URL(d.url).hostname) }));
    // 실제 서버에서는 업무를 공개하면 함수가 학교 일정에 옮긴다. 여기서는 같은 함수를 직접 부른다.
    db.collectionGroup('items').onSnapshot(snap => snap.docChanges().forEach(({ doc }) => {
      const [, schoolId, , deptId, , itemId] = doc.ref.path.split('/');
      syncSchoolItem.run(null, { params: { schoolId, deptId, itemId }, timestamp: new Date().toISOString() }).catch(error => console.error(error));
    }));
    await seed();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    fs.writeFileSync(path.join(temp, 'page.html'), pageHtml(server.address().port));
    fs.writeFileSync(path.join(temp, 'shell.html'), shell);
    const errors = [], win = new BrowserWindow({ show: !selfTest, width: 1400, height: 900, title: '학교·부서실 체험판', webPreferences: { backgroundThrottling: false } });
    win.on('page-title-updated', event => event.preventDefault());
    win.webContents.on('console-message', (_, level, message) => { if (level === 3) errors.push(message); });
    await win.loadFile(path.join(temp, 'shell.html'));
    const js = code => win.webContents.executeJavaScript(code);
    if (!selfTest) return;
    const texts = () => js(`P.filter(p=>!p.group).map(p=>document.getElementById('f-'+p.id).contentDocument.body.innerText)`);
    const ready = t => t[0].includes('연수 계획서') && t[0].includes('협의회') && t[1].includes('연수 계획서') && t[2].includes('학사 일정') && t[3].includes('연수 계획서') && t[3].includes('학사 일정');
    let t = await texts();
    for (const end = Date.now() + 15000; !ready(t) && Date.now() < end; t = await texts()) await new Promise(r => setTimeout(r, 200));
    if (process.env.SHOTS) for (const p of PEOPLE) {
      await win.webContents.executeJavaScript(`show('${p.id}')`); await new Promise(r => setTimeout(r, 400));
      fs.writeFileSync(path.join(process.env.SHOTS, `demo-${p.id}.png`), (await win.webContents.capturePage()).toPNG());
    }
    if (!ready(t)) throw new Error(`화면이 준비되지 않음\n${t.join('\n-----\n')}\n${errors.join('\n')}`);
    if (/연수 계획서|협의회|평가 계획/.test(t[2])) throw new Error('다른 부서 내용이 보임');
    const at = (id, code) => js(`(async()=>{const w=document.getElementById('f-${id}').contentWindow,d=w.document,wait=ms=>new Promise(r=>setTimeout(r,ms));
      const until=async(f,l)=>{for(const end=Date.now()+15000;Date.now()<end;await wait(60)){try{const v=f();if(v)return v;}catch(e){}}throw Error('나오지 않음: '+l+' | '+d.body.innerText.slice(0,500));};
      const see=t=>until(()=>d.body.innerText.includes(t),t),press=async s=>(await until(()=>{const x=d.querySelector(s);return x&&!x.disabled&&x;},s)).click(),fill=async(s,v)=>{(await until(()=>d.querySelector(s),s)).value=v;};${code}})()`);
    const snap = async (id, name) => { if (!process.env.SHOTS) return; await js(`show('${id}')`); await new Promise(r => setTimeout(r, 400)); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
    await at('operator', `await see('학교 코드 만들기');`); await snap('operator', 'open-1');
    await at('operator', `await fill('#sa-q','새빛');await press('#sa-search-ok');await press('[data-pick="0"]');await see('위 대표번호');`); await snap('operator', 'open-2');
    await at('operator', `await press('#sa-issue');window.schoolCode=(await until(()=>d.getElementById('sa-code'),'학교 코드')).textContent;`); await snap('operator', 'open-3');
    await at('opener', `await until(()=>d.getElementById('ms-join-name').value==='정하나','이름 미리 채움');await fill('#ms-code',window.schoolCode);`); await snap('opener', 'open-8');
    await at('opener', `d.getElementById('ms-join-agree').checked=true;await press('#ms-join-ok');await see('우리 학교 준비하기');`);
    await at('opener', `await press('#ms-new-dept');await fill('#ms-dept-name','연구부');await press('#ms-dept-save');await see('부서 1곳');`); await snap('opener', 'open-4');
    await at('opener', `await press('#ms-new-code');await until(()=>d.getElementById('ms-invite'),'초대 코드');window.invite=d.getElementById('ms-invite').textContent;`); await snap('opener', 'open-5');
    await at('invited', `await fill('#ms-code',window.invite);d.getElementById('ms-join-agree').checked=true;await press('#ms-join-ok');await see('승인을 기다리고');`);
    await at('opener', `await see('가입 신청이 왔습니다');`); await snap('opener', 'open-6');
    await at('opener', `await press('[data-approve]');await see('선생님 2명');await press('[data-dept]');await press('#ms-dept-add-ok');await press('#ms-dept-box [data-next="head"]');await until(()=>!d.body.innerText.includes('우리 학교 준비하기'),'준비 끝');d.querySelector('.modal-close').click();`); await snap('opener', 'open-7');
    await at('invited', `await press('#ms-room');await see('업무 현황');`);
    if (errors.length) throw new Error(errors.join('\n'));
    console.log('dept room demo self-test passed');
    app.exit(0);
  });
  app.on('window-all-closed', () => app.exit(0));
}
