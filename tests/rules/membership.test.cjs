// 서버 함수(functions/school.js)와 권한 규칙을 함께 확인한다. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApiWorld, rejects, assertFails, assertSucceeds, HIGH, MIDDLE, S } = require('./api-world.cjs');
let w, db;
const call = (...a) => w.call(...a), get = p => w.get(p), as = uid => w.as(uid), open = (...a) => w.open(...a), join = (...a) => w.join(...a), sec = () => w.sec();
before(async () => { w = await createApiWorld('membership'); db = w.db; });
beforeEach(() => w.reset());
after(() => w.close());

test('학교 코드로 열기부터 해제까지: 승인 전에는 못 보고, 승인되면 보이고, 해제되면 바로 막힌다', async () => {
  const issued = await call('operator', 'issueSchoolCode', { ...HIGH, schoolName: '가짜학교' });
  assert.deepEqual([issued.schoolName, issued.isOpen], ['한국고등학교', false]);
  assert.equal(await get(S), undefined); // 코드를 넣기 전에는 학교가 생기지 않는다
  assert.deepEqual(await call('boss', 'requestJoin', { code: issued.code.toLowerCase(), name: '김교사' }), { schoolName: '한국고등학교', opened: true });
  assert.deepEqual([(await get(`${S}/members/boss`)).isManager, (await get('memberships/boss')).status], [true, 'active']);
  await assertSucceeds(as('boss').doc(S).get());

  const { code } = await call('boss', 'createInvite');
  assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  assert.equal((await call('kim', 'requestJoin', { code: code.toLowerCase(), name: '이교사' })).schoolName, '한국고등학교');
  await assertFails(as('kim').doc(S).get());
  await assertSucceeds(as('kim').doc('memberships/kim').get());
  await call('boss', 'reviewJoin', { uid: 'kim', approve: true });
  await assertSucceeds(as('kim').collection(`${S}/members`).get());
  const member = await get(`${S}/members/kim`);
  assert.equal(member.isManager, false); assert.equal(member.isLeader, false); assert.equal(member.email, undefined);

  await call('boss', 'removeMember', { uid: 'kim' });
  await assertFails(as('kim').doc(S).get());
  assert.equal(await get('memberships/kim'), undefined);
  assert.equal(await get(`${S}/memberPrivate/kim`), undefined);
  assert.equal((await get(`${S}/members/kim`)).name, '이교사');
  const logs = (await db.collection(`${S}/auditLogs`).get()).docs.map(d => d.data().action).sort();
  assert.deepEqual(logs, ['invite-create', 'join-approve', 'member-remove', 'school-open']);
});

test('일반 교사와 다른 학교 관리자는 우리 학교 사람을 다룰 수 없다', async () => {
  await open('boss'); await join('kim'); await open('mid', MIDDLE);
  await call('lee', 'requestJoin', { code: (await call('boss', 'createInvite')).code, name: '박교사' });
  for (const uid of ['kim', 'mid', 'lee', 'park', 'operator']) {
    for (const [action, body] of [['reviewJoin', { uid: 'lee', approve: true }], ['removeMember', { uid: 'boss' }], ['setManager', { uid: uid, isManager: true }]]) {
      if (uid === 'mid') {
        if (action === 'setManager') continue; // 자기 학교에서는 관리자다
        await rejects(call(uid, action, { ...body, schoolId: 'M10_0000001' }), 'not-found');
      } else await rejects(call(uid, action, { ...body, schoolId: 'M10_0000001' }), action === 'removeMember' && uid === 'boss' ? 'invalid-argument' : 'permission-denied');
    }
    if (uid !== 'mid') await rejects(call(uid, 'createInvite'), 'permission-denied');
  }
  for (const uid of ['boss', 'kim', 'mid']) {
    await rejects(call(uid, 'reviewRecovery', { applicantUid: 'lee', approve: true }), 'permission-denied');
    await rejects(call(uid, 'issueSchoolCode', HIGH), 'permission-denied');
    await rejects(call(uid, 'revokeSchoolCode', { schoolId: 'M10_0000001' }), 'permission-denied');
    await rejects(call(uid, 'setSchoolStatus', { schoolId: 'M10_0000001', active: false }), 'permission-denied');
  }
  assert.equal((await get(`${S}/members/boss`)).status, 'active');
  assert.equal(await get(`${S}/members/lee`), undefined);
});

