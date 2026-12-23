// 서버 함수(functions/school.js)와 권한 규칙을 함께 확인한다. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApiWorld, rejects, assertFails, assertSucceeds, MIDDLE, S } = require('./api-world.cjs');
let w, db;
const call = (...a) => w.call(...a), get = p => w.get(p), as = uid => w.as(uid), open = (...a) => w.open(...a), join = (...a) => w.join(...a), sec = () => w.sec();
before(async () => { w = await createApiWorld('departments'); db = w.db; });
beforeEach(() => w.reset());
after(() => w.close());

const dept = async (name, kind = 'dept', manager = 'boss') => (await call(manager, 'saveDepartment', { name, kind })).deptId;
const put = (by, uid, deptId, role) => call(by, 'setDeptMember', { uid, deptId, role });
const readable = async (uid, d, c, yes) => (yes ? assertSucceeds : assertFails)(as(uid).collection(`${S}/departments/${d}/${c}`).get());
async function setup() {
  await open('boss');
  const [research, student] = [await dept('연구부'), await dept('학생부')];
  await join('kim', 'boss', research); await join('lee'); await join('park');
  return { research, student };
}

test('부서 지정이 그대로 권한이 된다: 승인하며 배정, 부장 지정, 겸직, 제외', async () => {
  const { research, student } = await setup();
  assert.deepEqual((await get(`${S}/members/kim`)).depts, { [research]: 'member' });
  await readable('kim', research, 'items', true); await readable('kim', student, 'items', false);
  const notice = { title: '공지', body: '', endDate: '', authorUid: 'kim', createdAt: null, updatedAt: null };
  const { firebase } = require('./world.cjs'); notice.createdAt = notice.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
  await assertFails(as('kim').collection(`${S}/departments/${research}/notices`).add(notice));
  await put('boss', 'kim', research, 'head');
  await assertSucceeds(as('kim').collection(`${S}/departments/${research}/notices`).add(notice));
  await put('boss', 'kim', student, 'member');
  assert.deepEqual((await get(`${S}/members/kim`)).depts, { [research]: 'head', [student]: 'member' });
  await readable('kim', student, 'items', true);
  await put('boss', 'kim', student, '');
  await readable('kim', student, 'items', false); await readable('kim', research, 'items', true);
});

test('부장은 자기 부서의 계원만 넣고 뺀다', async () => {
  const { research, student } = await setup();
  await put('boss', 'kim', research, 'head'); await put('boss', 'park', research, 'head');
  await put('kim', 'lee', research, 'member'); await put('kim', 'lee', research, '');
  await rejects(put('kim', 'lee', research, 'head'), 'permission-denied');
  await rejects(put('kim', 'park', research, ''), 'permission-denied');
  await rejects(put('kim', 'park', research, 'member'), 'permission-denied');
  await rejects(put('kim', 'lee', student, 'member'), 'permission-denied');
  await rejects(put('kim', 'kim', student, 'member'), 'permission-denied');
  for (const [a, b] of [['saveDepartment', { name: '새 부서', kind: 'dept' }], ['saveDepartment', { deptId: research, name: '새 이름', kind: 'dept' }],
    ['archiveDepartment', { deptId: research, archived: true }], ['setLeader', { uid: 'kim', isLeader: true }], ['setManager', { uid: 'kim', isManager: true }]]) await rejects(call('kim', a, b), 'permission-denied');
});

test('계원, 교장·교감, 운영자, 다른 학교 관리자는 부서와 역할을 바꿀 수 없다', async () => {
  const { research } = await setup();
  await call('boss', 'setLeader', { uid: 'park', isLeader: true });
  await open('mid', MIDDLE);
  for (const uid of ['kim', 'park', 'operator']) {
    for (const [a, b] of [['setDeptMember', { uid, deptId: research, role: 'head' }], ['setLeader', { uid, isLeader: true }],
      ['saveDepartment', { name: '새 부서', kind: 'dept' }], ['archiveDepartment', { deptId: research, archived: true }]]) await rejects(call(uid, a, b), 'permission-denied');
  }
  await rejects(put('mid', 'mid', research, 'head'), 'not-found');
  await rejects(call('mid', 'archiveDepartment', { deptId: research, archived: true }), 'not-found');
  await rejects(call('mid', 'saveDepartment', { deptId: research, name: '가로채기', kind: 'dept' }), 'not-found');
  const own = await dept('연구부', 'dept', 'mid'); // 다른 학교와는 이름이 같아도 된다
  await rejects(put('mid', 'kim', own, 'member'), 'not-found');
  await rejects(put('boss', 'kim', own, 'member'), 'not-found');
});

test('교장·교감은 모든 부서를 보기만 하고, 해제하면 바로 막힌다', async () => {
  const { research, student } = await setup();
  await call('boss', 'setLeader', { uid: 'park', isLeader: true });
  for (const d of [research, student]) { await readable('park', d, 'items', true); await readable('park', d, 'notices', true); await readable('park', d, 'checks', false); }
  await readable('boss', research, 'items', false); // 관리자라도 부서원이 아니면 못 본다
  await call('boss', 'setLeader', { uid: 'park', isLeader: false });
  await readable('park', research, 'items', false);
});

