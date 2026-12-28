// 계정 완전 삭제: 이름과 이메일이 서버 어디에도 남지 않는지 확인한다. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApiWorld, rejects, assertFails, assertSucceeds, HIGH, MIDDLE, S } = require('./api-world.cjs');
let w, db;
const call = (...a) => w.call(...a), raw = (...a) => w.raw(...a), get = p => w.get(p);
before(async () => { w = await createApiWorld('erase'); db = w.db; });
beforeEach(() => w.reset());
after(() => w.close());

// 데이터베이스에 있는 모든 문서를 { 경로: 내용 }으로 모은다.
async function dump(ref = db, out = {}) {
  for (const c of await ref.listCollections()) for (const d of await c.listDocuments()) {
    const data = (await d.get()).data();
    if (data) out[d.path] = JSON.stringify(data);
    await dump(d, out);
  }
  return out;
}
const having = (all, text) => Object.entries(all).filter(([, v]) => v.includes(text)).map(([p]) => p);

async function fill(uid, name) {
  const email = `${uid}@example.test`;
  await db.doc(`users/${uid}`).set({ role: 'user', active: true, email, displayName: name });
  await db.doc(`users/${uid}/settings/app`).set({ teacher_name: name, updatedBy: email });
  await db.doc(`users/${uid}/shared/timetable`).set({ items: [{ teacher: name }], updatedBy: email });
  await db.doc(`users/${uid}/session/current`).set({ email, deviceId: 'd' });
  await db.collection('feedback').add({ userId: uid, email, displayName: name, message: '의견' });
  await db.doc(`gradeBooks/default/sessions/${uid}`).set({ active: true });
  await db.doc(`gradeBooks/default/quickLinks/${uid}`).set({ title: '사이트', updatedBy: email });
  await db.doc(`joinAttempts/${uid}`).set({ since: 0, count: 1 });
}

test('계정을 삭제하면 이름과 이메일이 어디에도 남지 않고 남의 자료는 그대로다', async () => {
  await fill('kim', '김삭제'); await fill('lee', '이유지');
  await w.open('boss');
  const enter = async (uid, name) => {
    const { code } = await call('boss', 'createInvite');
    await call(uid, 'requestJoin', { code, name });
    await call('boss', 'reviewJoin', { uid, approve: true });
  };
  await enter('kim', '김삭제'); await enter('lee', '이유지');
  const { deptId } = await call('boss', 'saveDepartment', { name: '연구부', kind: 'dept' });
  await call('boss', 'setDeptMember', { deptId, uid: 'kim', role: 'head' });
  await raw('kim', 'setDeptMember', { deptId, uid: 'lee', role: 'member' });
  await db.doc(`${S}/departments/${deptId}/items/i1`).set({ title: '업무', authorUid: 'kim' });
  // 다른 학교로 옮긴 뒤 관리자가 되어도 예전 학교의 이름까지 지워야 한다
  await raw('kim', 'leaveSchool');
  await w.open('mid', MIDDLE);
  const { code } = await call('mid', 'createInvite');
  await call('kim', 'requestJoin', { code, name: '김삭제' });
  await call('mid', 'reviewJoin', { uid: 'kim', approve: true });
  await call('mid', 'setManager', { uid: 'kim', isManager: true });
  await call('kim', 'createInvite'); // 2단계 인증 정보도 생긴다
  assert(await get('managerMfa/kim'));

  const before = await dump();
  assert(having(before, '김삭제').length >= 8);
  await raw('kim', 'deleteAccount');
  const after = await dump();
  assert.deepEqual(having(after, '김삭제'), []);
  assert.deepEqual(having(after, 'kim@example.test'), []);
  assert.deepEqual(w.erased, ['kim']);
  const left = Object.keys(after).filter(p => p.split('/').includes('kim'));
  assert.deepEqual(left.sort(), ['deletedAccounts/kim', 'gradeBooks/default/quickLinks/kim', `${S}/members/kim`, 'schools/M10_0000002/members/kim'].sort());
  assert.deepEqual((await get('schools/M10_0000002/members/kim')).status, 'left');
  assert.equal((await get(`${S}/members/kim`)).name, '탈퇴한 선생님');
  // 부서 업무는 남고, 다른 사람의 자료는 한 글자도 바뀌지 않는다
  assert(after[`${S}/departments/${deptId}/items/i1`]);
  for (const p of having(before, '이유지').filter(p => !p.includes('auditLogs'))) assert.equal(after[p], before[p], p);
  assert.equal(having(after, '이유지').length, having(before, '이유지').length);
  await rejects(raw('kim', 'deleteAccount'), 'permission-denied');
});

test('방금 비밀번호를 확인한 본인만 지울 수 있다', async () => {
  await fill('kim', '김삭제');
  await rejects(raw('kim', 'deleteAccount', {}, { auth_time: w.sec() - 6 * 60 }), 'reauth-required');
  await raw('lee', 'deleteAccount', { uid: 'kim' }); // 남의 번호를 넣어도 본인 것만 지워진다
  assert(await get('users/kim')); assert.equal(await get('users/lee'), undefined);
  await rejects(raw('blocked', 'deleteAccount'), 'permission-denied');
  await rejects(raw('operator', 'deleteAccount'), 'permission-denied');
  assert.deepEqual(w.erased, ['lee']);
});