test('이메일 미인증, 중지된 계정, 오래된 로그인, 모르는 요청은 거부된다', async () => {
  await open('boss');
  const { code } = await call('boss', 'createInvite');
  await rejects(call('kim', 'requestJoin', { code, name: '이교사' }, { email_verified: false }), 'email-unverified');
  await rejects(call('kim', 'requestJoin', { code: (await call('operator', 'issueSchoolCode', MIDDLE)).code, name: '이교사' }, { email_verified: false }), 'email-unverified');
  await rejects(call('blocked', 'requestJoin', { code, name: '이교사' }), 'permission-denied');
  await rejects(call('nobody', 'requestJoin', { code, name: '이교사' }), 'permission-denied');
  const old = { auth_time: sec() - 31 * 60 };
  for (const a of ['createInvite', 'revokeInvite', 'reviewJoin', 'setManager', 'removeMember']) await rejects(call('boss', a, { uid: 'kim' }, old), 'reauth-required');
  for (const a of ['reviewRecovery', 'issueSchoolCode', 'revokeSchoolCode']) await rejects(call('operator', a, { ...HIGH, applicantUid: 'kim', schoolId: 'M10_0000001' }, old), 'reauth-required');
  for (const a of ['', 'toString', '__proto__', 'constructor']) await rejects(call('boss', a), 'invalid-argument');
});

test('초대 코드: 기간 만료, 폐기, 재발급, 연속 실패 제한', async () => {
  await open('boss');
  const first = (await call('boss', 'createInvite')).code, second = (await call('boss', 'createInvite')).code;
  await rejects(call('kim', 'requestJoin', { code: first, name: '이교사' }), 'invalid-code');
  const saved = JSON.stringify([await get(`${S}/invites/current`), (await db.collection('inviteCodes').get()).docs.map(d => [d.id, d.data()])]);
  assert(!saved.includes(second) && !saved.includes(second.replace('-', '')));
  await assertFails(as('boss').collection('inviteCodes').get());
  await assertFails(as('kim').doc('joinAttempts/kim').delete());
  w.clock += 8 * 24 * 3600 * 1000;
  await rejects(call('kim', 'requestJoin', { code: second, name: '이교사' }), 'invalid-code');
  const third = (await call('boss', 'createInvite')).code;
  await call('boss', 'revokeInvite');
  await rejects(call('kim', 'requestJoin', { code: third, name: '이교사' }), 'invalid-code');
  const good = (await call('boss', 'createInvite')).code;
  for (let i = 0; i < 8; i++) await rejects(call('kim', 'requestJoin', { code: 'WRONG', name: '이교사' }), 'invalid-code');
  await rejects(call('kim', 'requestJoin', { code: good, name: '이교사' }), 'too-many-requests');
  await call('lee', 'requestJoin', { code: good, name: '박교사' });
  w.clock += 61 * 60 * 1000;
  await call('kim', 'requestJoin', { code: good, name: '이교사' });
});

test('학교 코드: 한 번만, 14일 안에, 가장 최근 것만 쓸 수 있다', async () => {
  const issue = async (school = HIGH) => (await call('operator', 'issueSchoolCode', school)).code, enter = (uid, code) => call(uid, 'requestJoin', { code, name: '이교사' });
  const first = await issue(), second = await issue();
  await rejects(enter('kim', first), 'invalid-code');
  const saved = JSON.stringify([await get('schoolCodes/M10_0000001'), (await db.collection('inviteCodes').get()).docs.map(d => [d.id, d.data()])]);
  assert(!saved.includes(second) && !saved.includes(second.replace('-', '')));
  for (const uid of ['kim', 'operator']) await assertFails(as(uid).collection('inviteCodes').get());
  await call('operator', 'revokeSchoolCode', { schoolId: 'M10_0000001' });
  await rejects(enter('kim', second), 'invalid-code');
  await rejects(call('operator', 'revokeSchoolCode', { schoolId: 'M10_0000001' }), 'not-found');
  const late = await issue();
  w.clock += 14 * 24 * 3600 * 1000 + 1000;
  await rejects(enter('kim', late), 'invalid-code');
  assert.equal(await get(S), undefined);
  // 두 사람이 동시에 넣어도 한 사람만 학교를 연다
  const good = await issue();
  const both = await Promise.allSettled([enter('kim', good), enter('lee', good)]);
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await db.collection(`${S}/members`).get()).size, 1);
  assert.equal(await get('schoolCodes/M10_0000001'), undefined);
  assert.equal((await db.collection('inviteCodes').get()).size, 0);
});