test('부서 보관, 이름 중복, 잘못된 값', async () => {
  const { research } = await setup();
  await rejects(dept('연구부'), 'already-exists'); await rejects(dept('x'), 'invalid-argument'); await rejects(dept('새 부서', 'secret'), 'invalid-argument');
  await call('boss', 'archiveDepartment', { deptId: research, archived: true });
  await readable('kim', research, 'items', true);
  await rejects(put('boss', 'lee', research, 'member'), 'dept-archived');
  await call('lee', 'leaveSchool');
  const { code } = await call('boss', 'createInvite');
  await call('lee', 'requestJoin', { code, name: '이교사' });
  await rejects(call('boss', 'reviewJoin', { uid: 'lee', approve: true, deptId: research }), 'dept-archived');
  assert.equal(await get(`${S}/joinRequests/lee`) !== undefined, true);
  await dept('연구부');
  await rejects(call('boss', 'archiveDepartment', { deptId: research, archived: false }), 'already-exists');
  await call('boss', 'saveDepartment', { deptId: research, name: '작년 연구부', kind: 'dept' });
  await call('boss', 'archiveDepartment', { deptId: research, archived: false });
  for (const bad of [{ deptId: '../x' }, { uid: 'a.b' }, { role: 'owner' }]) await rejects(call('boss', 'setDeptMember', { uid: 'kim', deptId: research, role: 'member', ...bad }), 'invalid-argument');
  await rejects(put('boss', 'nobody', research, 'member'), 'not-found');
});

test('학교를 나가면 부서와 교장·교감 권한도 사라지고, 다시 들어와도 되살아나지 않는다', async () => {
  const { research } = await setup();
  await put('boss', 'kim', research, 'head'); await call('boss', 'setLeader', { uid: 'kim', isLeader: true });
  await call('boss', 'removeMember', { uid: 'kim' });
  await rejects(put('boss', 'kim', research, 'member'), 'not-found');
  await join('kim');
  const back = await get(`${S}/members/kim`);
  assert.deepEqual([back.depts, back.isLeader, back.isManager], [{}, false, false]);
  await readable('kim', research, 'items', false);
});

test('동시에 두 부서에 넣어도 하나가 사라지지 않고, 오래된 로그인은 거부된다', async () => {
  const { research, student } = await setup();
  await Promise.all([put('boss', 'lee', research, 'member'), put('boss', 'lee', student, 'head')]);
  assert.deepEqual((await get(`${S}/members/lee`)).depts, { [research]: 'member', [student]: 'head' });
  const old = { auth_time: sec() - 31 * 60 };
  for (const [a, b] of [['setDeptMember', { uid: 'lee', deptId: research, role: '' }], ['setLeader', { uid: 'lee', isLeader: true }], ['saveDepartment', { name: '새 부서', kind: 'dept' }], ['archiveDepartment', { deptId: research, archived: true }]]) await rejects(call('boss', a, b, old), 'reauth-required');
  const logs = (await db.collection(`${S}/auditLogs`).get()).docs.map(d => d.data().action);
  assert(['dept-create', 'dept-member', 'dept-head'].every(a => logs.includes(a)));
});

test('공개 일정: 제목과 날짜만 복사하고, 공개를 취소하거나 지우면 사라진다', async () => {
  const { syncItem } = require('../../functions/school.js');
  const { research } = await setup();
  const base = `${S}/departments/${research}`, copy = `${S}/sharedEvents/${research}_i1`, ref = db.doc(`${base}/items/i1`);
  const sync = () => syncItem(db, 'M10_0000001', research, 'i1');
  await ref.set({ title: '연수', memo: '비공개 메모', startDate: '2026-12-01', endDate: '2026-12-02', assigneeUid: 'kim', status: 'doing', shared: false });
  await db.doc(`${base}/checks/i1`).set({ note: '확인', authorUid: 'kim' });
  await sync(); assert.equal(await get(copy), undefined);
  await ref.update({ shared: true }); await sync();
  assert.deepEqual(await get(copy), { deptId: research, itemId: 'i1', title: '연수', startDate: '2026-12-01', endDate: '2026-12-02' });
  await assertSucceeds(as('lee').doc(copy).get()); await assertFails(as('lee').doc(ref.path).get());
  await ref.update({ title: '연수(변경)' }); await Promise.all([sync(), sync()]);
  assert.equal((await get(copy)).title, '연수(변경)');
  await ref.update({ shared: false }); await sync(); assert.equal(await get(copy), undefined);
  assert(await get(`${base}/checks/i1`));
  await ref.update({ shared: true }); await sync(); await ref.delete(); await sync(); await sync();
  assert.equal(await get(copy), undefined); assert.equal(await get(`${base}/checks/i1`), undefined);
});