test('운영자는 2단계 인증을 해야 대신 지울 수 있고, 다른 사람은 지울 수 없다', async () => {
  await fill('kim', '김삭제'); await w.open('boss');
  for (const uid of ['lee', 'boss']) await rejects(call(uid, 'deleteUser', { uid: 'kim' }), 'permission-denied');
  await rejects(raw('operator', 'deleteUser', { uid: 'kim' }), 'mfa-required');
  await db.doc('users/op2').set({ role: 'admin', active: true });
  for (const uid of ['operator', 'op2']) await rejects(call('operator', 'deleteUser', { uid }), 'permission-denied');
  await rejects(call('operator', 'deleteUser', { uid: 'nobody' }), 'not-found');
  assert(await get('users/kim'));
  await call('operator', 'deleteUser', { uid: 'kim' });
  assert.equal(await get('users/kim'), undefined);
  // 예전 방식으로 지워 이름과 이메일이 남은 계정과 사용 중지된 계정도 지운다
  await fill('park', '박과거'); await db.doc('users/park').update({ active: false, deleted: true });
  await call('operator', 'deleteUser', { uid: 'park' });
  await call('operator', 'deleteUser', { uid: 'blocked' });
  assert.deepEqual(having(await dump(), '박과거'), []);
});

test('마지막 관리자는 넘겨준 뒤 지우고, 혼자 있던 학교는 초대 코드도 막는다', async () => {
  await w.open('boss'); await w.join('kim');
  for (const go of [() => raw('boss', 'deleteAccount'), () => call('operator', 'deleteUser', { uid: 'boss' })]) await rejects(go(), 'last-manager');
  assert.equal((await get('users/boss')).active, true); assert.equal((await get(`${S}/members/boss`)).status, 'active');
  await call('boss', 'setManager', { uid: 'kim', isManager: true });
  await raw('boss', 'deleteAccount');
  const { code } = await call('kim', 'createInvite');
  await raw('kim', 'deleteAccount');
  await rejects(raw('lee', 'requestJoin', { code, name: '이교사' }), 'invalid-code');
  // 남은 학교는 되찾기로 다시 열 수 있다
  await raw('lee', 'applySchool', { ...HIGH, name: '이교사', recover: true });
});

test('가입을 기다리거나 학교를 신청한 사람도 지울 수 있다', async () => {
  await fill('kim', '김삭제'); await fill('lee', '이신청'); await fill('park', '박거절');
  await w.open('boss');
  const { code } = await call('boss', 'createInvite');
  await raw('kim', 'requestJoin', { code, name: '김삭제' });
  await raw('lee', 'applySchool', { ...HIGH, name: '이신청', recover: true });
  await raw('park', 'requestJoin', { code, name: '박거절' });
  await call('boss', 'reviewJoin', { uid: 'park', approve: false }); // 거절만 당한 사람의 이름도 관리 기록에 남는다
  for (const uid of ['kim', 'lee', 'park']) await raw(uid, 'deleteAccount');
  const all = await dump();
  for (const text of ['김삭제', '이신청', '박거절', 'kim@', 'lee@', 'park@']) assert.deepEqual(having(all, text), [], text);
});

test('중간에 끊겨도 다시 하면 끝까지 지워지고, 하루 지난 삭제 표시는 정리된다', async () => {
  await fill('kim', '김삭제');
  w.failDelete = true;
  await assert.rejects(raw('kim', 'deleteAccount'), /끊김/);
  assert.equal((await get('users/kim')).deleted, true);
  await rejects(raw('kim', 'requestJoin', { code: 'x', name: '김삭제' }), 'permission-denied');
  w.failDelete = false;
  await raw('kim', 'deleteAccount');
  assert.equal(await get('users/kim'), undefined);
  w.clock += 25 * 3600 * 1000;
  await raw('lee', 'deleteAccount');
  assert.equal(await get('deletedAccounts/kim'), undefined); assert(await get('deletedAccounts/lee'));
});

test('삭제된 계정의 남은 로그인 정보로 자료를 되살릴 수 없다', async () => {
  const profile = uid => ({ email: `${uid}@example.test`, displayName: '되살림', approved: true, active: true, gradeAccess: false, role: 'user', createdAt: new Date(), lastLoginAt: new Date() });
  const as = uid => w.env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).firestore();
  const feedback = uid => ({ userId: uid, status: 'open', message: '의견' });
  await raw('kim', 'deleteAccount');
  await assertFails(as('kim').doc('users/kim').set(profile('kim')));
  for (const p of ['settings/app', 'shared/timetable', 'session/current']) await assertFails(as('kim').doc(`users/kim/${p}`).set({ email: 'x' }));
  await assertFails(as('kim').collection('feedback').add(feedback('kim')));
  await assertFails(as('kim').doc('deletedAccounts/kim').delete());
  await assertFails(as('kim').doc('deletedAccounts/kim').get());
  // 다른 사람과 새로 가입하는 사람은 그대로 쓸 수 있다
  await assertSucceeds(as('newbie').doc('users/newbie').set(profile('newbie')));
  for (const uid of ['newbie', 'lee']) {
    for (const p of ['settings/app', 'shared/timetable', 'session/current']) await assertSucceeds(as(uid).doc(`users/${uid}/${p}`).set({ a: 1 }));
    await assertSucceeds(as(uid).collection('feedback').add(feedback(uid)));
  }
});
