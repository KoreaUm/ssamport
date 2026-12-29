const { test, before, beforeEach, after } = require('node:test');
const W = require('./world.cjs');
const { assertFails: no, assertSucceeds: yes, HIGH, CLOSED, RESEARCH, item, notice, check } = W;
let w;
before(async () => { w = await W.createWorld('isolation'); });
beforeEach(() => w.seed());
after(() => w.env.cleanup());

const DOCS = s => [s, `${s}/members/member`, `${s}/memberPrivate/member`, `${s}/joinRequests/pending`, `${s}/invites/i1`,
  `${s}/auditLogs/a1`, `${s}/recoveryRequests/member`, `${s}/sharedEvents/e1`, `${s}/departments/research`, `${s}/departments/research/notices/n1`,
  `${s}/departments/research/items/i1`, `${s}/departments/research/checks/i1`];
const LISTS = s => ['members', 'memberPrivate', 'joinRequests', 'invites', 'auditLogs', 'recoveryRequests', 'sharedEvents', 'departments',
  'departments/research/notices', 'departments/research/items', 'departments/research/checks'].map(c => `${s}/${c}`);

async function lockedOut(uid, school) {
  const db = w.as(uid), dept = `${school}/departments/research`;
  for (const p of DOCS(school)) {
    await no(db.doc(p).get());
    await no(db.doc(p).delete());
    await no(db.doc(p).set({ name: 'x' }));
  }
  for (const p of LISTS(school)) await no(db.collection(p).get());
  await no(db.collection(`${dept}/items`).add(item({ authorUid: uid })));
  await no(db.collection(`${dept}/notices`).add(notice({ authorUid: uid })));
  await no(db.doc(`${dept}/checks/assigned`).set(check({ authorUid: uid })));
}

for (const [label, uid, school] of [
  ['다른 학교의 관리자 겸 교감 겸 부장', 'middle', HIGH], ['소속 없는 가입자', 'stranger', HIGH],
  ['이메일 미인증', 'unverified', HIGH], ['소속 해제된 사람', 'left', HIGH], ['사용 중지된 계정', 'suspended', HIGH],
  ['정지된 학교의 소속 교사', 'closed', CLOSED], ['비로그인', null, HIGH]
]) test(`${label}: 읽기·목록·쓰기 전부 거부`, () => lockedOut(uid, school));

test('승인 대기자는 자기 신청만 볼 수 있다', async () => {
  const db = w.as('pending');
  await yes(db.doc(`${HIGH}/joinRequests/pending`).get());
  await no(db.collection(`${HIGH}/joinRequests`).get());
  await no(db.doc(HIGH).get());
  await no(db.doc(`${HIGH}/members/pending`).set({ status: 'active', isManager: true, isLeader: true, depts: { research: 'head' } }));
  await no(db.collection(`${RESEARCH}/items`).get());
});

test('학교를 가로지르는 조회는 소속 교사도 할 수 없다', async () => {
  for (const uid of ['member', 'leader', 'manager', 'operator', 'middle']) {
    for (const g of ['items', 'notices', 'checks', 'members', 'memberPrivate']) await no(w.as(uid).collectionGroup(g).get());
  }
  await no(w.as('member').collection('schools').get());
});

test('개인 설정의 학교 코드를 바꿔도 권한이 생기지 않는다', async () => {
  const db = w.as('middle');
  await yes(db.doc('users/middle/settings/app').set({ school_code: '1', edu_office_code: 'M10' }));
  await no(db.doc('memberships/middle').set({ schoolId: 'M10_1' }));
  await no(db.doc('users/middle').update({ role: 'admin' }));
  await no(db.collection(`${RESEARCH}/items`).get());
});

test('앱 운영자는 학교 이름, 학교 코드 목록, 되찾기 신청만 보고 부서 내용은 볼 수 없다', async () => {
  const db = w.as('operator');
  await yes(db.doc(HIGH).get());
  await yes(db.doc('schoolApplications/app1').get());
  await yes(db.collection('schoolCodes').get());
  await no(db.doc('schoolCodes/M10_9').set({ hash: 'x' }));
  for (const uid of ['manager', 'stranger', 'member']) await no(w.as(uid).doc('schoolCodes/M10_9').get());
  for (const p of DOCS(HIGH).slice(1)) await no(db.doc(p).get());
  for (const p of LISTS(HIGH)) await no(db.collection(p).get());
  await no(db.doc(HIGH).update({ status: 'suspended' }));
  await no(db.doc(`${HIGH}/members/operator`).set({ status: 'active', depts: { research: 'head' } }));
});

test('소속을 해제하면 바로 다음 요청부터 거부된다', async () => {
  const db = w.as('member');
  await yes(db.doc(`${RESEARCH}/items/i1`).get());
  await w.env.withSecurityRulesDisabled(c => c.firestore().doc(`${HIGH}/members/member`).update({ status: 'left' }));
  await no(db.doc(`${RESEARCH}/items/i1`).get({ source: 'server' }));
  await no(db.doc(`${RESEARCH}/items/i1`).update({ title: 'x', updatedAt: W.now() }));
});
