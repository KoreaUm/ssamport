const { test, before, beforeEach, after } = require('node:test');
const W = require('./world.cjs');
const { assertFails: no, assertSucceeds: yes, HIGH, RESEARCH, STUDENT, OLD, item, notice, check, now, firebase } = W;
let w;
before(async () => { w = await W.createWorld('roles'); });
beforeEach(() => w.seed());
after(() => w.env.cleanup());
const edit = (uid, id, patch, dept = RESEARCH) => w.as(uid).doc(`${dept}/items/${id}`).update({ updatedAt: now(), ...patch });
const add = (uid, over, dept = RESEARCH) => w.as(uid).collection(`${dept}/items`).add(item({ authorUid: uid, ...over }));

test('부서원은 자기 부서를 보고, 다른 부서는 공개 일정만 본다', async () => {
  const db = w.as('member');
  for (const c of ['notices', 'items', 'checks']) {
    await yes(db.collection(`${RESEARCH}/${c}`).get());
    await no(db.collection(`${STUDENT}/${c}`).get());
  }
  for (const p of ['notices/n1', 'items/i1', 'checks/i1']) await no(db.doc(`${STUDENT}/${p}`).get());
  for (const c of ['sharedEvents', 'members', 'departments']) await yes(db.collection(`${HIGH}/${c}`).get());
  await no(add('member', {}, STUDENT));
  await no(edit('member', 'i1', { title: 'x' }, STUDENT));
});

test('교장·교감은 모든 부서를 보기만 하고 확인 표시는 볼 수 없다', async () => {
  const db = w.as('leader');
  for (const d of [RESEARCH, STUDENT]) {
    await yes(db.collection(`${d}/notices`).get());
    await yes(db.collection(`${d}/items`).get());
    await no(db.collection(`${d}/checks`).get());
    await no(db.doc(`${d}/checks/i1`).get());
    await no(add('leader', {}, d));
    await no(edit('leader', 'i1', { title: 'x' }, d));
    await no(db.doc(`${d}/items/i1`).delete());
    await no(db.collection(`${d}/notices`).add(notice({ authorUid: 'leader' })));
    await no(db.doc(`${d}/checks/assigned`).set(check({ authorUid: 'leader' })));
    await no(db.doc(`${d}/checks/i1`).delete());
  }
  await no(db.collection(`${HIGH}/memberPrivate`).get());
  await no(db.collection(`${HIGH}/auditLogs`).get());
});

test('학교 관리자는 사람을 관리하지만 부서 내용은 볼 수 없다', async () => {
  const db = w.as('manager');
  for (const c of ['memberPrivate', 'joinRequests', 'auditLogs']) await yes(db.collection(`${HIGH}/${c}`).get());
  await no(db.collection(`${HIGH}/invites`).get());
  for (const c of ['notices', 'items', 'checks']) await no(db.collection(`${RESEARCH}/${c}`).get());
  await no(add('manager'));
});

test('역할·부서·초대·기록은 관리자나 부장도 앱에서 직접 쓸 수 없다', async () => {
  for (const uid of ['member', 'head', 'manager', 'leader']) {
    const db = w.as(uid);
    await no(db.doc(`${HIGH}/members/${uid}`).update({ isManager: true, isLeader: true }));
    await no(db.doc(`${HIGH}/members/${uid}`).update({ 'depts.student': 'head' }));
    await no(db.doc(`${HIGH}/members/new`).set({ status: 'active' }));
    await no(db.doc(HIGH).update({ status: 'active' }));
    await no(db.doc(RESEARCH).update({ name: 'x' }));
    await no(db.doc(`${HIGH}/invites/new`).set({ hash: 'x' }));
    await no(db.doc(`${HIGH}/auditLogs/a1`).delete());
    await no(db.doc(`${HIGH}/sharedEvents/e1`).set({ title: 'x' }));
    await no(db.doc(`memberships/${uid}`).delete());
  }
});

test('이메일은 본인과 관리자만 본다', async () => {
  await yes(w.as('member').doc(`${HIGH}/memberPrivate/member`).get());
  await no(w.as('peer').doc(`${HIGH}/memberPrivate/member`).get());
  await no(w.as('head').collection(`${HIGH}/memberPrivate`).get());
});

test('공지는 그 부서의 부장만 쓴다', async () => {
  await yes(w.as('head').collection(`${RESEARCH}/notices`).add(notice()));
  await yes(w.as('head').doc(`${RESEARCH}/notices/n1`).update({ title: '수정', updatedAt: now() }));
  await yes(w.as('head').doc(`${RESEARCH}/notices/n1`).delete());
  for (const uid of ['member', 'other']) {
    await no(w.as(uid).collection(`${RESEARCH}/notices`).add(notice({ authorUid: uid })));
    await no(w.as(uid).doc(`${RESEARCH}/notices/headItem`).delete());
  }
  await no(w.as('head').collection(`${RESEARCH}/notices`).add(notice({ authorUid: 'member' })));
  await no(w.as('head').collection(`${RESEARCH}/notices`).add(notice({ body: 'x'.repeat(5001) })));
  await no(w.as('head').collection(`${RESEARCH}/notices`).add(notice({ endDate: '내일' })));
  await no(w.as('head').collection(`${RESEARCH}/notices`).add({ ...notice(), pinned: true }));
});

