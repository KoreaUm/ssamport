// 학교 네트워크와 통신하는 부분. 화면은 pages/my_school.js, pages/school_admin.js 에 있다.
(function () {
  'use strict';
  // 서버(권한 규칙과 schoolApi)를 실제로 적용한 뒤에만 true로 바꾼다. false면 메뉴가 보이지 않는다.
  const ENABLED = false;

  const auth = () => window.firebase.auth();
  const db = () => window.firebase.firestore();
  const url = () => window.__schoolApiUrl || `https://asia-northeast3-${window.__firebaseConfig.projectId}.cloudfunctions.net/schoolApi`;

  // 2단계 인증을 마쳤다는 표시. 파일에 남기지 않고 앱을 켜 둔 동안만 기억한다.
  let mfa = {};

  async function post(action, payload) {
    const user = auth().currentUser;
    if (!user) throw new Error('로그인이 필요합니다.');
    const idToken = await user.getIdToken();
    let res;
    try {
      res = await fetch(url(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ ...payload, action, mfaToken: mfa.uid === user.uid ? mfa.token : '' })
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
  const remember = result => { mfa = { uid: auth().currentUser.uid, token: result.mfaToken }; };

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

  const askCode = () => ask('2단계 인증', `<div class="settings-note mb-3">휴대폰 인증 앱에서 <b>쌤포트(Ssamport)</b>의 6자리 번호를 입력하세요. 30분 동안은 다시 묻지 않습니다.</div>
      <div class="form-row"><label for="sn-code">인증 번호 또는 복구 코드</label><input class="input" id="sn-code" maxlength="14" autocomplete="one-time-code"></div>
      <div class="settings-note mb-3">휴대폰과 복구 코드를 모두 잃었다면 다른 학교 관리자에게 <b>2단계 초기화</b>를 부탁하세요. 다른 관리자가 없다면 우리 학교 화면 아래의 <b>학교 관리 되찾기</b>를 이용하세요.</div>`, '확인', async () => {
    const result = await post('mfaVerify', { code: document.getElementById('sn-code').value });
    remember(result);
    if (result.recoveryLeft !== undefined) window.toast(`복구 코드를 썼습니다. ${result.recoveryLeft}개 남았습니다. 휴대폰을 잃었다면 '휴대폰 바꾸기'로 새로 설정해 주세요.`, 'success', 8000);
    return true;
  });

  async function setupMfa() {
    const begin = await call('mfaBegin');
    if (!begin) return false;
    const qr = window.qrcode(0, 'M');
    qr.addData(begin.uri);
    qr.make();
    const done = await ask('2단계 인증 설정', `<div class="settings-note mb-3">학교 관리자는 다른 선생님의 권한을 바꿀 수 있어, 비밀번호가 새어 나가도 안전하도록 휴대폰으로 한 번 더 확인합니다.</div>
      <div class="mb-3"><b>1.</b> 휴대폰에 Google Authenticator나 Microsoft Authenticator를 설치합니다.</div>
      <div class="mb-3"><b>2.</b> 인증 앱에서 아래 그림을 찍습니다.</div>
      <div id="sn-qr" class="mb-3" style="width:190px;padding:8px;background:#fff;border-radius:8px" role="img" aria-label="인증 앱으로 찍는 QR 코드">${qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>
      <div class="settings-note mb-3">찍을 수 없으면 이 키를 직접 입력하세요: <b id="sn-secret" style="overflow-wrap:anywhere">${esc(begin.secret.match(/.{1,4}/g).join(' '))}</b></div>
      <div class="form-row"><label for="sn-code"><b>3.</b> 인증 앱에 나온 6자리 번호</label><input class="input" id="sn-code" maxlength="7" inputmode="numeric" autocomplete="one-time-code"></div>`, '확인', async () => {
      const result = await post('mfaConfirm', { code: document.getElementById('sn-code').value });
      remember(result);
      return result;
    });
    if (!done) return false;
    await ask('복구 코드를 적어 두세요', `<div class="mb-3">휴대폰을 잃어버렸을 때 인증 번호 대신 쓰는 코드입니다. 한 코드는 한 번만 쓸 수 있고, <b>이 창을 닫으면 다시 볼 수 없습니다.</b></div>
      <div id="sn-recovery" class="mb-3" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:16px;letter-spacing:.04em;user-select:text">${done.recovery.map(c => `<b>${esc(c)}</b>`).join('')}</div>
      <div class="settings-note mb-3">종이에 적어 다른 사람이 볼 수 없는 곳에 두세요.</div>`, '적어 두었습니다', async () => true);
    return true;
  }

  // 본인 확인이 더 필요하면 그 창을 띄운 뒤 이어서 처리한다. 취소하면 null을 돌려준다.
  async function call(action, payload = {}) {
    const steps = { 'reauth-required': askPassword, 'mfa-required': askCode, 'mfa-setup-required': setupMfa };
    for (let i = 0; i < 6; i++) {
      try { return await post(action, payload); } catch (error) {
        if (!steps[error.code]) throw error;
        if (!await steps[error.code]()) return null;
      }
    }
    throw new Error('본인 확인을 마치지 못했습니다. 잠시 후 다시 시도해 주세요.');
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
  window.schoolNet = {
    enabled: ENABLED,
    call,
    deleteAccount,
    setupMfa,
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
    schools: async () => list(await db().collection('schools').get())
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
