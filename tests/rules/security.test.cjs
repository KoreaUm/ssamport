// 비밀번호 재확인과 관리 되찾기. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApiWorld, rejects, assertFails, HIGH, S } = require('./api-world.cjs');
let w, db;
const call = (...a) => w.call(...a), raw = (...a) => w.raw(...a), get = p => w.get(p);
before(async () => { w = await createApiWorld('security'); db = w.db; });
beforeEach(() => w.reset());
after(() => w.close());
const DAY = 24 * 3600 * 1000;

test('비밀번호를 확인한 지 30분이 지나면 어떤 관리 작업도 할 수 없다', async () => {
  await w.open('boss'); await w.join('kim');
  await call('boss', 'saveDepartment', { name: '연구부', kind: 'dept' });
  const deptId = (await db.collection(`${S}/departments`).get()).docs[0].id;
  const old = { auth_time: w.sec() - 31 * 60 }, before = await get(`${S}/members/kim`);
  const jobs = [['createInvite'], ['revokeInvite'], ['reviewJoin', { uid: 'kim', approve: true }], ['setManager', { uid: 'kim', isManager: true }], ['setLeader', { uid: 'kim', isLeader: true }],
    ['saveDepartment', { name: '새부서', kind: 'dept' }], ['archiveDepartment', { deptId, archived: true }], ['setDeptMember', { deptId, uid: 'kim', role: 'head' }],
    ['removeMember', { uid: 'kim' }], ['rejectRecovery', { uid: 'kim' }]];
  for (const [action, body] of jobs) await rejects(call('boss', action, body, old), 'reauth-required');
  for (const [action, body] of [['reviewRecovery', { applicantUid: 'lee', approve: true }], ['issueSchoolCode', { eduCode: 'M10', schoolCode: '0000002' }], ['revokeSchoolCode', { schoolId: 'M10_0000002' }], ['setSchoolStatus', { schoolId: 'M10_0000001', active: false }], ['deleteUser', { uid: 'kim' }]]) {
    await rejects(call('operator', action, body, old), 'reauth-required');
    await rejects(call('boss', action, body), 'permission-denied');
  }
  assert.deepEqual(await get(`${S}/members/kim`), before);
  // 다시 확인하면 바로 되고, 관리자가 아닌 부장은 자기 부서 계원만 넣는다
  await call('boss', 'setDeptMember', { deptId, uid: 'kim', role: 'head' });
  await call('kim', 'setDeptMember', { deptId, uid: 'boss', role: 'member' });
  await rejects(call('kim', 'createInvite'), 'permission-denied');
});

test('없앤 2단계 인증 요청은 받지 않는다', async () => {
  await w.open('boss');
  for (const a of ['mfaBegin', 'mfaConfirm', 'mfaVerify', 'resetMfa']) await rejects(call('boss', a), 'invalid-argument');
});

test('관리 되찾기: 사흘을 기다리고, 그동안 지금 관리자가 거절할 수 있다', async () => {
  await w.open('boss'); await w.join('kim');
  await rejects(call('park', 'requestRecovery'), 'permission-denied');
  await call('kim', 'requestRecovery');
  await rejects(call('kim', 'requestRecovery'), 'already-exists');
  const app = await get('schoolApplications/kim');
  assert.deepEqual([app.kind, app.schoolPhone, app.applicantName], ['recover', '043-000-0000', '이교사']);
  await rejects(call('operator', 'reviewRecovery', { applicantUid: 'kim', approve: true }), 'too-early');
  await rejects(call('kim', 'rejectRecovery', { uid: 'kim' }), 'permission-denied');
  await call('boss', 'rejectRecovery', { uid: 'kim' });
  w.clock += 4 * DAY;
  await rejects(call('operator', 'reviewRecovery', { applicantUid: 'kim', approve: true }), 'not-found');
  assert.deepEqual([(await get('memberships/kim')).status, (await get(`${S}/members/kim`)).isManager], ['active', false]);
  // 취소하거나 학교를 떠나도 신청이 남지 않는다
  await call('kim', 'requestRecovery'); await call('kim', 'cancelRecovery');
  assert.equal(await get('schoolApplications/kim'), undefined);
  await call('kim', 'requestRecovery'); await call('boss', 'removeMember', { uid: 'kim' });
  assert.equal(await get('schoolApplications/kim'), undefined); assert.equal(await get(`${S}/recoveryRequests/kim`), undefined);
});

test('관리 되찾기 승인: 소속된 선생님, 밖에 있는 선생님, 이미 관리자인 선생님', async () => {
  await w.open('boss'); await w.join('kim');
  await call('boss', 'createInvite');
  await call('kim', 'requestRecovery');
  await call('boss', 'requestRecovery');
  await w.enter('park', HIGH, '박교사');
  await assertFails(w.as('park').doc(S).get());
  await w.enter('lee', HIGH, '이교사');
  await call('lee', 'cancelRequest');
  assert.equal(await get(`${S}/recoveryRequests/lee`), undefined);
  await rejects(call('operator', 'reviewRecovery', { applicantUid: 'park', approve: true }), 'too-early');
  w.clock += 3 * DAY + 1000;
  for (const uid of ['kim', 'park', 'boss']) await call('operator', 'reviewRecovery', { applicantUid: uid, approve: true });
  for (const uid of ['kim', 'park', 'boss']) {
    assert.equal((await get(`${S}/members/${uid}`)).isManager, true);
    assert.equal(await get(`schoolApplications/${uid}`), undefined);
    assert.equal(await get(`${S}/recoveryRequests/${uid}`), undefined);
    await call(uid, 'createInvite');
  }
  // 밖에서 신청한 사람을 거절하면 다시 신청할 수 있는 상태로 돌아간다
  await w.enter('lee', HIGH, '이교사');
  await call('boss', 'rejectRecovery', { uid: 'lee' });
  assert.equal((await get('memberships/lee')).status, 'rejected');
  assert.equal(await get(`${S}/members/lee`), undefined);
});