test('계원은 업무를 적고, 자기가 썼거나 맡은 것만 고친다', async () => {
  await yes(add('member', { assigneeUid: 'peer' }));
  await yes(edit('member', 'i1', { title: '수정' }));
  await yes(edit('member', 'assigned', { status: 'done' }));
  await no(edit('member', 'headItem', { status: 'done' }));
  await no(w.as('member').doc(`${RESEARCH}/items/headItem`).delete());
  await yes(w.as('member').doc(`${RESEARCH}/items/i1`).delete());
  await yes(edit('head', 'orphan', { title: '부장이 수정' }));
  await yes(w.as('head').doc(`${RESEARCH}/items/orphan`).delete());
});

test('작성자 위조, 공개 설정, 잘못된 담당자와 값은 거부된다', async () => {
  await no(add('member', { authorUid: 'head' }));
  await no(edit('member', 'i1', { authorUid: 'peer' }));
  await no(edit('member', 'i1', { createdAt: now() }));
  await no(add('member', { createdAt: firebase.firestore.Timestamp.fromMillis(0) }));
  await no(add('member', { shared: true }));
  await no(edit('member', 'i1', { shared: true }));
  await yes(add('head', { shared: true }));
  await yes(edit('head', 'i1', { shared: true }));
  for (const assigneeUid of ['other', 'left', 'middle', 'nobody']) await no(add('member', { assigneeUid }));
  await no(edit('member', 'i1', { assigneeUid: 'other' }));
  await yes(edit('member', 'orphan', { title: '나간 담당자는 그대로 두고 제목만 수정' }));
  for (const bad of [{ title: '' }, { title: 'x'.repeat(101) }, { memo: 'x'.repeat(2001) }, { startDate: '2026-13-01' },
    { startDate: '2026-12-03' }, { status: 'late' }, { shared: 'no' }, { schoolYear: '2026' }, { extra: 1 }]) await no(add('member', bad));
  await no(edit('member', 'i1', { memo: firebase.firestore.FieldValue.delete() }));
});

test('확인 표시는 부서원이 달고, 단 사람이나 부장이 지운다', async () => {
  const ref = (uid, id) => w.as(uid).doc(`${RESEARCH}/checks/${id}`);
  await yes(ref('member', 'assigned').set(check()));
  await no(ref('member', 'orphan').set(check({ authorUid: 'peer' })));
  await no(ref('member', 'no-such-item').set(check()));
  await no(ref('member', 'orphan').set(check({ note: 'x'.repeat(501) })));
  await no(ref('member', 'i1').update({ note: 'x' }));
  await no(ref('peer', 'i1').delete());
  await yes(ref('member', 'i1').delete());
  await no(ref('member', 'headItem').delete());
  await yes(ref('head', 'assigned').delete());
  const db = w.as('member'), batch = db.batch(), fresh = db.collection(`${RESEARCH}/items`).doc();
  batch.set(fresh, item());
  batch.set(db.doc(`${RESEARCH}/checks/${fresh.id}`), check());
  await yes(batch.commit());
});

test('보관된 부서는 읽기만 된다', async () => {
  await yes(w.as('member').collection(`${OLD}/items`).get());
  await no(add('member', {}, OLD));
  await no(edit('head', 'i1', { title: 'x' }, OLD));
  await no(w.as('head').doc(`${OLD}/items/i1`).delete());
  await no(w.as('head').collection(`${OLD}/notices`).add(notice()));
  await no(w.as('head').doc(`${OLD}/notices/n1`).update({ title: 'x', updatedAt: now() }));
  await no(w.as('head').doc(`${OLD}/notices/n1`).delete());
  await no(w.as('member').doc(`${OLD}/checks/assigned`).set(check()));
  await no(w.as('head').doc(`${OLD}/checks/i1`).delete());
});

test('2단계 인증 정보는 본인도 못 읽고, 관리 되찾기 신청은 관리자와 본인만 본다', async () => {
  for (const uid of ['member', 'manager', 'operator']) {
    await no(w.as(uid).doc(`managerMfa/${uid}`).get());
    await no(w.as(uid).doc(`managerMfa/${uid}`).delete());
    await no(w.as(uid).doc(`managerMfa/${uid}`).set({ secret: 'mine' }));
    await no(w.as(uid).collection('managerMfa').get());
    await no(w.as(uid).doc(`${HIGH}/recoveryRequests/${uid}`).set({ name: 'x' }));
  }
  await yes(w.as('manager').collection(`${HIGH}/recoveryRequests`).get());
  await yes(w.as('member').doc(`${HIGH}/recoveryRequests/member`).get());
  await yes(w.as('peer').doc(`${HIGH}/recoveryRequests/peer`).get());
  for (const uid of ['peer', 'head', 'leader']) {
    await no(w.as(uid).doc(`${HIGH}/recoveryRequests/member`).get());
    await no(w.as(uid).collection(`${HIGH}/recoveryRequests`).get());
  }
});
