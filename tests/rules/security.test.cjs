// 관리자 2단계 인증과 관리 되찾기. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { codeAt, base32, matchStep } = require('../../functions/mfa.js');
const { createApiWorld, rejects, assertFails, HIGH, S } = require('./api-world.cjs');
let w, db;
const call = (...a) => w.call(...a), raw = (...a) => w.raw(...a), get = p => w.get(p);
before(async () => { w = await createApiWorld('security'); db = w.db; });
beforeEach(() => w.reset());
after(() => w.close());
const DAY = 24 * 3600 * 1000;
const wrong = uid => { const now = [-1, 0, 1].map(o => w.code(uid, o)); return ['000000', '111111', '222222', '333333'].find(c => !now.includes(c)); };

test('인증 번호 계산이 공개 표준(RFC 6238)의 예시와 같다', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  for (const [time, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
    assert.equal(codeAt(secret, Math.floor(time / 30)), code);
    assert.equal(matchStep(secret, code, time * 1000), Math.floor(time / 30));
    assert.equal(matchStep(secret, code, time * 1000, Math.floor(time / 30)), 0);
    assert.equal(matchStep(secret, code, (time + 90) * 1000), 0);
  }
});

test('비밀번호만으로는 어떤 관리 작업도 할 수 없다', async () => {
  await w.open('boss'); await w.join('kim');
  await call('boss', 'saveDepartment', { name: '연구부', kind: 'dept' });
  const deptId = (await db.collection(`${S}/departments`).get()).docs[0].id;
  const jobs = [['createInvite'], ['revokeInvite'], ['reviewJoin', { uid: 'kim', approve: true }], ['setManager', { uid: 'kim', isManager: true }], ['setLeader', { uid: 'kim', isLeader: true }],
    ['saveDepartment', { name: '새부서', kind: 'dept' }], ['archiveDepartment', { deptId, archived: true }], ['setDeptMember', { deptId, uid: 'kim', role: 'head' }],
    ['removeMember', { uid: 'kim' }], ['resetMfa', { uid: 'kim' }], ['rejectRecovery', { uid: 'kim' }], ['mfaBegin']];
  for (const [action, body] of jobs) for (const mfaToken of [undefined, '', 'x', w.tokens.operator]) await rejects(raw('boss', action, { ...body, mfaToken }), 'mfa-required');
  for (const [action, body] of [['reviewSchool', { applicantUid: 'lee', approve: true }], ['setSchoolStatus', { schoolId: 'M10_0000001', active: false }]]) {
    for (const mfaToken of [undefined, w.tokens.boss]) await rejects(raw('operator', action, { ...body, mfaToken }), 'mfa-required');
  }
  // 30분이 지나면 다시 확인한다
  w.clock += 31 * 60 * 1000;
  await rejects(raw('boss', 'createInvite', { mfaToken: w.tokens.boss }), 'mfa-required');
  assert.equal((await get(`${S}/members/kim`)).isManager, false);
  // 관리자가 아닌 부장은 자기 부서 계원을 지금처럼 넣고 뺀다
  await call('boss', 'setDeptMember', { deptId, uid: 'kim', role: 'head' });
  await raw('kim', 'setDeptMember', { deptId, uid: 'boss', role: 'member' });
  // 설정은 관리자와 운영자만 한다
  for (const uid of ['kim', 'park']) await rejects(raw(uid, 'mfaBegin'), 'permission-denied');
});

