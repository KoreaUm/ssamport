// 학교 네트워크와 통신하는 부분. 화면은 pages/my_school.js, pages/school_admin.js 에 있다.
(function () {
  'use strict';
  // 서버(권한 규칙과 schoolApi)를 실제로 적용한 뒤에만 true로 바꾼다. false면 메뉴가 보이지 않는다.
  const ENABLED = true;

  const auth = () => window.firebase.auth();
  const db = () => window.firebase.firestore();
  const url = () => window.__schoolApiUrl || `https://asia-northeast3-${window.__firebaseConfig.projectId}.cloudfunctions.net/schoolApi`;

  async function post(action, payload) {
    const user = auth().currentUser;
    if (!user) throw new Error('로그인이 필요합니다.');
    const idToken = await user.getIdToken();
    let res;
    try {
      res = await fetch(url(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ ...payload, action })
      });
    } catch (_) {
      throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.ok !== true) {
      const error = new Error(body.message || '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      error.code = body.code || String(res.status);
      throw error;
    }
    return body;
  }

  function askPassword() {
    return new Promise(resolve => {
      let done = false;
      const finish = value => { if (!done) { done = true; resolve(value); } };
      const modal = window.showModal(`
        <div class="modal-header"><div class="modal-title">본인 확인</div><button class="modal-close" data-close aria-label="닫기">×</button></div>
        <form id="sn-reauth"><div class="modal-body">
          <div class="settings-note mb-3">사람과 권한을 바꾸는 일이라 비밀번호를 한 번 더 확인합니다. 30분 동안은 다시 묻지 않습니다.</div>
          <div class="form-row"><label for="sn-reauth-pw">쌤포트 비밀번호</label><input class="input" id="sn-reauth-pw" type="password" autocomplete="current-password"></div>
          <div class="settings-note" id="sn-reauth-msg" role="status" style="color:var(--danger)"></div>
        </div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="sn-reauth-ok">확인</button></div></form>`, () => finish(false));
      const form = document.getElementById('sn-reauth');
      form.onsubmit = async event => {
        event.preventDefault();
        const button = document.getElementById('sn-reauth-ok'), user = auth().currentUser;
        button.disabled = true;
        try {
          await user.reauthenticateWithCredential(window.firebase.auth.EmailAuthProvider.credential(user.email, document.getElementById('sn-reauth-pw').value));
          await user.getIdToken(true);
          finish(true);
          modal.close();
        } catch (error) {
          document.getElementById('sn-reauth-msg').textContent = error.code === 'auth/too-many-requests'
            ? '시도가 많습니다. 잠시 후 다시 해 주세요.'
            : error.code === 'auth/network-request-failed' ? '인터넷 연결을 확인해 주세요.' : '비밀번호가 올바르지 않습니다.';
          button.disabled = false;
        }
      };
    });
  }

  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // 창 하나를 띄우고, submit이 끝나면 그 결과를, 닫으면 false를 돌려준다.
  function ask(title, body, button, submit) {
    return new Promise(resolve => {
      let value = false;
      const modal = window.showModal(`<div class="modal-header"><div class="modal-title">${title}</div><button class="modal-close" data-close aria-label="닫기">×</button></div>
        <form id="sn-ask"><div class="modal-body" style="max-height:70vh;overflow:auto">${body}<div class="settings-note" id="sn-ask-msg" role="status" style="color:var(--danger)"></div></div>
        <div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="sn-ask-ok">${button}</button></div></form>`, () => resolve(value));
      document.getElementById('sn-ask').onsubmit = async event => {
        event.preventDefault();
        const ok = document.getElementById('sn-ask-ok');
        ok.disabled = true;
        try { value = await submit(); modal.close(); } catch (error) { document.getElementById('sn-ask-msg').textContent = error.message; ok.disabled = false; }
      };
    });
  }

  // 비밀번호 확인이 필요하면 그 창을 띄운 뒤 이어서 처리한다. 취소하면 null을 돌려준다.
  async function call(action, payload = {}) {
    try { return await post(action, payload); } catch (error) {
      if (error.code !== 'reauth-required') throw error;
      return await askPassword() ? post(action, payload) : null;
    }
  }

  // 계정 삭제: 늘 비밀번호를 다시 확인한다. 지웠으면 true, 취소하면 false.
  const deleteAccount = () => ask('계정 삭제', `<div class="mb-3"><b>${esc(auth().currentUser.email)}</b> 계정과 서버에 저장된 이름, 이메일, 설정, 시간표, 보낸 의견을 지웁니다. <b>되돌릴 수 없습니다.</b></div>
      <div class="settings-note mb-3">학교에 가입했다면 학교에서도 나갑니다. 부서실에 쓴 글과 일정은 부서 업무 기록이라 남고, 작성자 이름은 ‘나간 선생님’으로 보입니다.</div>
      <div class="settings-note mb-3"><b>이 PC의 학생 자료는 지워지지 않지만, 삭제하면 앱에서 다시 열 수 없습니다.</b> 계속 쓸 자료라면 먼저 [설정 → 앱과 백업]에서 백업을 저장하세요.</div>
      <div class="form-row"><label for="sn-delete-pw">쌤포트 비밀번호</label><input class="input" id="sn-delete-pw" type="password" autocomplete="current-password"></div>`, '계정 삭제', async () => {
    const user = auth().currentUser;
    try {
      await user.reauthenticateWithCredential(window.firebase.auth.EmailAuthProvider.credential(user.email, document.getElementById('sn-delete-pw').value));
      await user.getIdToken(true);
    } catch (error) {
      throw new Error(error.code === 'auth/too-many-requests' ? '시도가 많습니다. 잠시 후 다시 해 주세요.'
        : error.code === 'auth/network-request-failed' ? '인터넷 연결을 확인해 주세요.' : '비밀번호가 올바르지 않습니다.');
    }
    await post('deleteAccount');
    return true;
  });

  const list = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const dept = (s, d) => db().doc(`schools/${s}/departments/${d}`);
  const stamp = () => window.firebase.firestore.FieldValue.serverTimestamp();
  async function write(work) {
    // 연결이 끊긴 채로 쓰면 저장된 것처럼 보일 수 있어 먼저 막는다.
    if (navigator.onLine === false) throw new Error('인터넷에 연결되어 있지 않아 저장하지 못했습니다.');
    try { await work(); return true; } catch (error) {
      throw new Error(error.code === 'permission-denied' ? '권한이 바뀌었거나 이미 지워진 내용이라 저장하지 못했습니다.' : '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }
  const POLICY = { privacy: 'https://school-2d277.web.app/privacy', terms: 'https://school-2d277.web.app/terms' };
  // 부서실용 안내와 동의. 예전에 가입한 선생님도 학교를 열거나 들어갈 때 반드시 거친다.
  // 안내 내용이 바뀌면 CONSENT_VERSION도 함께 바꾼다.
  const CONSENT_VERSION = { signup: 1, school: 2 };
  const CONTACT = 'limjh0321@gmail.com';
  const consentHtml = id => `<div class="mb-3" style="margin-top:14px">
      <details style="margin-bottom:8px"><summary style="cursor:pointer;font-weight:600">부서실에서 쓰는 개인정보 안내</summary><div class="settings-note" style="margin-top:8px;line-height:1.7">
        <b>저장하는 정보</b> 이름, 이메일, 학교, 부서, 역할, 부서실에 적은 내용<br>
        <b>쓰는 목적</b> 우리 학교 선생님인지 확인하고, 부서 업무를 함께 보기 위해서입니다.<br>
        <b>볼 수 있는 사람</b> 이름·부서·역할은 같은 학교 선생님, 이메일은 학교 관리자, 부서 내용은 그 부서원과 교장·교감, 특별실 예약은 같은 학교 선생님입니다.<br>
        <b>보관 기간</b> 이메일은 학교에서 나가면 바로 지웁니다. 이름과 적은 내용은 학교가 이용을 마칠 때까지 남고, 계정을 삭제하면 이름을 지웁니다.<br>
        <b>동의하지 않아도 됩니다.</b> 부서실만 쓸 수 없고 다른 기능은 그대로 쓸 수 있습니다.<br>
        <button type="button" class="btn btn-secondary btn-sm" data-policy="privacy" style="margin-top:8px">개인정보처리방침</button> <button type="button" class="btn btn-secondary btn-sm" data-policy="terms" style="margin-top:8px">서비스 약관</button></div></details>
      <label style="display:flex;gap:8px;align-items:flex-start;font-weight:500"><input type="checkbox" id="${id}" style="margin-top:3px"> <span>안내를 읽었고, 부서실에서 개인정보를 쓰는 것과 서비스 약관에 동의합니다. 학생 개인정보는 부서실에 적지 않겠습니다.</span></label><div class="settings-note" id="${id}-msg" role="alert" style="color:var(--danger)"></div></div>`;
  function checkConsent(id) {
    const box = document.getElementById(id);
    document.getElementById(`${id}-msg`).textContent = box.checked ? '' : '안내를 확인하고 동의란에 표시해 주세요.';
    if (!box.checked) box.focus();
    return box.checked;
  }

  // 특별실 예약 시간의 이름. 순서가 화면에 보이는 순서다. 서버(functions/school.js)의 ROOM_SLOTS와 맞춘다.
  const SLOTS = { morning: '아침', p1: '1교시', p2: '2교시', p3: '3교시', p4: '4교시', lunch: '점심', p5: '5교시', p6: '6교시', p7: '7교시', p8: '8교시', p9: '9교시', after: '방과후', night: '야간' };

  window.schoolNet = {
    slots: SLOTS,
    enabled: ENABLED,
    call,
    deleteAccount,
    consentHtml,
    checkConsent,
    contact: CONTACT,
    openPolicy: key => window.api.openUrl(POLICY[key]),
    // 언제 어떤 안내에 동의했는지 본인 계정에 남긴다. 계정을 삭제하면 함께 지워진다.
    saveConsent: kind => db().doc(`users/${auth().currentUser.uid}/settings/consent`)
      .set({ [kind]: { version: CONSENT_VERSION[kind], at: window.firebase.firestore.FieldValue.serverTimestamp() } }, { merge: true }),
    user: () => auth().currentUser,
    async sendVerification() {
      auth().languageCode = 'ko';
      await auth().currentUser.sendEmailVerification();
    },
    async refreshVerification() {
      const user = auth().currentUser;
      await user.reload();
      if (auth().currentUser.emailVerified) await auth().currentUser.getIdToken(true);
      return auth().currentUser.emailVerified;
    },
    watchMembership: (next, error) => db().doc(`memberships/${auth().currentUser.uid}`).onSnapshot(s => next(s.exists ? s.data() : null), error),
    // 학교 문서 자체를 지켜봐야, 학교가 멈췄을 때 열려 있던 화면도 바로 알 수 있다.
    watchSchool: (id, next, error) => db().doc(`schools/${id}`).onSnapshot(s => next(s.data()), error),
    watchMembers: (id, next, error) => db().collection(`schools/${id}/members`).where('status', '==', 'active').onSnapshot(s => next(list(s)), error),
    watchDepartments: (id, next, error) => db().collection(`schools/${id}/departments`).onSnapshot(s => next(list(s)), error),
    watchRequests: (id, next, error) => db().collection(`schools/${id}/joinRequests`).onSnapshot(s => next(list(s)), error),
    watchRecoveries: (id, next, error) => db().collection(`schools/${id}/recoveryRequests`).onSnapshot(s => next(list(s)), error),
    watchMyRecovery: (id, next, error) => db().doc(`schools/${id}/recoveryRequests/${auth().currentUser.uid}`).onSnapshot(s => next(s.exists ? s.data() : null), error),
    watchAudit: (id, next, error) => db().collection(`schools/${id}/auditLogs`).orderBy('at', 'desc').limit(15).onSnapshot(s => next(list(s)), error),
    // ── 부서실 ──
    // 교장·교감 모아보기: 부서가 많아 계속 지켜보지 않고 열 때 한 번 읽는다.
    async overview(s, d, from) {
      const items = dept(s, d).collection('items');
      const [recent, open, notices] = await Promise.all([items.where('endDate', '>=', from).get({ source: 'server' }), items.where('status', 'in', ['planned', 'doing']).get({ source: 'server' }),
        dept(s, d).collection('notices').orderBy('createdAt', 'desc').limit(10).get({ source: 'server' })]);
      return { items: [...new Map([...list(recent), ...list(open)].map(x => [x.id, x])).values()], notices: list(notices) };
    },
    watchNotices: (s, d, next, error) => dept(s, d).collection('notices').onSnapshot(x => next(list(x)), error),
    watchChecks: (s, d, next, error) => dept(s, d).collection('checks').onSnapshot(x => next(list(x)), error),
    // 보고 있는 기간의 업무와, 오래되었어도 아직 끝나지 않은 업무를 함께 받는다.
    watchItems(s, d, from, next, error) {
      const got = [null, null], items = dept(s, d).collection('items');
      const take = i => snap => {
        got[i] = list(snap);
        if (got[0] && got[1]) next([...new Map([...got[0], ...got[1]].map(x => [x.id, x])).values()]);
      };
      const stops = [items.where('endDate', '>=', from).onSnapshot(take(0), error), items.where('status', 'in', ['planned', 'doing']).onSnapshot(take(1), error)];
      return () => stops.forEach(stop => stop());
    },
    watchShared: (s, from, next, error) => db().collection(`schools/${s}/sharedEvents`).where('endDate', '>=', from).onSnapshot(x => next(list(x)), error),
    // ── 특별실 예약 ──
    watchSpecialRooms: (s, next, error) => db().collection(`schools/${s}/specialRooms`).onSnapshot(x => next(list(x)), error),
    watchReservations: (s, from, next, error) => db().collection(`schools/${s}/reservations`).where('date', '>=', from).onSnapshot(x => next(list(x)), error),
    // 여러 시간을 한 번에 잡는다. 하나라도 이미 잡혀 있으면 모두 저장되지 않는다.
    async reserve(s, roomId, date, slots, purpose) {
      try {
        return await write(() => {
          const batch = db().batch(), uid = auth().currentUser.uid;
          slots.forEach(slot => batch.set(db().doc(`schools/${s}/reservations/${roomId}_${date}_${slot}`), { roomId, date, slot, purpose, uid, createdAt: stamp() }));
          return batch.commit();
        });
      } catch (error) {
        throw navigator.onLine === false ? error : new Error('예약하지 못했습니다. 그 사이 다른 선생님이 예약했거나 특별실 설정이 바뀌었을 수 있으니 예약판을 확인해 주세요.');
      }
    },
    cancelReservation: (s, id) => write(() => db().doc(`schools/${s}/reservations/${id}`).delete()),
    saveNotice(s, d, id, data) {
      const ref = dept(s, d).collection('notices');
      return write(() => id ? ref.doc(id).update({ ...data, updatedAt: stamp() }) : ref.add({ ...data, authorUid: auth().currentUser.uid, createdAt: stamp(), updatedAt: stamp() }));
    },
    // note가 문자열이면 '확인 필요'도 함께 단다. 둘 중 하나만 저장되는 일은 없다.
    saveItem(s, d, id, data, note) {
      return write(() => {
        const batch = db().batch(), uid = auth().currentUser.uid, ref = id ? dept(s, d).collection('items').doc(id) : dept(s, d).collection('items').doc();
        if (id) batch.update(ref, { ...data, updatedAt: stamp() });
        else batch.set(ref, { ...data, authorUid: uid, createdAt: stamp(), updatedAt: stamp() });
        if (typeof note === 'string') batch.set(dept(s, d).collection('checks').doc(ref.id), { note, authorUid: uid, createdAt: stamp() });
        return batch.commit();
      });
    },
    addCheck: (s, d, id, note) => write(() => dept(s, d).collection('checks').doc(id).set({ note, authorUid: auth().currentUser.uid, createdAt: stamp() })),
    remove: (s, d, kind, id) => write(() => dept(s, d).collection(kind).doc(id).delete()),
    applications: async () => list(await db().collection('schoolApplications').get()),
    schools: async () => list(await db().collection('schools').get()),
    schoolCodes: async () => list(await db().collection('schoolCodes').get())
  };

  // 권한이 끊긴 뒤 나머지 실시간 알림까지 멈추는 경우가 있어, 연결을 새로 맺어 지금 상태를 다시 받는다.
  let reconnectTimer = null, reconnectedAt = 0;
  function reconnectSoon() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(async () => {
      reconnectedAt = Date.now();
      try { await db().disableNetwork(); } finally { await db().enableNetwork(); reconnectTimer = null; }
    }, Math.max(300, reconnectedAt + 5000 - Date.now()));
  }
  for (const name of Object.keys(window.schoolNet).filter(key => key.startsWith('watch'))) {
    const watch = window.schoolNet[name];
    window.schoolNet[name] = (...args) => {
      const error = args.pop();
      return watch(...args, reason => { if (reason && reason.code === 'permission-denied') reconnectSoon(); error(reason); });
    };
  }
})();