test('한 계정은 한 학교만, 이미 열린 학교의 코드로는 바로 관리자가 되지 않는다', async () => {
  await open('boss');
  const { code, isOpen } = await call('operator', 'issueSchoolCode', HIGH);
  assert.equal(isOpen, true);
  assert.equal((await call('kim', 'requestJoin', { code, name: '이교사' })).opened, false);
  assert.equal(await get(`${S}/members/kim`), undefined); assert.equal((await get('memberships/kim')).status, 'applying');
  await assertFails(as('kim').doc(S).get());
  await rejects(call('operator', 'reviewRecovery', { applicantUid: 'kim', approve: true }), 'too-early');
  await call('operator', 'reviewRecovery', { applicantUid: 'kim', approve: false });
  assert.equal((await get('memberships/kim')).status, 'rejected');
  await join('kim');
  const other = (await call('operator', 'issueSchoolCode', MIDDLE)).code;
  await rejects(call('kim', 'requestJoin', { code: other, name: '이교사' }), 'already-exists');
  await call('mid', 'requestJoin', { code: other, name: '박교사' });
  await rejects(call('kim', 'requestJoin', { code: (await call('mid', 'createInvite')).code, name: '이교사' }), 'already-exists');
  for (const bad of [{ eduCode: 'M10', schoolCode: '../x' }, { eduCode: '', schoolCode: '' }]) await rejects(call('operator', 'issueSchoolCode', bad), 'invalid-argument');
  await rejects(call('operator', 'issueSchoolCode', { eduCode: 'M10', schoolCode: '9999999' }), 'not-found');
  await rejects(call('lee', 'requestJoin', { code: (await call('operator', 'issueSchoolCode', HIGH)).code, name: ' ' }), 'invalid-argument');
});

test('이름은 본인 것만 바꿀 수 있고, 권한은 그대로이며 기록이 남는다', async () => {
  await open('boss'); await join('kim');
  await call('kim', 'renameSelf', { name: ' 이하늘 ', uid: 'boss', isManager: true });
  const kim = await get(`${S}/members/kim`);
  assert.deepEqual([kim.name, kim.isManager, kim.status, (await get(`${S}/members/boss`)).name], ['이하늘', false, 'active', '김교사']);
  const log = (await db.collection(`${S}/auditLogs`).where('action', '==', 'member-rename').get()).docs.map(d => d.data());
  assert.deepEqual(log.map(l => [l.actorUid, l.targetName]), [['kim', '이교사 → 이하늘']]);
  await rejects(call('kim', 'renameSelf', { name: ' ' }), 'invalid-argument');
  await rejects(call('lee', 'renameSelf', { name: '박교사' }), 'permission-denied');
  await call('boss', 'removeMember', { uid: 'kim' });
  await rejects(call('kim', 'renameSelf', { name: '이교사' }), 'permission-denied');
});

test('취소한 신청은 승인할 수 없고, 두 번 승인할 수 없다', async () => {
  await open('boss');
  const { code } = await call('boss', 'createInvite');
  await call('kim', 'requestJoin', { code, name: '이교사' });
  await call('kim', 'cancelRequest');
  await rejects(call('boss', 'reviewJoin', { uid: 'kim', approve: true }), 'not-found');
  await call('kim', 'requestJoin', { code, name: '이교사' });
  const twice = await Promise.allSettled([1, 2].map(() => call('boss', 'reviewJoin', { uid: 'kim', approve: true })));
  assert.equal(twice.filter(r => r.status === 'fulfilled').length, 1);
  await rejects(call('kim', 'cancelRequest'), 'not-found');
});

test('관리자가 한 명도 없는 학교는 생기지 않는다 (동시에 나가도)', async () => {
  await open('boss'); await join('kim');
  await rejects(call('boss', 'leaveSchool'), 'last-manager');
  await rejects(call('boss', 'setManager', { uid: 'boss', isManager: false }), 'last-manager');
  await call('boss', 'setManager', { uid: 'kim', isManager: true });
  const both = await Promise.allSettled([call('boss', 'leaveSchool'), call('kim', 'leaveSchool')]);
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1, JSON.stringify(both.map(r => r.reason && r.reason.message)));
  const left = (await db.collection(`${S}/members`).where('isManager', '==', true).get()).size;
  assert.equal(left, 1);
});

test('서로 동시에 내보내도 관리자가 남고, 정지된 학교에서는 관리할 수 없다', async () => {
  await open('boss'); await join('kim');
  await call('boss', 'setManager', { uid: 'kim', isManager: true });
  await Promise.allSettled([call('boss', 'removeMember', { uid: 'kim' }), call('kim', 'removeMember', { uid: 'boss' })]);
  const managers = (await db.collection(`${S}/members`).where('isManager', '==', true).get()).docs;
  assert.equal(managers.length, 1);
  const last = managers[0].id;
  await call('operator', 'setSchoolStatus', { schoolId: 'M10_0000001', active: false });
  await rejects(call(last, 'createInvite'), 'permission-denied');
  await assertFails(as(last).doc(S).get());
  await call('operator', 'setSchoolStatus', { schoolId: 'M10_0000001', active: true });
  await call(last, 'createInvite');
});