test('처음 관리자가 되면 설정부터 해야 하고, 비밀 값은 그대로 남지 않는다', async () => {
  await w.open('boss'); await w.join('kim');
  await call('boss', 'setManager', { uid: 'kim', isManager: true });
  await rejects(raw('kim', 'createInvite'), 'mfa-setup-required');
  await rejects(raw('kim', 'mfaConfirm', { code: '123456' }), 'mfa-expired');
  await rejects(raw('kim', 'mfaBegin', {}, { auth_time: w.sec() - 31 * 60 }), 'reauth-required');
  const { secret, uri } = await raw('kim', 'mfaBegin');
  assert.match(uri, new RegExp(`^otpauth://totp/Ssamport:kim%40example\\.test\\?secret=${secret}&issuer=Ssamport$`));
  w.secrets.kim = secret;
  await rejects(raw('kim', 'mfaConfirm', { code: wrong('kim') }), 'invalid-code');
  await rejects(raw('kim', 'createInvite'), 'mfa-setup-required');
  w.clock += 16 * 60 * 1000;
  await rejects(raw('kim', 'mfaConfirm', { code: w.code('kim') }), 'mfa-expired');
  await w.enroll('kim');
  await raw('kim', 'createInvite', { mfaToken: w.tokens.kim });
  const saved = JSON.stringify(await get('managerMfa/kim'));
  for (const hidden of [w.tokens.kim, ...w.recovery.kim, ...w.recovery.kim.map(c => c.replace('-', ''))]) assert(!saved.includes(hidden));
});

test('번호는 한 번만 쓸 수 있고, 계속 틀리면 점점 오래 잠긴다', async () => {
  await w.open('boss'); await call('boss', 'createInvite');
  await rejects(raw('boss', 'mfaVerify', { code: w.code('boss') }), 'invalid-code'); // 설정할 때 쓴 번호
  w.clock += 60000;
  const code = w.code('boss');
  const both = await Promise.allSettled([1, 2].map(() => raw('boss', 'mfaVerify', { code })));
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
  w.clock += 60000;
  await raw('boss', 'mfaVerify', { code: w.code('boss') }); // 맞히면 틀린 횟수가 0으로 돌아간다
  w.clock += 60000;
  for (let i = 0; i < 5; i++) await rejects(raw('boss', 'mfaVerify', { code: wrong('boss') }), 'invalid-code');
  await rejects(raw('boss', 'mfaVerify', { code: w.code('boss') }), 'too-many-requests');
  let before = 0;
  for (let i = 0; i < 9; i++) {
    const wait = (await get('managerMfa/boss')).lockedUntil - w.clock;
    assert(wait <= DAY && (wait > before || wait === DAY), `잠긴 시간 ${wait}`);
    before = wait; w.clock += wait;
    await rejects(raw('boss', 'mfaVerify', { code: wrong('boss') }), 'invalid-code');
  }
  assert.equal(before, DAY);
  // 복구 코드는 잠겨 있어도 쓸 수 있지만 한 번뿐이다
  const recovery = w.recovery.boss[0].toLowerCase();
  const ok = await raw('boss', 'mfaVerify', { code: recovery });
  assert.equal(ok.recoveryLeft, 7);
  await raw('boss', 'createInvite', { mfaToken: ok.mfaToken });
  await rejects(raw('boss', 'mfaVerify', { code: recovery }), 'invalid-code');
});

test('휴대폰을 바꾸면 이전 휴대폰과 이전 복구 코드는 쓸 수 없다', async () => {
  await w.open('boss'); await call('boss', 'createInvite');
  const old = { secret: w.secrets.boss, recovery: w.recovery.boss[0], token: w.tokens.boss };
  await w.enroll('boss');
  assert.notEqual(w.secrets.boss, old.secret);
  w.clock += 60000;
  await rejects(raw('boss', 'mfaVerify', { code: codeAt(old.secret, Math.floor(w.clock / 30000)) }), 'invalid-code');
  await rejects(raw('boss', 'mfaVerify', { code: old.recovery }), 'invalid-code');
  await rejects(raw('boss', 'createInvite', { mfaToken: old.token }), 'mfa-required');
});

