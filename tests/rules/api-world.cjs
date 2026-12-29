// 서버 함수를 에뮬레이터에 연결해 부르는 공통 준비 코드
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const fs = require('node:fs'), path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { createSchoolApi } = require('../../functions/school.js');
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('에뮬레이터에서만 실행합니다. npm run test:rules');

const HIGH = { eduCode: 'M10', schoolCode: '0000001' }, MIDDLE = { eduCode: 'M10', schoolCode: '0000002' };
const S = 'schools/M10_0000001';

async function createApiWorld(name) {
  const projectId = `demo-${name}-${process.pid}`;
  const db = admin.initializeApp({ projectId }, projectId).firestore();
  const env = await initializeTestEnvironment({ projectId, firestore: {
    rules: fs.readFileSync(process.env.RULES_FILE || path.resolve(__dirname, '../../firebase-firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8085 } });
  const w = { db, env, clock: 0, handle: null };
  w.reset = async () => {
    await env.clearFirestore();
    w.erased = []; w.failDelete = false;
    w.clock = Date.now();
    w.handle = createSchoolApi({ db, FieldValue: admin.firestore.FieldValue, Timestamp: admin.firestore.Timestamp, now: () => w.clock,
      deleteAuthUser: async uid => { if (w.failDelete) throw new Error('끊김'); w.erased.push(uid); },
      lookupSchool: async (e, s) => ({ '0000001': { name: '한국고등학교', address: '주소', phone: '043-000-0000' }, '0000002': { name: '한국중학교', address: '', phone: '' } })[s] || null });
    for (const uid of ['boss', 'kim', 'lee', 'park', 'mid', 'operator', 'blocked']) {
      await db.doc(`users/${uid}`).set({ role: uid === 'operator' ? 'admin' : 'user', active: uid !== 'blocked' });
    }
  };
  w.close = async () => { await env.cleanup(); await Promise.all(admin.apps.map(a => a.delete())); };
  w.sec = () => Math.floor(w.clock / 1000);
  w.call = (uid, action, body = {}, token = {}) =>
    w.handle({ uid, email: `${uid}@example.test`, email_verified: true, auth_time: w.sec(), ...token }, { action, ...body });
  w.raw = w.call;
  w.get = async p => (await db.doc(p).get()).data();
  w.as = uid => env.authenticatedContext(uid, { email_verified: true }).firestore();
  w.open = async (uid, school = HIGH) => {
    await w.enter(uid, school, '김교사');
  };
  // 운영자가 학교 코드를 발급하고 선생님이 넣는다. 이미 열린 학교면 되찾기 신청이 된다.
  w.enter = async (uid, school, name) => w.call(uid, 'requestJoin', { code: (await w.call('operator', 'issueSchoolCode', school)).code, name });
  w.join = async (uid, manager = 'boss', deptId) => {
    const { code } = await w.call(manager, 'createInvite');
    await w.call(uid, 'requestJoin', { code, name: '이교사' });
    await w.call(manager, 'reviewJoin', { uid, approve: true, deptId });
  };
  return w;
}
const rejects = (promise, code) => assert.rejects(promise, e => { assert.equal(e.code, code, e.message); return true; });
module.exports = { createApiWorld, rejects, assertFails, assertSucceeds, HIGH, MIDDLE, S };
