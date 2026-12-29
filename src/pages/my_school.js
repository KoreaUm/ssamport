(function () {
  'use strict';
  const net = () => window.schoolNet;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ko');
  let stops = [], detailStops = [], membership = null, members = [], requests = [], school = null, invite = null, managing = false;
  let specials = [], depts = [], deptModal = null, joinDept = {}, recoveries = [], myRecovery = null, logs = [], moreOpen = false;
  const KINDS = { dept: '부서', grade: '학년 교무실', tf: '임시 모임' };
  const kindOrder = Object.keys(KINDS);
  const LOGS = { 'school-open': '학교를 열었습니다', 'school-active': '학교 사용을 다시 열었습니다', 'school-suspended': '학교 사용을 멈췄습니다', 'invite-create': '초대 코드를 만들었습니다', 'invite-revoke': '초대 코드를 막았습니다',
    'join-approve': '가입을 승인했습니다', 'join-reject': '가입을 거절했습니다', 'manager-add': '관리자로 지정했습니다', 'manager-remove': '관리자에서 해제했습니다', 'leader-add': '교장·교감으로 지정했습니다', 'leader-remove': '교장·교감에서 해제했습니다',
    'dept-create': '부서를 만들었습니다', 'dept-edit': '부서 이름이나 종류를 바꿨습니다', 'dept-archive': '부서를 보관했습니다', 'dept-reopen': '부서를 다시 열었습니다', 'dept-head': '부장으로 지정했습니다', 'dept-member': '계원으로 넣었습니다', 'dept-remove': '부서에서 뺐습니다',
    'member-remove': '학교에서 내보냈습니다', 'member-leave': '학교에서 나갔습니다', 'member-rename': '이름을 바꿨습니다', 'mfa-set': '2단계 인증을 설정했습니다', 'mfa-reset': '2단계 인증을 초기화했습니다',
    'room-create': '특별실을 만들었습니다', 'room-edit': '특별실 설정을 바꿨습니다', 'room-archive': '특별실을 보관했습니다', 'room-reopen': '특별실을 다시 열었습니다',
    'recover-request': '학교 관리 되찾기를 신청했습니다', 'recover-reject': '관리 되찾기를 거절했습니다', 'recover-approve': '관리 되찾기를 승인했습니다' };
  const when = (t, time) => t ? t.toDate().toLocaleString('ko-KR', { month: 'long', day: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : '';

  const root = () => document.getElementById('my-school');
  function stopDetail() { detailStops.forEach(stop => stop()); detailStops = []; members = []; requests = []; depts = []; specials = []; recoveries = []; myRecovery = null; logs = []; joinDept = {}; managing = false; if (deptModal) deptModal.close(); }
  function stopAll() { stops.forEach(stop => stop()); stops = []; stopDetail(); }
  // 다른 화면으로 나간 뒤에는 학교 자료를 계속 받지 않는다.
  const live = fn => value => { if (root()) fn(value); else stopAll(); };

  async function run(button, work, done) {
    if (button) button.disabled = true;
    try {
      const result = await work();
      if (result && done) window.toast(done, 'success');
      return result;
    } catch (error) {
      window.toast(error.message || '처리하지 못했습니다.', 'error', 5000);
      return null;
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function render(container) {
    container.innerHTML = '<div class="page-wrap"><div class="page-header"><h1 class="page-header-title">우리 학교</h1></div><div id="my-school"><div class="settings-note">불러오는 중…</div></div></div>';
  }

  function card(title, note, body) {
    return `<section class="card settings-card mb-4"><div class="settings-head"><div><div class="settings-title">${title}</div><div class="settings-note">${note}</div></div></div>${body}</section>`;
  }

  // 순서가 있는 일을 보여 준다. 끝난 일은 ✓, 지금 할 일에만 설명을 붙인다.
  function stepList(steps, now) {
    return `<ol style="list-style:none;margin:0;padding:0">${steps.map(([title, note], i) => `<li${i === now ? ' aria-current="step"' : ''} style="display:flex;gap:12px;padding:8px 0;${i === now ? '' : 'color:var(--text3)'}">
      <span class="badge ${i < now ? 'badge-success' : i === now ? 'badge-accent' : 'badge-gray'}" style="flex:0 0 28px;height:24px;display:inline-flex;align-items:center;justify-content:center">${i < now ? '✓' : i + 1}</span>
      <div><div style="${i === now ? 'font-weight:700' : ''}">${title}</div>${i === now ? `<div class="settings-note">${note}</div>` : ''}</div></li>`).join('')}</ol>`;
  }

  async function init() {
    stopAll();
    invite = null;
    moreOpen = false;
    const user = net().user(), uid = user && user.uid;
    // 같은 PC에서 다른 계정으로 바꾸면 이전 사람의 화면을 바로 지운다.
    stops.push(window.firebase.auth().onAuthStateChanged(live(next => { if ((next && next.uid) !== uid) init(); })));
    if (!user) {
      root().innerHTML = card('로그인이 필요합니다', '학교 네트워크는 로그인한 선생님만 쓸 수 있습니다. 개인 기능은 지금처럼 로그인 없이도 쓸 수 있습니다.', '');
      return;
    }
    if (!user.emailVerified) return drawVerify(user);
    stops.push(net().watchMembership(live(onMembership), live(() => {
      root().innerHTML = card('불러오지 못했습니다', '인터넷 연결을 확인한 뒤 다시 열어 주세요.', '');
    })));
  }

  function onMembership(next) {
    const before = membership;
    membership = next;
    if (next && next.status === 'active') {
      if (!detailStops.length || !before || before.schoolId !== next.schoolId) openSchool(next);
      return;
    }
    stopDetail();
    if (next && next.status !== 'rejected') drawWaiting(next);
    else drawStart(next);
  }

  function drawVerify(user) {
    root().innerHTML = card('이메일 인증', `다른 사람이 선생님 이름으로 들어오지 못하도록 먼저 이메일을 확인합니다. 받는 주소: <b>${esc(user.email)}</b>`, `
      <div class="settings-actions"><button class="btn btn-primary" id="ms-send">인증 메일 보내기</button><button class="btn btn-secondary" id="ms-checked">메일에서 인증했어요</button></div>
      <div class="settings-note" id="ms-verify-msg" role="status" style="margin-top:12px"></div>`);
    const msg = text => { document.getElementById('ms-verify-msg').textContent = text; };
    document.getElementById('ms-send').onclick = e => run(e.target, async () => {
      try { await net().sendVerification(); } catch (error) {
        throw new Error(error.code === 'auth/too-many-requests' ? '메일을 너무 자주 요청했습니다. 잠시 후 다시 해 주세요.' : '메일을 보내지 못했습니다. 잠시 후 다시 해 주세요.');
      }
      msg('메일을 보냈습니다. 메일의 링크를 누른 뒤 이 화면으로 돌아와 주세요. 보이지 않으면 스팸함도 확인해 주세요.');
    });
    document.getElementById('ms-checked').onclick = e => run(e.target, async () => {
      if (await net().refreshVerification()) await init();
      else msg('아직 인증되지 않았습니다. 메일의 링크를 눌렀는지 확인해 주세요.');
    });
  }

  async function drawStart(previous) {
    const name = String(await window.api.getSetting('teacher_name', '') || '');
    if (!root() || (membership && membership.status !== 'rejected')) return;
    const notice = previous && previous.status === 'rejected'
      ? `<div class="card settings-card mb-4" role="status"><b>${esc(previous.schoolName)}</b> 신청이 승인되지 않았습니다. 학교 관리자에게 확인한 뒤 다시 신청해 주세요.</div>` : '';
    root().innerHTML = notice + card('받은 코드로 들어가기', '학교 코드나 초대 코드를 넣어 주세요. 지금 로그인한 쌤포트 계정을 그대로 씁니다.', `
      <form id="ms-join"><div class="form-row row-2">
        <div><label for="ms-code">받은 코드</label><input class="input" id="ms-code" maxlength="14" autocomplete="off" placeholder="예: ABCDE-23456" style="text-transform:uppercase"></div>
        <div><label for="ms-join-name">선생님 이름</label><input class="input" id="ms-join-name" maxlength="20" placeholder="예: 김하늘" value="${esc(name)}"></div>
      </div><div class="settings-note">부서 이름이 아니라 선생님을 부르는 이름을 적어 주세요. 같은 학교 선생님에게 보이고, 나중에 바꿀 수 있습니다. 부서는 들어간 뒤에 정합니다.</div>${net().consentHtml('ms-join-agree')}<div class="settings-actions"><button class="btn btn-primary" id="ms-join-ok">들어가기</button></div></form>`)
      + `<details class="card settings-card"><summary style="cursor:pointer;font-weight:600">코드가 없나요?</summary><div class="settings-note" style="margin-top:12px;line-height:1.8">
        <b>우리 학교 선생님이 이미 쓰고 있다면</b> 그 선생님께 <b>초대 코드</b>를 받으세요.<br>
        <b>우리 학교에서 처음 쓴다면</b> 쌤포트 운영자에게 <b>학교 코드</b>를 요청하세요. 코드를 넣으면 바로 학교가 열리고, 넣은 선생님이 학교 관리자가 되어 부서를 만듭니다.<br>
        요청할 곳: <b style="user-select:text">${esc(net().contact)}</b></div>
        <div class="settings-actions"><button type="button" class="btn btn-secondary btn-sm" id="ms-ask-code">요청 문구 복사</button></div></details>`;
    root().onclick = e => { const link = e.target.closest('[data-policy]'); if (link) net().openPolicy(link.dataset.policy); };
    document.getElementById('ms-ask-code').onclick = e => run(e.target, async () => {
      await navigator.clipboard.writeText('쌤포트 학교 코드를 요청합니다.\n학교 이름: \n지역: \n\n학교 대표번호로 재직을 확인하실 수 있습니다.');
      return true;
    }, '복사했습니다. 메일에 붙여 넣고 학교 이름을 적어 주세요.');
    document.getElementById('ms-join').onsubmit = e => {
      e.preventDefault();
      if (net().checkConsent('ms-join-agree')) run(document.getElementById('ms-join-ok'), async () => {
        await net().saveConsent('school');
        const result = await net().call('requestJoin', { name: document.getElementById('ms-join-name').value, code: document.getElementById('ms-code').value });
        if (result) window.toast(result.opened ? `${result.schoolName}을(를) 열었습니다.` : '신청했습니다.', 'success');
        return result;
      });
    };
  }

  const RECOVER = '학교 관리 되찾기를 신청할까요?\n\n지금 관리자에게 신청 사실이 보이고, 관리자가 거절할 수 있습니다. 사흘 뒤 쌤포트 운영자가 학교 대표번호로 전화해 확인한 다음 승인합니다.';
  function drawWaiting(m) {
    const opening = m.status === 'applying';
    const operator = opening && window.appAuthGetState && window.appAuthGetState().isAdmin;
    root().innerHTML = card(`${esc(m.schoolName)} 승인을 기다리고 있습니다`, '승인되면 이 화면이 저절로 바뀝니다. 앱을 꺼 두어도 됩니다.',
      (opening ? '<div class="settings-note mb-3">이미 열려 있는 학교입니다. 지금 관리하는 선생님이 있을 수 있어 사흘 동안 확인합니다. 관리하는 선생님이 있다면 신청을 취소하고 초대 코드를 받아 주세요.</div>' : '') + stepList(opening ? [['학교 관리 되찾기 신청', ''], ['학교에 전화로 확인', operator ? '쌤포트 운영자이므로 직접 승인할 수 있습니다. 아래 단추를 눌러 주세요.' : '쌤포트 운영자가 학교 대표번호로 전화합니다. 교무실에 미리 알려 두시면 빨리 처리됩니다.'], ['우리 학교 열기', '']]
        : [['가입 신청하기', ''], ['학교 관리자가 승인', '늦어지면 학교 관리자에게 알려 주세요.'], ['우리 학교 들어가기', '']], 1)
      + `<div class="settings-actions">${operator ? '<button class="btn btn-primary" id="ms-operator">학교 코드 관리로 가기</button>' : ''}<button class="btn btn-secondary" id="ms-cancel">신청 취소</button></div>`);
    if (operator) document.getElementById('ms-operator').onclick = () => window.navigateTo('school_admin');
    document.getElementById('ms-cancel').onclick = e => {
      if (window.confirm('신청을 취소할까요?')) run(e.target, () => net().call('cancelRequest'), '신청을 취소했습니다.');
    };
  }

  function openSchool(m) {
    stopDetail();
    school = m;
    root().innerHTML = '<div class="settings-note">불러오는 중…</div>';
    // 해제 직후에는 소속 문서가 곧 바뀌어 첫 화면으로 돌아간다. 그대로 남아 있으면 멈춘 학교다.
    const closed = live(() => {
      stopDetail();
      invite = null;
      root().innerHTML = card(`${esc(m.schoolName)}`, '지금은 학교 자료를 볼 수 없습니다. 학교 사용이 멈춰 있거나 연결에 문제가 있습니다. 계속되면 학교 관리자에게 문의해 주세요.',
        '<div class="settings-actions"><button class="btn btn-secondary" id="ms-leave">학교 나가기</button></div>');
      bindLeave();
    });
    detailStops.push(net().watchSchool(m.schoolId, () => {}, closed));
    detailStops.push(net().watchMyRecovery(m.schoolId, live(r => { myRecovery = r; if (members.length) drawSchool(); }), () => {}));
    detailStops.push(net().watchDepartments(m.schoolId, live(next => {
      depts = next.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || byName(a, b));
      if (members.length) drawSchool();
    }), () => {}));
    detailStops.push(net().watchSpecialRooms(m.schoolId, live(next => {
      specials = next.sort(byName);
      if (members.length) drawSchool();
    }), () => {}));
    detailStops.push(net().watchMembers(m.schoolId, live(next => {
      members = next.sort(byName);
      const me = members.find(x => x.id === net().user().uid);
      const manager = !!(me && me.isManager);
      if (manager && !managing) {
        managing = true;
        detailStops.push(net().watchRecoveries(m.schoolId, live(r => { recoveries = r; drawSchool(); }), () => {}));
        detailStops.push(net().watchAudit(m.schoolId, live(r => { logs = r; drawSchool(); }), () => {}));
        detailStops.push(net().watchRequests(m.schoolId, live(r => { requests = r.sort(byName); drawSchool(); }), () => {}));
      }
      if (!manager) { requests = []; recoveries = []; logs = []; invite = null; managing = false; }
      drawSchool();
    }), closed));
  }

  function drawSchool() {
    if (!root()) return;
    const myUid = net().user().uid, me = members.find(m => m.id === myUid) || {};
    const badge = m => (m.isManager ? ' <span class="badge badge-accent">학교 관리자</span>' : '') + (m.isLeader ? ' <span class="badge badge-gray">교장·교감</span>' : '');
    const row = (left, right) => `<div class="flex items-center justify-between gap-3 flex-wrap" style="padding:10px 0;border-top:1px solid var(--border)"><div>${left}</div><div class="flex gap-2">${right}</div></div>`;
    const managers = members.filter(m => m.isManager).length;
    const openDepts = depts.filter(d => !d.archived);
    const deptTags = m => openDepts.filter(d => m.depts[d.id]).map(d => ` <span class="badge badge-gray">${esc(d.name)}${m.depts[d.id] === 'head' ? ' 부장' : ''}</span>`).join('');
    const part = {};
    let alert = '';
    if (me.isManager) {
      const others = recoveries.filter(r => r.id !== myUid);
      if (others.length) alert = card('<span style="color:var(--danger)">학교 관리 되찾기 신청이 있습니다</span>', '관리자가 없어졌다고 신청한 내용입니다. 지금 관리하고 있다면 거절해 주세요. 그대로 두면 운영자가 학교에 전화로 확인한 뒤 관리자로 지정할 수 있습니다.',
        others.map(r => row(`<b>${esc(r.name)}</b> <span class="settings-note">${when(r.availableAt, true)}부터 승인 가능</span>`, `<button class="btn btn-danger btn-sm" data-refuse="${esc(r.id)}">거절</button>`)).join(''));
      part.requests = card(`가입 신청 ${requests.length}건`, '우리 학교 선생님이 맞는지 이름을 확인한 뒤 승인하세요. 모르는 이름이면 승인하지 마세요.', requests.length
        ? requests.map(r => row(`<b>${esc(r.name)}</b> <span class="settings-note">${esc(r.email)}</span>`,
          (openDepts.length ? `<select class="input" data-join-dept="${esc(r.id)}" aria-label="${esc(r.name)} 선생님 부서" style="width:auto;min-height:34px"><option value="">부서는 나중에</option>${openDepts.map(d => `<option value="${esc(d.id)}"${joinDept[r.id] === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` : '')
          + `<button class="btn btn-secondary btn-sm" data-reject="${esc(r.id)}">거절</button><button class="btn btn-primary btn-sm" data-approve="${esc(r.id)}">승인</button>`)).join('')
        : '<div class="settings-note">기다리는 신청이 없습니다.</div>');
      part.invite = card('초대 코드', '교내 메신저로만 알려 주세요. 7일 동안 쓸 수 있고, 새로 만들면 이전 코드는 바로 막힙니다.', (invite
        ? `<div class="flex items-center gap-3 flex-wrap mb-3"><b id="ms-invite" style="font-size:22px;letter-spacing:.06em">${esc(invite.code)}</b><button class="btn btn-primary btn-sm" id="ms-copy">안내 문구 복사</button></div><div class="settings-note">${new Date(invite.expiresAt).toLocaleDateString('ko-KR')}까지 쓸 수 있습니다. 이 화면을 벗어나면 다시 볼 수 없습니다.</div>` : '')
        + `<div class="settings-actions"><button class="btn ${invite ? 'btn-secondary' : 'btn-primary'}" id="ms-new-code">${invite ? '새 코드 만들기' : '초대 코드 만들기'}</button><button class="btn btn-secondary" id="ms-revoke">쓰던 코드 막기</button></div>`);
      if (managers < 2) part.second = '<div class="card settings-card mb-4"><b>관리자를 한 분 더 지정해 주세요.</b><div class="settings-note">관리자가 한 명이면 전근이나 계정 문제가 생겼을 때 학교를 관리할 사람이 없어집니다. 아래 선생님 목록에서 ‘관리자로 지정’을 눌러 주세요.</div></div>';
    }
    const shown = me.isManager ? depts : openDepts;
    part.depts = card(`부서 ${openDepts.length}곳`, me.isManager ? '한 선생님이 학년 교무실과 부서에 함께 들어갈 수 있습니다. 부장을 지정하면 부장이 계원을 직접 넣을 수 있습니다.' : '담임을 맡은 선생님도 학년 교무실과 부서에 함께 들어갈 수 있습니다.',
      (shown.length ? shown.map(d => {
        const people = members.filter(m => m.depts[d.id]), heads = people.filter(m => m.depts[d.id] === 'head');
        const can = me.isManager || (!d.archived && me.depts && me.depts[d.id] === 'head');
        return row(`<b>${esc(d.name)}</b> <span class="badge ${d.archived ? 'badge-warning' : 'badge-gray'}">${d.archived ? '보관' : KINDS[d.kind] || '부서'}</span><div class="settings-note">부장 ${heads.length ? heads.map(h => esc(h.name)).join(', ') : '미지정'} · ${people.length}명</div>`,
          can ? `<button class="btn btn-secondary btn-sm" data-dept="${esc(d.id)}">관리</button>` : '');
      }).join('') : `<div class="settings-note">${me.isManager ? '아직 부서가 없습니다. 아래에서 첫 부서를 만들어 주세요.' : '아직 만들어진 부서가 없습니다.'}</div>`)
      + (me.isManager ? '<div class="settings-actions"><button class="btn btn-primary" id="ms-new-dept">부서 만들기</button></div>' : ''));
    if (me.isManager) {
      part.rooms = card(`특별실 ${specials.filter(r => !r.archived).length}곳`, '과학실, 컴퓨터실처럼 예약해서 쓰는 곳을 만들면 선생님들이 부서실의 ‘특별실 예약’에서 예약합니다.',
        (specials.length ? specials.map(r => row(`<b>${esc(r.name)}</b>${r.archived ? ' <span class="badge badge-warning">보관</span>' : ''}<div class="settings-note">${r.note ? `${esc(r.note)} · ` : ''}${Object.keys(net().slots).filter(k => r.slots.includes(k)).map(k => net().slots[k]).join(', ')}</div>`,
          `<button class="btn btn-secondary btn-sm" data-place="${esc(r.id)}">고치기</button><button class="btn btn-secondary btn-sm" data-shelve="${esc(r.id)}">${r.archived ? '다시 열기' : '보관'}</button>`)).join('')
          : '<div class="settings-note">아직 특별실이 없습니다.</div>')
        + '<div class="settings-actions"><button class="btn btn-primary" id="ms-new-room">특별실 만들기</button></div>');
    }
    part.members = card(`선생님 ${members.length}명`, me.isManager ? '전근·퇴직한 선생님은 바로 내보내 주세요. 다음 요청부터 학교 자료를 볼 수 없습니다.' : '우리 학교 네트워크에 들어온 선생님입니다.',
      members.map(m => row(`<b>${esc(m.name)}</b>${m.id === myUid ? ' <span class="settings-note">나</span>' : ''}${badge(m)}${deptTags(m)}`, (m.id === myUid ? '<button class="btn btn-secondary btn-sm" id="ms-rename">이름 바꾸기</button>' : '') + (me.isManager
        ? `<button class="btn btn-secondary btn-sm" data-leader="${esc(m.id)}">${m.isLeader ? '교장·교감 해제' : '교장·교감 지정'}</button>` + (m.id === myUid ? '' : `<button class="btn btn-secondary btn-sm" data-manager="${esc(m.id)}">${m.isManager ? '관리자 해제' : '관리자로 지정'}</button><button class="btn btn-danger btn-sm" data-remove="${esc(m.id)}">내보내기</button>`) : ''))).join(''));
    if (me.isManager) {
      part.logs = card('최근 변경 기록', '모르는 변경이 있으면 바로 다른 관리자에게 확인하고 비밀번호를 바꿔 주세요.', logs.map(l => `<div style="padding:8px 0;border-top:1px solid var(--border)"><b>${esc(l.actorName)}</b> · ${l.targetName ? `${esc(l.targetName)}: ` : ''}${LOGS[l.action] || '변경했습니다'} <span class="settings-note">${when(l.at, true)}</span></div>`).join(''));
    }
    part.recover = card('학교 관리 되찾기', myRecovery ? `신청했습니다. ${when(myRecovery.availableAt, true)} 이후에 쌤포트 운영자가 학교 대표번호로 확인합니다.` : ('관리자가 모두 전근했거나 계정을 잃어 학교를 관리할 분이 없을 때만 신청하세요.'),
      `<div class="settings-actions"><button class="btn btn-secondary" id="ms-recover">${myRecovery ? '신청 취소' : '되찾기 신청'}</button></div>`);
    part.leave = card('학교 나가기', '전근하거나 더 쓰지 않을 때 누르세요. 내 PC의 개인 자료는 그대로 남습니다.', '<div class="settings-actions"><button class="btn btn-secondary" id="ms-leave">학교 나가기</button></div>');

    // 처음 연 관리자에게는 순서대로 하나씩 안내하고, 지금 필요한 칸만 펼쳐 둔다.
    const hasHead = openDepts.some(d => members.some(m => m.depts[d.id] === 'head'));
    const now = !me.isManager ? 3 : !openDepts.length ? 0 : members.length < 2 ? 1 : !hasHead ? 2 : 3;
    const guide = now === 3 ? '' : card('우리 학교 준비하기', '세 가지만 하면 부서실을 쓸 수 있습니다. 지금 할 일은 바로 아래에 있습니다.', stepList([
      ['부서 만들기', '연구부, 교무부처럼 우리 학교 부서를 만듭니다.'],
      ['선생님 초대하기', requests.length ? '가입 신청이 왔습니다. 아는 이름인지 확인하고 승인해 주세요.' : invite ? '‘안내 문구 복사’를 눌러 교내 메신저로 보내세요. 선생님이 신청하면 아래 ‘가입 신청’에 나타납니다.' : '초대 코드를 만들어 교내 메신저로 보냅니다.'],
      ['부장 정하기', '부서의 ‘관리’를 눌러 선생님을 고르고 ‘부장으로 넣기’를 누릅니다. 부장은 공지를 쓰고 계원을 넣을 수 있습니다.']], now));
    const first = [['depts'], requests.length ? ['requests', 'invite', 'depts'] : ['invite', 'requests', 'depts'], ['depts', 'requests', 'members', 'invite'],
      me.isManager ? ['second', 'requests', 'depts', 'rooms', 'members', 'invite'] : ['depts', 'members']][now];
    const rest = Object.keys(part).filter(key => !first.includes(key) && key !== 'second');
    const html = alert + guide + first.map(key => part[key] || '').join('')
      + `<details id="ms-more"${moreOpen ? ' open' : ''}><summary style="cursor:pointer;padding:12px 4px;font-weight:600">더 보기</summary><div style="padding-top:8px">${rest.map(key => part[key]).join('')}</div></details>`;
    root().innerHTML = `<div class="flex items-center justify-between gap-3 mb-4"><div style="font-size:18px;font-weight:700">${esc(school.schoolName)}</div>${openDepts.length ? '<button class="btn btn-primary" id="ms-room">부서실 가기</button>' : ''}</div>` + html;
    document.getElementById('ms-more').ontoggle = e => { moreOpen = e.target.open; };
    bindLeave();
    const on = (attr, fn) => root().querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b, b.dataset[attr]); });
    const nameOf = (rows, id) => (rows.find(x => x.id === id) || {}).name || '';
    on('approve', (b, uid) => run(b, () => net().call('reviewJoin', { uid, approve: true, deptId: joinDept[uid] || '' }), '승인했습니다.'));
    on('reject', (b, uid) => { if (window.confirm(`${nameOf(requests, uid)} 선생님의 신청을 거절할까요?`)) run(b, () => net().call('reviewJoin', { uid, approve: false }), '거절했습니다.'); });
    on('remove', (b, uid) => { if (window.confirm(`${nameOf(members, uid)} 선생님을 학교에서 내보낼까요?\n\n바로 학교 자료를 볼 수 없게 됩니다. 쓴 글은 학교에 남습니다.`)) run(b, () => net().call('removeMember', { uid }), '내보냈습니다.'); });
    on('manager', (b, uid) => {
      const target = members.find(x => x.id === uid), next = !target.isManager;
      if (window.confirm(next ? `${target.name} 선생님을 학교 관리자로 지정할까요?\n\n가입 승인과 내보내기를 할 수 있게 됩니다.` : `${target.name} 선생님의 관리자 권한을 해제할까요?`)) run(b, () => net().call('setManager', { uid, isManager: next }), '변경했습니다.');
    });
    on('leader', (b, uid) => {
      const target = members.find(x => x.id === uid), next = !target.isLeader;
      if (window.confirm(next ? `${target.name} 선생님을 교장·교감으로 지정할까요?\n\n모든 부서의 공지와 업무를 볼 수 있게 됩니다. 고칠 수는 없습니다.` : `${target.name} 선생님의 교장·교감 권한을 해제할까요?`)) run(b, () => net().call('setLeader', { uid, isLeader: next }), '변경했습니다.');
    });
    on('refuse', (b, uid) => { if (window.confirm(`${nameOf(recoveries, uid)} 선생님의 관리 되찾기 신청을 거절할까요?`)) run(b, () => net().call('rejectRecovery', { uid }), '거절했습니다.'); });
    on('dept', (b, id) => openDeptModal(id));
    on('place', (b, id) => openRoomForm(specials.find(r => r.id === id)));
    on('shelve', (b, id) => {
      const r = specials.find(x => x.id === id);
      if (r.archived || window.confirm(`${r.name}을(를) 보관할까요?\n\n새 예약을 받지 않고 예약판에서 사라집니다. 언제든 다시 열 수 있습니다.`)) run(b, () => net().call('archiveSpecialRoom', { roomId: r.id, archived: !r.archived }), '변경했습니다.');
    });
    root().querySelectorAll('[data-join-dept]').forEach(el => { el.onchange = () => { joinDept[el.dataset.joinDept] = el.value; }; });
    if (deptModal) drawDeptModal();
    const click = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = () => fn(el); };
    click('ms-new-code', b => run(b, async () => { const r = await net().call('createInvite'); if (r) { invite = r; drawSchool(); } return r; }, '새 코드를 만들었습니다.'));
    click('ms-revoke', b => { if (window.confirm('지금 쓰는 초대 코드를 막을까요?')) run(b, async () => { const r = await net().call('revokeInvite'); if (r) { invite = null; drawSchool(); } return r; }, '초대 코드를 막았습니다.'); });
    click('ms-recover', b => {
      if (myRecovery) { if (window.confirm('되찾기 신청을 취소할까요?')) run(b, () => net().call('cancelRecovery'), '신청을 취소했습니다.'); return; }
      if (window.confirm(RECOVER)) run(b, () => net().call('requestRecovery'), '학교 관리 되찾기를 신청했습니다.');
    });
    click('ms-rename', () => openRename(me.name));
    click('ms-room', () => window.navigateTo('dept_room'));
    click('ms-new-dept', () => openDeptForm(null));
    click('ms-new-room', () => openRoomForm(null));
    click('ms-copy', b => run(b, async () => { await navigator.clipboard.writeText(`[${school.schoolName}] 쌤포트 초대 코드: ${invite.code}\n쌤포트에 로그인하고 ‘우리 학교’에서 이 코드를 넣어 주세요. ${new Date(invite.expiresAt).toLocaleDateString('ko-KR')}까지 쓸 수 있습니다.`); return true; }, '복사했습니다. 교내 메신저에 붙여 넣어 주세요.'));
  }

  function openRename(name) {
    const modal = window.showModal(`
      <div class="modal-header"><div class="modal-title">이름 바꾸기</div><button class="modal-close" data-close aria-label="닫기">×</button></div>
      <form id="ms-rename-form"><div class="modal-body"><div class="form-row"><label for="ms-rename-name">선생님 이름</label><input class="input" id="ms-rename-name" maxlength="20" value="${esc(name)}"></div>
        <div class="settings-note">같은 학교 선생님에게 보이는 이름입니다. 바꾼 기록은 학교 관리자가 볼 수 있습니다.</div>
      </div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="ms-rename-ok">바꾸기</button></div></form>`);
    document.getElementById('ms-rename-form').onsubmit = e => {
      e.preventDefault();
      run(document.getElementById('ms-rename-ok'), async () => {
        const result = await net().call('renameSelf', { name: document.getElementById('ms-rename-name').value });
        if (result) modal.close();
        return result;
      }, '이름을 바꿨습니다.');
    };
  }

  function openDeptForm(d) {
    const modal = window.showModal(`
      <div class="modal-header"><div class="modal-title">${d ? '부서 이름 바꾸기' : '부서 만들기'}</div><button class="modal-close" data-close aria-label="닫기">×</button></div>
      <form id="ms-dept-form"><div class="modal-body">
        <div class="form-row"><label for="ms-dept-name">이름</label><input class="input" id="ms-dept-name" maxlength="30" placeholder="예: 연구부, 2학년 교무실" value="${esc(d ? d.name : '')}"></div>
        <div class="form-row"><label for="ms-dept-kind">종류</label><select class="input" id="ms-dept-kind">${kindOrder.map(k => `<option value="${k}"${d && d.kind === k ? ' selected' : ''}>${KINDS[k]}</option>`).join('')}</select></div>
      </div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="ms-dept-save">${d ? '저장' : '만들기'}</button></div></form>`);
    document.getElementById('ms-dept-form').onsubmit = e => {
      e.preventDefault();
      run(document.getElementById('ms-dept-save'), async () => {
        const result = await net().call('saveDepartment', { deptId: d ? d.id : '', name: document.getElementById('ms-dept-name').value, kind: document.getElementById('ms-dept-kind').value });
        if (result) modal.close();
        return result;
      }, d ? '저장했습니다.' : '부서를 만들었습니다.');
    };
  }

  function openRoomForm(r) {
    const picked = r ? r.slots : ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'after'];
    const modal = window.showModal(`
      <div class="modal-header"><div class="modal-title">${r ? '특별실 고치기' : '특별실 만들기'}</div><button class="modal-close" data-close aria-label="닫기">×</button></div>
      <form id="ms-room-form"><div class="modal-body" style="max-height:62vh;overflow:auto">
        <div class="form-row"><label for="ms-room-name">이름</label><input class="input" id="ms-room-name" maxlength="30" placeholder="예: 과학실, 컴퓨터실 2" value="${esc(r ? r.name : '')}"></div>
        <div class="form-row"><label for="ms-room-note">안내 (비워 둬도 됩니다)</label><input class="input" id="ms-room-note" maxlength="100" placeholder="예: 3층, 30명, 열쇠는 교무실" value="${esc(r ? r.note : '')}"></div>
        <fieldset style="border:0;padding:0;margin:0"><legend style="margin-bottom:6px">예약할 수 있는 시간</legend><div class="flex flex-wrap gap-3">${Object.entries(net().slots).map(([k, label]) => `<label class="flex items-center gap-2"><input type="checkbox" name="ms-room-slot" value="${k}"${picked.includes(k) ? ' checked' : ''}> ${label}</label>`).join('')}</div></fieldset>
        ${r ? '<div class="settings-note" style="margin-top:10px">시간을 빼도 이미 잡힌 예약은 남습니다.</div>' : ''}
      </div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="ms-room-save">${r ? '저장' : '만들기'}</button></div></form>`);
    document.getElementById('ms-room-form').onsubmit = e => {
      e.preventDefault();
      run(document.getElementById('ms-room-save'), async () => {
        const result = await net().call('saveSpecialRoom', { roomId: r ? r.id : '', name: document.getElementById('ms-room-name').value, note: document.getElementById('ms-room-note').value,
          slots: [...document.querySelectorAll('[name="ms-room-slot"]:checked')].map(x => x.value) });
        if (result) modal.close();
        return result;
      }, r ? '저장했습니다.' : '특별실을 만들었습니다.');
    };
  }

  function openDeptModal(id) {
    const modal = window.showModal('<div class="modal-header"><div class="modal-title">부서 관리</div><button class="modal-close" data-close aria-label="닫기">×</button></div><div class="modal-body" id="ms-dept-box" style="max-height:60vh;overflow:auto"></div>', () => { deptModal = null; });
    deptModal = { id, close: modal.close };
    drawDeptModal();
  }

  // 다른 사람이 바꾼 내용도 열린 창에 바로 반영한다.
  function drawDeptModal() {
    const box = document.getElementById('ms-dept-box'), d = depts.find(x => x.id === deptModal.id), me = members.find(m => m.id === net().user().uid) || {};
    const manager = !!me.isManager;
    if (!box || !d || !(manager || (me.depts && me.depts[d.id] === 'head' && !d.archived))) { deptModal.close(); return; }
    const picked = (document.getElementById('ms-dept-add') || {}).value;
    const inside = members.filter(m => m.depts[d.id]).sort((a, b) => (b.depts[d.id] === 'head') - (a.depts[d.id] === 'head') || byName(a, b)), outside = members.filter(m => !m.depts[d.id]);
    box.innerHTML = `<div style="font-size:17px;font-weight:700" class="mb-3">${esc(d.name)}</div>
      ${d.archived ? '<div class="settings-note mb-3">보관한 부서입니다. 부서원은 지난 기록을 볼 수 있지만 새로 쓸 수 없습니다.</div>' : (outside.length ? `<div class="flex gap-2 mb-3"><select class="input" id="ms-dept-add" aria-label="넣을 선생님">${outside.map(m => `<option value="${esc(m.id)}"${picked === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select><button class="btn btn-primary" id="ms-dept-add-ok" style="flex:0 0 auto">계원으로 넣기</button>${me.isManager ? '<button class="btn btn-primary" id="ms-dept-head-ok" style="flex:0 0 auto">부장으로 넣기</button>' : ''}</div>` : '')}
      ${inside.map(m => {
        const head = m.depts[d.id] === 'head';
        return `<div class="flex items-center justify-between gap-3 flex-wrap" style="padding:10px 0;border-top:1px solid var(--border)"><div><b>${esc(m.name)}</b> <span class="badge ${head ? 'badge-accent' : 'badge-gray'}">${head ? '부장' : '계원'}</span></div><div class="flex gap-2">${d.archived ? '' : (manager ? `<button class="btn btn-secondary btn-sm" data-role="${esc(m.id)}" data-next="${head ? 'member' : 'head'}">${head ? '계원으로 변경' : '부장으로 지정'}</button>` : '') + (manager || !head ? `<button class="btn btn-secondary btn-sm" data-role="${esc(m.id)}" data-next="">부서에서 빼기</button>` : '')}</div></div>`;
      }).join('') || '<div class="settings-note">아직 부서원이 없습니다.</div>'}
      ${manager ? `<div class="settings-actions"><button class="btn btn-secondary btn-sm" id="ms-dept-rename">이름 바꾸기</button><button class="btn btn-secondary btn-sm" id="ms-dept-archive">${d.archived ? '다시 열기' : '부서 보관'}</button></div>` : ''}`;
    const role = (button, uid, next, done) => run(button, () => net().call('setDeptMember', { deptId: d.id, uid, role: next }), done);
    box.querySelectorAll('[data-role]').forEach(b => { b.onclick = () => {
      const target = members.find(m => m.id === b.dataset.role), next = b.dataset.next;
      if (next || window.confirm(`${target.name} 선생님을 ${d.name}에서 뺄까요?\n\n이 부서의 공지와 업무를 볼 수 없게 됩니다. 학교에는 그대로 남습니다.`)) role(b, target.id, next, '변경했습니다.');
    }; });
    const click = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = () => fn(el); };
    click('ms-dept-head-ok', b => role(b, document.getElementById('ms-dept-add').value, 'head', '부장으로 넣었습니다.'));
    click('ms-dept-add-ok', b => role(b, document.getElementById('ms-dept-add').value, 'member', '부서에 넣었습니다.'));
    click('ms-dept-rename', () => openDeptForm(d));
    click('ms-dept-archive', b => {
      if (d.archived || window.confirm(`${d.name}을(를) 보관할까요?\n\n지난 기록은 볼 수 있지만 새로 쓸 수 없습니다. 언제든 다시 열 수 있습니다.`)) run(b, () => net().call('archiveDepartment', { deptId: d.id, archived: !d.archived }), '변경했습니다.');
    });
  }

  function bindLeave() {
    document.getElementById('ms-leave').onclick = e => {
      if (window.confirm(`${school.schoolName}에서 나갈까요?\n\n학교 자료를 볼 수 없게 됩니다. 내 PC의 개인 자료는 그대로 남습니다.`)) run(e.target, () => net().call('leaveSchool'), '학교에서 나왔습니다.');
    };
  }

  window.registerPage('my_school', { render, init });
})();