test('다른 관리자만 초기화할 수 있고, 운영자의 2단계 인증은 학교에서 못 건드린다', async () => {
  await w.open('boss'); await w.join('kim'); await w.join('operator');
  await rejects(call('boss', 'resetMfa', { uid: 'kim' }), 'invalid-argument');
  for (const uid of ['kim', 'operator']) await call('boss', 'setManager', { uid, isManager: true });
  await w.enroll('kim');
  await rejects(call('kim', 'resetMfa', { uid: 'kim' }), 'invalid-argument');
  await rejects(call('boss', 'resetMfa', { uid: 'operator' }), 'permission-denied');
  await rejects(call('boss', 'resetMfa', { uid: 'park' }), 'not-found');
  assert((await get('managerMfa/operator')).secret);
  await call('boss', 'resetMfa', { uid: 'kim' });
  await rejects(raw('kim', 'createInvite', { mfaToken: w.tokens.kim }), 'mfa-setup-required');
});

test('관리 되찾기: 사흘을 기다리고, 그동안 지금 관리자가 거절할 수 있다', async () => {
  await w.open('boss'); await w.join('kim');
  await rejects(call('park', 'requestRecovery'), 'permission-denied');
  await call('kim', 'requestRecovery', { position: '교무부장' });
  await rejects(call('kim', 'requestRecovery'), 'already-exists');
  const app = await get('schoolApplications/kim');
  assert.deepEqual([app.kind, app.schoolPhone, app.applicantName], ['recover', '043-000-0000', '이교사']);
  await rejects(call('operator', 'reviewSchool', { applicantUid: 'kim', approve: true }), 'too-early');
  await rejects(call('kim', 'rejectRecovery', { uid: 'kim' }), 'permission-denied');
  await call('boss', 'rejectRecovery', { uid: 'kim' });
  w.clock += 4 * DAY;
  await rejects(call('operator', 'reviewSchool', { applicantUid: 'kim', approve: true }), 'not-found');
  assert.deepEqual([(await get('memberships/kim')).status, (await get(`${S}/members/kim`)).isManager], ['active', false]);
  // 취소하거나 학교를 떠나도 신청이 남지 않는다
  await call('kim', 'requestRecovery'); await call('kim', 'cancelRecovery');
  assert.equal(await get('schoolApplications/kim'), undefined);
  await call('kim', 'requestRecovery'); await call('boss', 'removeMember', { uid: 'kim' });
  assert.equal(await get('schoolApplications/kim'), undefined); assert.equal(await get(`${S}/recoveryRequests/kim`), undefined);
});

test('관리 되찾기 승인: 소속된 선생님, 밖에 있는 선생님, 휴대폰을 잃은 관리자', async () => {
  await w.open('boss'); await w.join('kim');
  await call('boss', 'createInvite');
  await call('kim', 'requestRecovery');
  await call('boss', 'requestRecovery');
  await rejects(call('park', 'applySchool', { ...HIGH, name: '박교사' }), 'school-exists');
  await call('park', 'applySchool', { ...HIGH, name: '박교사', recover: true });
  await assertFails(w.as('park').doc(S).get());
  await call('lee', 'applySchool', { ...HIGH, name: '이교사', recover: true });
  await call('lee', 'cancelRequest');
  assert.equal(await get(`${S}/recoveryRequests/lee`), undefined);
  await rejects(call('operator', 'reviewSchool', { applicantUid: 'park', approve: true }), 'too-early');
  w.clock += 3 * DAY + 1000;
  for (const uid of ['kim', 'park', 'boss']) await call('operator', 'reviewSchool', { applicantUid: uid, approve: true });
  for (const uid of ['kim', 'park', 'boss']) {
    assert.equal((await get(`${S}/members/${uid}`)).isManager, true);
    assert.equal(await get(`schoolApplications/${uid}`), undefined);
    assert.equal(await get(`${S}/recoveryRequests/${uid}`), undefined);
    await rejects(raw(uid, 'createInvite', { mfaToken: w.tokens[uid] }), 'mfa-setup-required');
    await call(uid, 'createInvite');
  }
  // 밖에서 신청한 사람을 거절하면 다시 신청할 수 있는 상태로 돌아간다
  await call('lee', 'applySchool', { ...HIGH, name: '이교사', recover: true });
  await call('boss', 'rejectRecovery', { uid: 'lee' });
  assert.equal((await get('memberships/lee')).status, 'rejected');
  assert.equal(await get(`${S}/members/lee`), undefined);
});
