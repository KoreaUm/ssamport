// 학교 네트워크의 소속 관리 (docs/school-network-design.md).
// 소속과 역할은 여기서만 바꾼다. 앱이 보낸 값은 믿지 않고 항상 서버 문서로 권한을 확인한다.
const crypto = require('crypto');
const { newSecret, matchStep } = require('./mfa');

const REAUTH_MS = 30 * 60 * 1000;
const INVITE_MS = 7 * 24 * 60 * 60 * 1000;
const TRY_WINDOW_MS = 60 * 60 * 1000;
const TRY_LIMIT = 10;
const MFA_SESSION_MS = 30 * 60 * 1000;
const MFA_SETUP_MS = 15 * 60 * 1000;
const MFA_FREE_TRIES = 5; // 이만큼 틀리면 잠그고, 더 틀릴 때마다 잠그는 시간을 두 배로 늘린다
const DELETE_REAUTH_MS = 5 * 60 * 1000; // 계정 삭제는 방금 비밀번호를 입력한 사람만 할 수 있다
const TOMBSTONE_MS = 24 * 60 * 60 * 1000;
const GONE = '탈퇴한 선생님';
const RECOVER_WAIT_MS = 3 * 24 * 60 * 60 * 1000; // 지금 관리자가 알아차리고 거절할 시간
const DEPT_KINDS = ['dept', 'grade', 'tf']; // 부서, 학년 교무실, 임시 모임
const DEPT_LIMIT = 80;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 I, O, 0, 1 제외 (32자)

class SchoolError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const fail = (code, message, status) => { throw new SchoolError(code, message, status); };
const denied = (message = '권한이 없습니다.') => fail('permission-denied', message, 403);

function cleanText(value, label, min, max) {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (text.length < min || text.length > max) fail('invalid-argument', `${label}을(를) ${min ? `${min}~` : ''}${max}자로 입력해 주세요.`);
  return text;
}
function cleanId(value, label) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) fail('invalid-argument', `${label} 정보가 올바르지 않습니다.`);
  return id;
}
const normalizeCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashCode = code => crypto.createHash('sha256').update(code).digest('hex');
function newCode() {
  return Array.from(crypto.randomBytes(10), b => CODE_CHARS[b % 32]).join('');
}

// 학교 이름과 대표번호는 신청자가 적은 값이 아니라 NEIS 공개 정보에서 가져온다.
async function lookupNeis(eduCode, schoolCode) {
  const url = `https://open.neis.go.kr/hub/schoolInfo?Type=json&pIndex=1&pSize=2&ATPT_OFCDC_SC_CODE=${eduCode}&SD_SCHUL_CODE=${schoolCode}`;
  let json;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    json = await res.json();
  } catch (_) {
    fail('unavailable', '학교 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503);
  }
  const row = json && json.schoolInfo && json.schoolInfo[1] && json.schoolInfo[1].row && json.schoolInfo[1].row[0];
  if (!row) return null;
  return { name: String(row.SCHUL_NM || ''), address: String(row.ORG_RDNMA || ''), phone: String(row.ORG_TELNO || '') };
}

