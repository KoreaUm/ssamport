// 테스트용 학교 두 곳과 사람들. 이름과 자료는 모두 가짜다.
const fs = require('node:fs');
const path = require('node:path');
const firebase = require('firebase/compat/app');
require('firebase/compat/firestore');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const now = () => firebase.firestore.FieldValue.serverTimestamp();

const HIGH = 'schools/M10_1', MIDDLE = 'schools/M10_2', CLOSED = 'schools/M10_3';
const RESEARCH = `${HIGH}/departments/research`, STUDENT = `${HIGH}/departments/student`, OLD = `${HIGH}/departments/old`;

const item = (over = {}) => ({
  title: '업무', memo: '', startDate: '2026-12-01', endDate: '2026-12-02', assigneeUid: '', status: 'planned',
  shared: false, schoolYear: 2026, authorUid: 'member', createdAt: now(), updatedAt: now(), ...over
});
const notice = (over = {}) => ({ title: '공지', body: '내용', endDate: '', authorUid: 'head', createdAt: now(), updatedAt: now(), ...over });
const check = (over = {}) => ({ note: '확인 부탁드려요', authorUid: 'member', createdAt: now(), ...over });

const PEOPLE = {
  head: { depts: { research: 'head', old: 'head' } },
  member: { depts: { research: 'member', old: 'member' } },
  peer: { depts: { research: 'member' } },
  other: { depts: { student: 'head' } },
  leader: { isLeader: true },
  manager: { isManager: true },
  left: { status: 'left', depts: { research: 'head' }, isLeader: true, isManager: true },
  suspended: { depts: { research: 'head' } },
  unverified: { depts: { research: 'head' }, isLeader: true, isManager: true }
};

async function createWorld(name) {
  const rulesFile = process.env.RULES_FILE || path.resolve(__dirname, '../../firebase-firestore.rules');
  const env = await initializeTestEnvironment({
    projectId: `demo-${name}-${process.pid}`,
    firestore: { rules: fs.readFileSync(rulesFile, 'utf8'), host: '127.0.0.1', port: 8085 }
  });
  const seed = async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore(), batch = db.batch();
      const put = (p, data) => batch.set(db.doc(p), data);
      for (const uid of [...Object.keys(PEOPLE), 'middle', 'closed', 'stranger', 'pending']) {
        put(`users/${uid}`, { role: 'user', active: uid !== 'suspended', gradeAccess: false });
      }
      put('users/operator', { role: 'admin', active: true, gradeAccess: true });
      for (const [school, status] of [[HIGH, 'active'], [MIDDLE, 'active'], [CLOSED, 'suspended']]) {
        put(school, { name: '한국학교', status });
        put(`${school}/memberPrivate/member`, { email: 'member@example.test' });
        put(`${school}/joinRequests/pending`, { name: '대기' });
        put(`${school}/invites/i1`, { hash: 'x' });
        put(`${school}/auditLogs/a1`, { action: 'approve' });
        put(`${school}/recoveryRequests/member`, { name: '교사' });
        put(`${school}/sharedEvents/e1`, { title: '공개 행사' });
        for (const d of ['research', 'student', 'old']) {
          const dept = `${school}/departments/${d}`;
          put(dept, { name: d, archived: d === 'old' });
          put(`${dept}/notices/n1`, notice());
          put(`${dept}/items/i1`, item());
          put(`${dept}/items/headItem`, item({ authorUid: 'head' }));
          put(`${dept}/items/assigned`, item({ authorUid: 'head', assigneeUid: 'member' }));
          put(`${dept}/items/orphan`, item({ assigneeUid: 'left' }));
          put(`${dept}/checks/i1`, check());
          put(`${dept}/checks/headItem`, check({ authorUid: 'head' }));
        }
      }
      const person = p => ({ name: '교사', status: 'active', isManager: false, isLeader: false, depts: {}, ...p });
      for (const [uid, p] of Object.entries(PEOPLE)) {
        put(`${HIGH}/members/${uid}`, person(p));
        put(`memberships/${uid}`, { schoolId: 'M10_1' });
      }
      // 다른 학교에서 가장 센 권한을 모두 가진 사람과 정지된 학교의 사람
      const all = person({ isManager: true, isLeader: true, depts: { research: 'head', student: 'head', old: 'head' } });
      put(`${MIDDLE}/members/middle`, all);
      put(`${CLOSED}/members/closed`, all);
      for (const uid of ['member', 'manager', 'operator']) put(`managerMfa/${uid}`, { secret: 'x' });
      put('schoolApplications/app1', { applicantUid: 'stranger' });
      put('schoolCodes/M10_9', { hash: 'x', schoolName: '한국초등학교' });
      await batch.commit();
    });
  };
  const as = uid => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: uid !== 'unverified' })
    : env.unauthenticatedContext()).firestore();
  return { env, seed, as };
}

module.exports = { createWorld, assertFails, assertSucceeds, firebase, now, item, notice, check, HIGH, MIDDLE, CLOSED, RESEARCH, STUDENT, OLD };