function createSchoolApi({ db, FieldValue, Timestamp, deleteAuthUser, lookupSchool = lookupNeis, now = Date.now }) {
  const stamp = () => FieldValue.serverTimestamp();
  const membershipRef = uid => db.collection('memberships').doc(uid);
  const applicationRef = uid => db.collection('schoolApplications').doc(uid);
  const schoolRef = id => db.collection('schools').doc(id);
  const memberRef = (id, uid) => schoolRef(id).collection('members').doc(uid);
  const privateRef = (id, uid) => schoolRef(id).collection('memberPrivate').doc(uid);
  const requestRef = (id, uid) => schoolRef(id).collection('joinRequests').doc(uid);
  const deptRef = (id, deptId) => schoolRef(id).collection('departments').doc(deptId);
  const inviteRef = id => schoolRef(id).collection('invites').doc('current');
  const codeRef = hash => db.collection('inviteCodes').doc(hash);
  const mfaRef = uid => db.collection('managerMfa').doc(uid);
  const recoverRef = (id, uid) => schoolRef(id).collection('recoveryRequests').doc(uid);

  function audit(tx, schoolId, action, actor, target) {
    tx.set(schoolRef(schoolId).collection('auditLogs').doc(), {
      action, actorUid: actor.uid, actorName: actor.name || '', targetUid: (target && target.uid) || '',
      targetName: (target && target.name) || '', at: stamp()
    });
  }

  function requireVerified(me) {
    if (!me.emailVerified) fail('email-unverified', '이메일 인증을 먼저 마쳐 주세요.', 403);
  }
  function requireRecentLogin(me) {
    if (now() - me.authTime * 1000 > REAUTH_MS) fail('reauth-required', '본인 확인을 위해 비밀번호를 다시 입력해 주세요.', 403);
  }
  // 비밀번호를 훔친 사람도 관리 작업은 못 하도록, 인증 앱 번호를 확인한 화면에서 온 요청만 받는다.
  async function requireMfa(tx, me) {
    const mfa = (await tx.get(mfaRef(me.uid))).data();
    if (!mfa || !mfa.secret) fail('mfa-setup-required', '학교를 관리하려면 2단계 인증을 먼저 설정해 주세요.', 403);
    if (!mfa.session || mfa.session.expires <= now() || !me.mfaToken || hashCode(me.mfaToken) !== mfa.session.hash) {
      fail('mfa-required', '인증 앱의 번호를 입력해 주세요.', 403);
    }
  }
  function newSession() {
    const token = crypto.randomBytes(32).toString('hex');
    return { token, saved: { hash: hashCode(token), expires: now() + MFA_SESSION_MS } };
  }
  async function requireOperator(tx, me) {
    if (me.role !== 'admin') denied('쌤포트 운영자만 사용할 수 있습니다.');
    requireRecentLogin(me);
    await requireMfa(tx, me);
  }
  // 2단계 인증을 설정할 수 있는 사람: 학교 관리자와 쌤포트 운영자. 학교 관리자면 소속 정보를 돌려준다.
  async function requireMfaUser(tx, me) {
    requireRecentLogin(me);
    if (me.role === 'admin') return null;
    const context = await requireMember(tx, me);
    if (context.member.isManager !== true) denied('학교 관리자만 사용할 수 있습니다.');
    return context;
  }
  // 트랜잭션 안에서 호출해, 확인과 변경 사이에 권한이 바뀌는 틈을 없앤다.
  async function requireMember(tx, me) {
    requireVerified(me);
    requireRecentLogin(me);
    const membership = (await tx.get(membershipRef(me.uid))).data();
    if (!membership || membership.status !== 'active') denied('학교에 소속된 선생님만 사용할 수 있습니다.');
    const schoolId = membership.schoolId;
    const [school, member] = await Promise.all([tx.get(schoolRef(schoolId)), tx.get(memberRef(schoolId, me.uid))]);
    if (!school.exists || school.data().status !== 'active') denied('지금은 사용할 수 없는 학교입니다.');
    if (!member.exists || member.data().status !== 'active') denied('학교에 소속된 선생님만 사용할 수 있습니다.');
    return { schoolId, school: school.data(), member: member.data(), actor: { uid: me.uid, name: member.data().name } };
  }
  async function requireManager(tx, me) {
    const context = await requireMember(tx, me);
    if (context.member.isManager !== true) denied('학교 관리자만 사용할 수 있습니다.');
    await requireMfa(tx, me);
    return context;
  }
  async function requireTarget(tx, schoolId, uid) {
    const target = (await tx.get(memberRef(schoolId, uid))).data();
    if (!target || target.status !== 'active') fail('not-found', '우리 학교 선생님이 아닙니다.', 404);
    return target;
  }
  async function requireOpenDept(tx, schoolId, deptId) {
    const dept = (await tx.get(deptRef(schoolId, deptId))).data();
    if (!dept) fail('not-found', '부서를 찾지 못했습니다.', 404);
    if (dept.archived) fail('dept-archived', '보관한 부서입니다. 먼저 다시 열어 주세요.', 409);
    return dept;
  }
  async function requireFree(tx, uid) {
    const current = (await tx.get(membershipRef(uid))).data();
    if (current && current.status !== 'rejected') {
      fail('already-exists', current.status === 'active' ? '이미 소속된 학교가 있습니다. 먼저 학교에서 나가 주세요.' : '이미 신청한 내용이 있습니다. 먼저 취소해 주세요.', 409);
    }
  }
  async function requireOtherManager(tx, schoolId, uid) {
    const managers = await tx.get(schoolRef(schoolId).collection('members').where('isManager', '==', true).where('status', '==', 'active'));
    if (!managers.docs.some(d => d.id !== uid)) fail('last-manager', '마지막 관리자입니다. 다른 선생님을 먼저 관리자로 지정해 주세요.', 409);
  }
  function newMember(tx, schoolId, uid, name, email, isManager, depts = {}) {
    tx.set(memberRef(schoolId, uid), { name, status: 'active', isManager, isLeader: false, depts, joinedAt: stamp() });
    tx.set(privateRef(schoolId, uid), { email });
  }
  function endMember(tx, schoolId, uid) {
    tx.update(memberRef(schoolId, uid), { status: 'left', isManager: false, isLeader: false, depts: {}, leftAt: stamp() });
    tx.delete(privateRef(schoolId, uid));
    tx.delete(membershipRef(uid));
    closeRecovery(tx, schoolId, uid);
  }
  function closeRecovery(tx, schoolId, uid) {
    tx.delete(applicationRef(uid));
    tx.delete(recoverRef(schoolId, uid));
  }
  // 관리할 사람이 없어진 학교를 되찾는 신청. 지금 관리자에게도 보이고, 사흘이 지나야 운영자가 승인할 수 있다.
  function openRecovery(tx, me, { schoolId, schoolName, info, name, position }) {
    const availableAt = Timestamp.fromMillis(now() + RECOVER_WAIT_MS);
    tx.set(applicationRef(me.uid), {
      kind: 'recover', applicantUid: me.uid, applicantName: name, applicantEmail: me.email, position, schoolId,
      schoolName, schoolAddress: info.address, schoolPhone: info.phone, availableAt, createdAt: stamp()
    });
    tx.set(recoverRef(schoolId, me.uid), { name, position, availableAt, createdAt: stamp() });
    audit(tx, schoolId, 'recover-request', { uid: me.uid, name });
  }

  // ── 계정 완전 삭제 ──
  // 여러 문서를 나누어 지우므로, 중간에 끊겨도 다시 부르면 남은 것부터 이어서 지운다.
  async function writeAll(docs, apply) {
    for (let i = 0; i < docs.length; i += 400) {
      const batch = db.batch();
      docs.slice(i, i + 400).forEach(doc => apply(batch, doc.ref));
      await batch.commit();
    }
  }
  const auditsOf = (field, uid) => db.collectionGroup('auditLogs').where(field, '==', uid);

  async function eraseAccount(uid, check) {
    const userRef = db.collection('users').doc(uid);
    // 색인이 없어 이름을 찾지 못하는 상태라면, 아무것도 지우기 전에 여기서 멈춘다.
    await Promise.all(['actorUid', 'targetUid'].map(field => auditsOf(field, uid).limit(1).get()));

    const email = await db.runTransaction(async tx => {
      await check(tx);
      const [user, membership] = (await Promise.all([tx.get(userRef), tx.get(membershipRef(uid))])).map(d => d.data());
      if (!user) fail('not-found', '이미 삭제된 계정입니다.', 404);
      if (user.role === 'admin') denied('쌤포트 운영자 계정은 삭제할 수 없습니다. 먼저 운영자 권한을 해제해 주세요.');
      const schoolId = membership && membership.schoolId;
      let member = null, invite = null;
      if (membership && membership.status === 'active') {
        member = (await tx.get(memberRef(schoolId, uid))).data();
        const active = (await tx.get(schoolRef(schoolId).collection('members').where('status', '==', 'active'))).docs.filter(d => d.id !== uid);
        if (member && member.isManager && active.length && !active.some(d => d.data().isManager === true)) {
          fail('last-manager', '학교의 마지막 관리자입니다. 다른 선생님을 먼저 관리자로 지정해 주세요.', 409);
        }
        if (!active.length) invite = (await tx.get(inviteRef(schoolId))).data(); // 혼자 있던 학교라면 초대 코드도 막는다
      }
      if (member && member.status === 'active') {
        endMember(tx, schoolId, uid);
        audit(tx, schoolId, 'member-leave', { uid, name: GONE }, { uid, name: GONE });
      } else if (membership) {
        closeRecovery(tx, schoolId, uid);
        tx.delete(requestRef(schoolId, uid));
        tx.delete(membershipRef(uid));
      }
      if (invite) { tx.delete(codeRef(invite.hash)); tx.delete(inviteRef(schoolId)); }
      tx.delete(applicationRef(uid));
      // 로그인 정보는 지운 뒤에도 최대 한 시간 유효하다. 그동안 열려 있던 앱이 자료를 되살리지 못하게 막는 표시다.
      tx.set(db.collection('deletedAccounts').doc(uid), { at: Timestamp.fromMillis(now()) });
      tx.update(userRef, { active: false, approved: false, deleted: true });
      return String(user.email || '');
    });

    const [acted, targeted] = await Promise.all(['actorUid', 'targetUid'].map(async field => (await auditsOf(field, uid).get()).docs));
    await writeAll(acted, (batch, ref) => batch.update(ref, { actorName: GONE }));
    await writeAll(targeted, (batch, ref) => batch.update(ref, { targetName: GONE }));
    // 예전에 나온 학교에도 이름이 남아 있다. 가입할 때마다 관리 기록이 남으므로 그 기록으로 학교를 찾는다.
    for (const schoolId of new Set([...acted, ...targeted].map(d => d.ref.parent.parent.id))) {
      const member = await memberRef(schoolId, uid).get();
      if (member.exists) await member.ref.update({ name: GONE });
      await privateRef(schoolId, uid).delete();
    }

    const book = db.collection('gradeBooks').doc('default');
    const [feedback, links, old] = await Promise.all([
      db.collection('feedback').where('userId', '==', uid).get(),
      email ? book.collection('quickLinks').where('updatedBy', '==', email).get() : { docs: [] },
      db.collection('deletedAccounts').where('at', '<', Timestamp.fromMillis(now() - TOMBSTONE_MS)).get()
    ]);
    await writeAll(feedback.docs, (batch, ref) => batch.delete(ref));
    await writeAll(links.docs, (batch, ref) => batch.update(ref, { updatedBy: '' }));
    await writeAll(old.docs, (batch, ref) => batch.delete(ref));
    await Promise.all([book.collection('sessions').doc(uid), mfaRef(uid), db.collection('joinAttempts').doc(uid)].map(ref => ref.delete()));
    for (const collection of await userRef.listCollections()) await db.recursiveDelete(collection);
    await deleteAuthUser(uid);
    await userRef.delete(); // 맨 마지막에 지워야, 중간에 실패해도 운영자 화면에서 다시 지울 수 있다
    return {};
  }

  const actions = {
    async deleteAccount(me) {
      return eraseAccount(me.uid, async () => {
        if (now() - me.authTime * 1000 > DELETE_REAUTH_MS) fail('reauth-required', '본인 확인을 위해 비밀번호를 다시 입력해 주세요.', 403);
      });
    },

    // 이용자가 연락처로 삭제를 요청했을 때 운영자가 대신 지운다.
    async deleteUser(me, body) {
      const uid = cleanId(body.uid, '사용자');
      return eraseAccount(uid, tx => requireOperator(tx, me));
    },

    async applySchool(me, body) {
      requireVerified(me);
      const eduCode = String(body.eduCode || ''), schoolCode = String(body.schoolCode || '');
      if (!/^[A-Z][0-9]{2}$/.test(eduCode) || !/^[0-9]{7}$/.test(schoolCode)) fail('invalid-argument', '학교를 검색해서 선택해 주세요.');
      const name = cleanText(body.name, '이름', 2, 20), position = cleanText(body.position, '맡은 일', 0, 30);
      const schoolId = `${eduCode}_${schoolCode}`;
      const info = await lookupSchool(eduCode, schoolCode);
      if (!info || !info.name) fail('not-found', 'NEIS에서 학교를 찾지 못했습니다.', 404);
      return db.runTransaction(async tx => {
        await requireFree(tx, me.uid);
        const school = (await tx.get(schoolRef(schoolId))).data();
        if (school && body.recover !== true) fail('school-exists', '이미 열려 있는 학교입니다. 학교 관리자에게 초대 코드를 받아 주세요.', 409);
        if (school) openRecovery(tx, me, { schoolId, schoolName: school.name, info, name, position });
        else tx.set(applicationRef(me.uid), {
          kind: 'open', applicantUid: me.uid, applicantName: name, applicantEmail: me.email, position, schoolId,
          schoolName: info.name, schoolAddress: info.address, schoolPhone: info.phone, createdAt: stamp()
        });
        tx.set(membershipRef(me.uid), { status: 'applying', schoolId, schoolName: info.name, updatedAt: stamp() });
        return { schoolName: info.name };
      });
    },

    // 이미 소속된 선생님이 학교 관리를 되찾겠다고 신청한다.
    async requestRecovery(me, body) {
      const position = cleanText(body.position, '맡은 일', 0, 30);
      const current = (await membershipRef(me.uid).get()).data();
      if (!current || current.status !== 'active') denied('학교에 소속된 선생님만 사용할 수 있습니다.');
      const info = await lookupSchool(...current.schoolId.split('_'));
      if (!info || !info.name) fail('not-found', 'NEIS에서 학교를 찾지 못했습니다.', 404);
      return db.runTransaction(async tx => {
        const { schoolId, school, actor } = await requireMember(tx, me);
        if (schoolId !== current.schoolId) fail('aborted', '소속 학교가 바뀌었습니다. 다시 시도해 주세요.', 409);
        if ((await tx.get(applicationRef(me.uid))).exists) fail('already-exists', '이미 신청했습니다.', 409);
        openRecovery(tx, me, { schoolId, schoolName: school.name, info, name: actor.name, position });
        return {};
      });
    },

    async cancelRecovery(me) {
      return db.runTransaction(async tx => {
        const app = (await tx.get(applicationRef(me.uid))).data(), current = (await tx.get(membershipRef(me.uid))).data();
        if (!app || app.kind !== 'recover' || !current || current.status !== 'active') fail('not-found', '취소할 신청이 없습니다.', 404);
        closeRecovery(tx, app.schoolId, me.uid);
        return {};
      });
    },

    // 관리자가 멀쩡히 있는데 들어온 신청은 관리자가 거절한다.
    async rejectRecovery(me, body) {
      const uid = cleanId(body.uid, '신청자');
      return db.runTransaction(async tx => {
        const { schoolId, school, actor } = await requireManager(tx, me);
        const [request, current] = (await Promise.all([tx.get(recoverRef(schoolId, uid)), tx.get(membershipRef(uid))])).map(d => d.data());
        if (!request) fail('not-found', '이미 처리되었거나 취소된 신청입니다.', 404);
        closeRecovery(tx, schoolId, uid);
        if (current && current.status === 'applying' && current.schoolId === schoolId) {
          tx.set(membershipRef(uid), { status: 'rejected', schoolId, schoolName: school.name, updatedAt: stamp() });
        }
        audit(tx, schoolId, 'recover-reject', actor, { uid, name: request.name });
        return {};
      });
    },

    // ── 2단계 인증 ──
    // 이미 쓰고 있으면 지금 번호를 확인해야 새 휴대폰으로 바꿀 수 있다.
    async mfaBegin(me) {
      const secret = newSecret();
      return db.runTransaction(async tx => {
        await requireMfaUser(tx, me);
        const mfa = (await tx.get(mfaRef(me.uid))).data();
        if (mfa && mfa.secret) await requireMfa(tx, me);
        tx.set(mfaRef(me.uid), { ...mfa, pending: { secret, expires: now() + MFA_SETUP_MS } });
        return { secret, uri: `otpauth://totp/Ssamport:${encodeURIComponent(me.email)}?secret=${secret}&issuer=Ssamport` };
      });
    },

    async mfaConfirm(me, body) {
      const code = String(body.code || '').replace(/\s/g, '');
      const session = newSession(), recovery = Array.from({ length: 8 }, newCode);
      return db.runTransaction(async tx => {
        const context = await requireMfaUser(tx, me);
        const mfa = (await tx.get(mfaRef(me.uid))).data(), pending = mfa && mfa.pending;
        if (!pending || pending.expires <= now()) fail('mfa-expired', '시간이 지났습니다. 창을 닫고 처음부터 다시 해 주세요.', 409);
        const step = /^\d{6}$/.test(code) ? matchStep(pending.secret, code, now()) : 0;
        if (!step) fail('invalid-code', '번호가 맞지 않습니다. 인증 앱에 지금 보이는 번호를 입력해 주세요.');
        tx.set(mfaRef(me.uid), { secret: pending.secret, lastStep: step, fails: 0, lockedUntil: 0, recovery: recovery.map(hashCode), session: session.saved });
        if (context) audit(tx, context.schoolId, 'mfa-set', context.actor);
        return { mfaToken: session.token, recovery: recovery.map(c => `${c.slice(0, 5)}-${c.slice(5)}`) };
      });
    },

    // 인증 앱의 6자리 번호나, 한 번만 쓸 수 있는 복구 코드를 확인한다.
    async mfaVerify(me, body) {
      const code = normalizeCode(body.code), session = newSession();
      const result = await db.runTransaction(async tx => {
        await requireMfaUser(tx, me);
        const mfa = (await tx.get(mfaRef(me.uid))).data();
        if (!mfa || !mfa.secret) fail('mfa-setup-required', '2단계 인증을 먼저 설정해 주세요.', 403);
        const reset = { fails: 0, lockedUntil: 0, session: session.saved };
        // 복구 코드는 추측할 수 없을 만큼 길어서, 번호가 잠겨 있어도 쓸 수 있다.
        if (mfa.recovery.includes(hashCode(code))) {
          const recovery = mfa.recovery.filter(h => h !== hashCode(code));
          tx.update(mfaRef(me.uid), { ...reset, recovery });
          return { mfaToken: session.token, recoveryLeft: recovery.length };
        }
        if (mfa.lockedUntil > now()) return { error: ['too-many-requests', `여러 번 틀려 잠겼습니다. 약 ${Math.ceil((mfa.lockedUntil - now()) / 60000)}분 뒤에 다시 하거나 복구 코드를 입력해 주세요.`, 429] };
        const step = /^\d{6}$/.test(code) ? matchStep(mfa.secret, code, now(), mfa.lastStep) : 0;
        if (step) {
          tx.update(mfaRef(me.uid), { ...reset, lastStep: step });
          return { mfaToken: session.token };
        }
        const fails = mfa.fails + 1, over = fails - MFA_FREE_TRIES;
        // 틀린 횟수는 저장되어야 하므로 오류를 밖에서 던진다.
        tx.update(mfaRef(me.uid), { fails, lockedUntil: over >= 0 ? now() + Math.min(24 * 60, 15 * 2 ** Math.min(over, 7)) * 60000 : 0 });
        return { error: ['invalid-code', '번호가 맞지 않습니다. 이미 쓴 번호라면 다음 번호가 나올 때까지 기다려 주세요.', 400] };
      });
      if (result.error) fail(...result.error);
      return result;
    },

    // 휴대폰과 복구 코드를 모두 잃은 관리자를 다른 관리자가 풀어 준다.
    async resetMfa(me, body) {
      const uid = cleanId(body.uid, '선생님');
      if (uid === me.uid) fail('invalid-argument', '본인은 휴대폰 바꾸기를 이용해 주세요.');
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const target = await requireTarget(tx, schoolId, uid);
        if (target.isManager !== true) fail('invalid-argument', '학교 관리자만 초기화할 수 있습니다.');
        const user = (await tx.get(db.collection('users').doc(uid))).data();
        if (!user || user.role === 'admin') denied('쌤포트 운영자의 2단계 인증은 학교에서 초기화할 수 없습니다.');
        tx.delete(mfaRef(uid));
        audit(tx, schoolId, 'mfa-reset', actor, { uid, name: target.name });
        return {};
      });
    },

    async reviewSchool(me, body) {
      const uid = cleanId(body.applicantUid, '신청자');
      return db.runTransaction(async tx => {
        await requireOperator(tx, me);
        const [appSnap, memSnap] = await Promise.all([tx.get(applicationRef(uid)), tx.get(membershipRef(uid))]);
        if (!appSnap.exists) fail('not-found', '이미 처리되었거나 취소된 신청입니다.', 404);
        const app = appSnap.data(), membership = memSnap.data();
        const recover = app.kind === 'recover', active = recover && !!membership && membership.status === 'active';
        if (!membership || !(active || membership.status === 'applying') || membership.schoolId !== app.schoolId) fail('not-found', '취소된 신청입니다.', 404);
        if (recover) {
          const member = (await tx.get(memberRef(app.schoolId, uid))).data();
          if (body.approve === true) {
            if (app.availableAt.toMillis() > now()) fail('too-early', '지금 관리자가 확인할 수 있도록 신청 후 사흘이 지나야 승인할 수 있습니다.', 409);
            if (active) {
              if (!member || member.status !== 'active') fail('not-found', '취소된 신청입니다.', 404);
              tx.update(memberRef(app.schoolId, uid), { isManager: true });
            } else {
              newMember(tx, app.schoolId, uid, app.applicantName, app.applicantEmail, true);
              tx.set(membershipRef(uid), { status: 'active', schoolId: app.schoolId, schoolName: app.schoolName, updatedAt: stamp() });
            }
            // 휴대폰을 잃은 관리자일 수 있으므로 새로 설정하게 한다. 승인하는 운영자 자신의 것은 지우지 않는다.
            if (uid !== me.uid) tx.delete(mfaRef(uid));
          } else if (!active) {
            tx.set(membershipRef(uid), { status: 'rejected', schoolId: app.schoolId, schoolName: app.schoolName, updatedAt: stamp() });
          }
          closeRecovery(tx, app.schoolId, uid);
          audit(tx, app.schoolId, body.approve === true ? 'recover-approve' : 'recover-reject', { uid: me.uid, name: '쌤포트 운영자' }, { uid, name: app.applicantName });
          return {};
        }
        if (body.approve === true) {
          if ((await tx.get(schoolRef(app.schoolId))).exists) fail('school-exists', '이미 열려 있는 학교입니다.', 409);
          tx.set(schoolRef(app.schoolId), { name: app.schoolName, status: 'active', createdAt: stamp() });
          newMember(tx, app.schoolId, uid, app.applicantName, app.applicantEmail, true);
          tx.set(membershipRef(uid), { status: 'active', schoolId: app.schoolId, schoolName: app.schoolName, updatedAt: stamp() });
          audit(tx, app.schoolId, 'school-open', { uid: me.uid, name: '쌤포트 운영자' }, { uid, name: app.applicantName });
        } else {
          tx.set(membershipRef(uid), { status: 'rejected', schoolId: app.schoolId, schoolName: app.schoolName, updatedAt: stamp() });
        }
        tx.delete(applicationRef(uid)); // 신청 정보는 처리 후 남기지 않는다
        return {};
      });
    },

    async setSchoolStatus(me, body) {
      const schoolId = cleanId(body.schoolId, '학교');
      return db.runTransaction(async tx => {
        await requireOperator(tx, me);
        if (!(await tx.get(schoolRef(schoolId))).exists) fail('not-found', '학교를 찾지 못했습니다.', 404);
        const status = body.active === true ? 'active' : 'suspended';
        tx.update(schoolRef(schoolId), { status });
        audit(tx, schoolId, `school-${status}`, { uid: me.uid, name: '쌤포트 운영자' });
        return {};
      });
    },

    // 유효한 코드는 학교마다 하나다. 새로 만들면 이전 코드는 바로 막힌다.
    async createInvite(me) {
      const code = newCode(), hash = hashCode(code), expires = now() + INVITE_MS;
      await db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const old = (await tx.get(inviteRef(schoolId))).data();
        if (old) tx.delete(codeRef(old.hash));
        const expiresAt = Timestamp.fromMillis(expires);
        tx.set(inviteRef(schoolId), { hash, expiresAt, createdBy: actor.uid });
        tx.set(codeRef(hash), { schoolId, expiresAt });
        audit(tx, schoolId, 'invite-create', actor);
      });
      return { code: `${code.slice(0, 5)}-${code.slice(5)}`, expiresAt: expires };
    },

    async revokeInvite(me) {
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const old = (await tx.get(inviteRef(schoolId))).data();
        if (old) {
          tx.delete(codeRef(old.hash));
          tx.delete(inviteRef(schoolId));
          audit(tx, schoolId, 'invite-revoke', actor);
        }
        return {};
      });
    },

    async requestJoin(me, body) {
      requireVerified(me);
      const name = cleanText(body.name, '이름', 2, 20), hash = hashCode(normalizeCode(body.code));
      const limitRef = db.collection('joinAttempts').doc(me.uid);
      const result = await db.runTransaction(async tx => {
        const [limitSnap, codeSnap] = await Promise.all([tx.get(limitRef), tx.get(codeRef(hash))]);
        let limit = limitSnap.data();
        if (!limit || now() - limit.since > TRY_WINDOW_MS) limit = { since: now(), count: 0 };
        if (limit.count >= TRY_LIMIT) return { error: ['too-many-requests', '시도가 많습니다. 한 시간 뒤에 다시 입력해 주세요.', 429] };
        await requireFree(tx, me.uid);
        const invite = codeSnap.data();
        const school = invite && invite.expiresAt.toMillis() > now() ? (await tx.get(schoolRef(invite.schoolId))).data() : null;
        if (!school || school.status !== 'active') {
          // 실패 횟수는 저장되어야 하므로 여기서 오류를 던지지 않고 밖에서 던진다.
          tx.set(limitRef, { since: limit.since, count: limit.count + 1 });
          return { error: ['invalid-code', '초대 코드가 맞지 않거나 기간이 지났습니다.', 400] };
        }
        tx.set(requestRef(invite.schoolId, me.uid), { name, email: me.email, createdAt: stamp() });
        tx.set(membershipRef(me.uid), { status: 'pending', schoolId: invite.schoolId, schoolName: school.name, updatedAt: stamp() });
        tx.delete(limitRef);
        return { schoolName: school.name };
      });
      if (result.error) fail(...result.error);
      return result;
    },

    async cancelRequest(me) {
      return db.runTransaction(async tx => {
        const membership = (await tx.get(membershipRef(me.uid))).data();
        if (!membership || membership.status === 'active') fail('not-found', '취소할 신청이 없습니다.', 404);
        closeRecovery(tx, membership.schoolId, me.uid);
        tx.delete(requestRef(membership.schoolId, me.uid));
        tx.delete(membershipRef(me.uid));
        return {};
      });
    },

    async reviewJoin(me, body) {
      const uid = cleanId(body.uid, '신청자'), deptId = body.approve === true && body.deptId ? cleanId(body.deptId, '부서') : '';
      return db.runTransaction(async tx => {
        const { schoolId, school, actor } = await requireManager(tx, me);
        const [reqSnap, memSnap] = await Promise.all([tx.get(requestRef(schoolId, uid)), tx.get(membershipRef(uid))]);
        const membership = memSnap.data();
        if (!reqSnap.exists || !membership || membership.status !== 'pending' || membership.schoolId !== schoolId) {
          fail('not-found', '이미 처리되었거나 취소된 신청입니다.', 404);
        }
        const request = reqSnap.data(), approve = body.approve === true;
        if (deptId) await requireOpenDept(tx, schoolId, deptId);
        if (approve) newMember(tx, schoolId, uid, request.name, request.email, false, deptId ? { [deptId]: 'member' } : {});
        tx.set(membershipRef(uid), { status: approve ? 'active' : 'rejected', schoolId, schoolName: school.name, updatedAt: stamp() });
        tx.delete(requestRef(schoolId, uid));
        audit(tx, schoolId, approve ? 'join-approve' : 'join-reject', actor, { uid, name: request.name });
        return {};
      });
    },

    async setManager(me, body) {
      const uid = cleanId(body.uid, '선생님'), isManager = body.isManager === true;
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const target = (await tx.get(memberRef(schoolId, uid))).data();
        if (!target || target.status !== 'active') fail('not-found', '우리 학교 선생님이 아닙니다.', 404);
        if (!isManager) await requireOtherManager(tx, schoolId, uid);
        tx.update(memberRef(schoolId, uid), { isManager });
        audit(tx, schoolId, isManager ? 'manager-add' : 'manager-remove', actor, { uid, name: target.name });
        return {};
      });
    },

    async setLeader(me, body) {
      const uid = cleanId(body.uid, '선생님'), isLeader = body.isLeader === true;
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const target = await requireTarget(tx, schoolId, uid);
        tx.update(memberRef(schoolId, uid), { isLeader });
        audit(tx, schoolId, isLeader ? 'leader-add' : 'leader-remove', actor, { uid, name: target.name });
        return {};
      });
    },

    // deptId가 없으면 새로 만들고, 있으면 이름과 종류를 바꾼다.
    async saveDepartment(me, body) {
      const name = cleanText(body.name, '부서 이름', 2, 30), kind = String(body.kind || '');
      if (!DEPT_KINDS.includes(kind)) fail('invalid-argument', '부서 종류를 골라 주세요.');
      const deptId = body.deptId ? cleanId(body.deptId, '부서') : '';
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const all = (await tx.get(schoolRef(schoolId).collection('departments'))).docs;
        if (deptId && !all.some(d => d.id === deptId)) fail('not-found', '부서를 찾지 못했습니다.', 404);
        if (all.some(d => d.id !== deptId && !d.data().archived && d.data().name === name)) fail('already-exists', '같은 이름의 부서가 있습니다.', 409);
        if (!deptId && all.length >= DEPT_LIMIT) fail('limit', `부서는 보관한 것을 포함해 ${DEPT_LIMIT}개까지 만들 수 있습니다.`, 409);
        const ref = deptId ? deptRef(schoolId, deptId) : schoolRef(schoolId).collection('departments').doc();
        if (deptId) tx.update(ref, { name, kind });
        else tx.set(ref, { name, kind, archived: false, createdAt: stamp() });
        audit(tx, schoolId, deptId ? 'dept-edit' : 'dept-create', actor, { uid: '', name });
        return { deptId: ref.id };
      });
    },

    // 지우지 않고 보관한다. 부서원은 지난 기록을 계속 볼 수 있지만 새로 쓰지는 못한다.
    async archiveDepartment(me, body) {
      const deptId = cleanId(body.deptId, '부서'), archived = body.archived === true;
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const all = (await tx.get(schoolRef(schoolId).collection('departments'))).docs;
        const dept = all.find(d => d.id === deptId);
        if (!dept) fail('not-found', '부서를 찾지 못했습니다.', 404);
        const name = dept.data().name;
        if (!archived && all.some(d => d.id !== deptId && !d.data().archived && d.data().name === name)) fail('already-exists', '같은 이름의 부서가 있습니다. 이름을 먼저 바꿔 주세요.', 409);
        tx.update(dept.ref, { archived });
        audit(tx, schoolId, archived ? 'dept-archive' : 'dept-reopen', actor, { uid: '', name });
        return {};
      });
    },

    // role: 'head'(부장) | 'member'(계원) | ''(제외). 부장은 자기 부서의 계원만 넣고 뺄 수 있다.
    async setDeptMember(me, body) {
      const deptId = cleanId(body.deptId, '부서'), uid = cleanId(body.uid, '선생님'), role = String(body.role || '');
      if (!['', 'member', 'head'].includes(role)) fail('invalid-argument', '역할이 올바르지 않습니다.');
      return db.runTransaction(async tx => {
        const { schoolId, member, actor } = await requireMember(tx, me);
        const isManager = member.isManager === true;
        if (isManager) await requireMfa(tx, me);
        else if (member.depts[deptId] !== 'head') denied('학교 관리자나 그 부서의 부장만 할 수 있습니다.');
        const dept = await requireOpenDept(tx, schoolId, deptId);
        const target = await requireTarget(tx, schoolId, uid), before = target.depts[deptId] || '';
        if (!isManager && (role === 'head' || before === 'head')) denied('부장 지정과 해제는 학교 관리자만 할 수 있습니다.');
        if (before === role) return {};
        const depts = { ...target.depts };
        if (role) depts[deptId] = role; else delete depts[deptId];
        if (Object.keys(depts).length > 20) fail('limit', '한 선생님은 20개 부서까지 들어갈 수 있습니다.', 409);
        tx.update(memberRef(schoolId, uid), { depts });
        audit(tx, schoolId, `dept-${role || 'remove'}`, actor, { uid, name: `${target.name} / ${dept.name}` });
        return {};
      });
    },

    async removeMember(me, body) {
      const uid = cleanId(body.uid, '선생님');
      if (uid === me.uid) fail('invalid-argument', '본인은 학교 나가기를 이용해 주세요.');
      return db.runTransaction(async tx => {
        const { schoolId, actor } = await requireManager(tx, me);
        const target = (await tx.get(memberRef(schoolId, uid))).data();
        if (!target || target.status !== 'active') fail('not-found', '우리 학교 선생님이 아닙니다.', 404);
        endMember(tx, schoolId, uid);
        audit(tx, schoolId, 'member-remove', actor, { uid, name: target.name });
        return {};
      });
    },

    // 정지된 학교에서도 본인은 나갈 수 있어야 한다.
    async leaveSchool(me) {
      return db.runTransaction(async tx => {
        const membership = (await tx.get(membershipRef(me.uid))).data();
        if (!membership || membership.status !== 'active') fail('not-found', '소속된 학교가 없습니다.', 404);
        const schoolId = membership.schoolId, member = (await tx.get(memberRef(schoolId, me.uid))).data();
        if (member.isManager) await requireOtherManager(tx, schoolId, me.uid);
        endMember(tx, schoolId, me.uid);
        audit(tx, schoolId, 'member-leave', { uid: me.uid, name: member.name }, { uid: me.uid, name: member.name });
        return {};
      });
    }
  };

  return async function handle(token, body) {
    const action = String((body && body.action) || '');
    if (!Object.prototype.hasOwnProperty.call(actions, action)) fail('invalid-argument', '알 수 없는 요청입니다.');
    const user = (await db.collection('users').doc(token.uid).get()).data();
    // 지우다가 끊긴 계정은 본인이 이어서 지울 수 있다.
    const finishing = action === 'deleteAccount' && user && user.deleted === true;
    if (!finishing && (!user || user.active !== true || user.deleted === true)) denied('사용할 수 없는 계정입니다.');
    return actions[action]({
      uid: token.uid, email: String(token.email || ''), emailVerified: token.email_verified === true,
      authTime: Number(token.auth_time) || 0, role: user.role, mfaToken: String((body && body.mfaToken) || '')
    }, body);
  };
}

// 부서 업무가 바뀔 때마다 실행한다. 알림이 늦거나 순서가 바뀌어 와도 맞도록, 전달된 값 대신 지금 원본을 다시 읽는다.
// 학교 전체에는 제목과 날짜만 공개하고 메모, 담당자, 상태는 복사하지 않는다.
async function syncItem(db, schoolId, deptId, itemId) {
  const dept = db.collection('schools').doc(schoolId).collection('departments').doc(deptId);
  const shared = db.collection('schools').doc(schoolId).collection('sharedEvents').doc(`${deptId}_${itemId}`);
  await db.runTransaction(async tx => {
    const item = (await tx.get(dept.collection('items').doc(itemId))).data();
    if (item && item.shared === true) tx.set(shared, { deptId, itemId, title: item.title, startDate: item.startDate, endDate: item.endDate });
    else tx.delete(shared);
    if (!item) tx.delete(dept.collection('checks').doc(itemId));
  });
}

module.exports = { syncItem, createSchoolApi, SchoolError, lookupNeis };
