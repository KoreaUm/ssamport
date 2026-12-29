(function () {
  'use strict';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const isAdmin = () => !!(window.appAuthGetState && window.appAuthGetState().isAdmin);

  async function render(container) {
    container.innerHTML = `<div class="page-wrap"><div class="page-header"><h1 class="page-header-title">학교 코드 관리</h1></div><div id="school-admin">${isAdmin() ? '<div class="settings-note">불러오는 중…</div>' : '<section class="card settings-card"><div class="settings-note">쌤포트 운영자만 볼 수 있습니다.</div></section>'}</div></div>`;
  }

  async function init() {
    const root = document.getElementById('school-admin');
    if (!root || !isAdmin()) return;
    let apps, schools, codes;
    try {
      [apps, schools, codes] = await Promise.all([window.schoolNet.applications(), window.schoolNet.schools(), window.schoolNet.schoolCodes()]);
    } catch (_) {
      root.innerHTML = '<section class="card settings-card"><div class="settings-note">불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</div></section>';
      return;
    }
    const day = value => new Date(value).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
    const early = a => a.availableAt.toMillis() > Date.now();
    const line = 'style="padding:14px 0;border-top:1px solid var(--border)"';
    root.innerHTML = `<section class="card settings-card mb-4"><div class="settings-title">학교 코드 만들기</div>
      <div class="settings-note mb-3">요청한 학교를 찾아 코드를 만들고 그 선생님께 보내 주세요. 코드를 처음 넣은 선생님이 학교 관리자가 되어 부서를 직접 만듭니다.</div>
      <form id="sa-search" class="form-row row-2"><div><label for="sa-q">학교 이름</label><input class="input" id="sa-q" placeholder="예: 한국고등학교, 대전 중앙초"></div>
        <div style="flex:0 0 auto"><button class="btn btn-primary" id="sa-search-ok">검색</button></div></form><div id="sa-box"></div>
      ${codes.length ? `<div style="margin-top:16px;font-weight:600">아직 쓰지 않은 코드 ${codes.length}개</div>${codes.map(c => `<div ${line} class="flex items-center justify-between gap-3"><div><b>${esc(c.schoolName)}</b> <span class="settings-note">${c.expiresAt.toMillis() > Date.now() ? `${day(c.expiresAt.toMillis())}까지` : '기간 지남'}</span></div><button class="btn btn-secondary btn-sm" data-revoke="${esc(c.id)}">취소</button></div>`).join('')}` : ''}</section>
      ${apps.length ? `<section class="card settings-card mb-4"><div class="settings-title">학교 관리 되찾기 신청 ${apps.length}건</div>
      <div class="settings-note mb-3">이미 열린 학교입니다. 아래 <b>대표번호</b>(NEIS 공개 정보)로 직접 전화해 지금 관리자가 정말 없는지, 신청자에게 관리를 맡겨도 되는지 확인하세요. 신청자가 알려준 번호로 확인하면 안 됩니다.</div>
      ${apps.map(a => `<div ${line}><b>${esc(a.schoolName)}</b> <span class="settings-note">${esc(a.schoolAddress)}</span>
        <div>대표번호 <b>${esc(a.schoolPhone || '정보 없음 (학교 홈페이지에서 확인)')}</b></div>
        <div class="settings-note">신청자 ${esc(a.applicantName)} · ${esc(a.applicantEmail)}</div>
        ${early(a) ? `<b>${a.availableAt.toDate().toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}부터 승인할 수 있습니다.</b>` : ''}
        <div class="settings-actions"><button class="btn btn-secondary btn-sm" data-no="${esc(a.id)}">거절</button><button class="btn btn-primary btn-sm" data-ok="${esc(a.id)}"${early(a) ? ' disabled' : ''}>전화로 확인했고, 승인합니다</button></div></div>`).join('')}</section>` : ''}
      <section class="card settings-card"><div class="settings-title">열린 학교 ${schools.length}곳</div>
      <div class="settings-note mb-3">운영자도 학교 안의 사람과 부서 내용은 볼 수 없습니다. 문제가 있을 때 학교 전체를 멈출 수만 있습니다.</div>
      ${schools.map(s => `<div ${line} class="flex items-center justify-between gap-3"><div><b>${esc(s.name)}</b> <span class="badge ${s.status === 'active' ? 'badge-success' : 'badge-danger'}">${s.status === 'active' ? '사용 중' : '멈춤'}</span></div>
        <button class="btn btn-secondary btn-sm" data-school="${esc(s.id)}" data-active="${s.status !== 'active'}">${s.status === 'active' ? '사용 멈추기' : '다시 열기'}</button></div>`).join('')}</section>`;
    const act = (button, question, action, payload, done) => {
      button.onclick = async () => {
        if (!window.confirm(question)) return;
        button.disabled = true;
        try {
          if (await window.schoolNet.call(action, payload)) {
            window.toast(done, 'success');
            await init();
            return;
          }
        } catch (error) { window.toast(error.message, 'error', 5000); }
        button.disabled = false;
      };
    };
    const app = id => apps.find(a => a.id === id), school = id => schools.find(s => s.id === id);
    root.querySelectorAll('[data-ok]').forEach(b => act(b, `${app(b.dataset.ok).applicantName} 선생님을 ${app(b.dataset.ok).schoolName}의 관리자로 지정할까요?\n\n지금 관리자의 권한은 그대로 남습니다.`, 'reviewRecovery', { applicantUid: b.dataset.ok, approve: true }, '승인했습니다.'));
    root.querySelectorAll('[data-no]').forEach(b => act(b, `${app(b.dataset.no).schoolName} 신청을 거절할까요?`, 'reviewRecovery', { applicantUid: b.dataset.no, approve: false }, '거절했습니다.'));
    root.querySelectorAll('[data-revoke]').forEach(b => act(b, `${codes.find(c => c.id === b.dataset.revoke).schoolName}의 학교 코드를 취소할까요?`, 'revokeSchoolCode', { schoolId: b.dataset.revoke }, '취소했습니다.'));
    document.getElementById('sa-search').onsubmit = async event => {
      event.preventDefault();
      const button = document.getElementById('sa-search-ok'), q = document.getElementById('sa-q').value.trim(), box = document.getElementById('sa-box');
      if (q.length < 2) { box.innerHTML = '<div class="settings-note">학교 이름을 두 글자 이상 적어 주세요.</div>'; return; }
      button.disabled = true;
      const found = await window.api.neisSearchSchools(q).catch(() => []);
      button.disabled = false;
      // 이름이 같은 학교가 있어 주소를 함께 보여 준다.
      box.innerHTML = found.length ? `<div class="settings-note mb-3">학교를 눌러 주세요.${found.length > 4 ? ' 목록에 없으면 ‘대전 중앙초’처럼 지역을 앞에 붙이거나 이름을 더 길게 적어 주세요.' : ''}</div><div style="max-height:320px;overflow:auto">${found.map((s, i) => `<button type="button" class="btn btn-secondary" data-pick="${i}" style="display:block;width:100%;height:auto;text-align:left;margin-bottom:8px;padding:12px 14px;white-space:normal"><b>${esc(s.schoolName)}</b><div class="settings-note">${esc(s.address)}</div></button>`).join('')}</div>`
        : '<div class="settings-note">검색 결과가 없습니다. 줄이지 않은 학교 이름으로 다시 찾아보거나 인터넷 연결을 확인해 주세요.</div>';
      box.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => drawIssue(box, found[Number(b.dataset.pick)], schools); });
    };
    root.querySelectorAll('[data-school]').forEach(b => {
      const active = b.dataset.active === 'true';
      act(b, active ? `${school(b.dataset.school).name}을(를) 다시 열까요?` : `${school(b.dataset.school).name}의 사용을 멈출까요?\n\n이 학교 선생님 모두가 학교 자료를 볼 수 없게 됩니다.`, 'setSchoolStatus', { schoolId: b.dataset.school, active }, '변경했습니다.');
    });
  }

  function drawIssue(box, s, schools) {
    const opened = schools.some(x => x.id === `${s.eduCode}_${s.schoolCode}`);
    box.innerHTML = `<div style="padding:16px;border:1px solid var(--border);border-radius:14px"><b style="font-size:16px">${esc(s.schoolName)}</b><div class="settings-note">${esc(s.address)}</div>
      <div style="margin:10px 0">대표번호 <b style="user-select:text">${esc(s.phone || '정보 없음 (학교 홈페이지에서 확인)')}</b></div>
      <div class="settings-note">${opened ? '<b>이미 열려 있는 학교입니다.</b> 쓰고 있는 선생님이 있다면 그 학교 관리자에게 초대 코드를 받으라고 안내해 주세요. 관리할 분이 아무도 없을 때만 코드를 만드세요. 코드를 넣어도 사흘 뒤 승인해야 관리자가 됩니다.' : '코드를 요청한 사람이 정말 이 학교 선생님인지 <b>위 대표번호</b>로 확인한 뒤 만들어 주세요. 요청한 사람이 알려 준 번호로 확인하면 안 됩니다.'}</div>
      <div class="settings-actions"><button type="button" class="btn btn-primary" id="sa-issue">확인했고, 학교 코드를 만듭니다</button></div></div>`;
    document.getElementById('sa-issue').onclick = async event => {
      event.target.disabled = true;
      let made = null;
      try { made = await window.schoolNet.call('issueSchoolCode', { eduCode: s.eduCode, schoolCode: s.schoolCode }); } catch (error) { window.toast(error.message, 'error', 5000); }
      if (!made) { event.target.disabled = false; return; }
      await init(); // 쓰지 않은 코드 목록을 새로 받는다
      const until = new Date(made.expiresAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }), next = document.getElementById('sa-box');
      if (!next) return;
      next.innerHTML = `<div style="padding:16px;border:1px solid var(--accent);border-radius:14px;background:var(--accent-l)"><div>${esc(made.schoolName)} 학교 코드</div>
        <div class="flex items-center gap-3 flex-wrap" style="margin:8px 0"><b id="sa-code" style="font-size:24px;letter-spacing:.06em;user-select:text">${esc(made.code)}</b><button type="button" class="btn btn-primary btn-sm" id="sa-copy">안내 문구 복사</button></div>
        <div class="settings-note">${until}까지 한 번만 쓸 수 있습니다. 이 화면을 벗어나면 다시 볼 수 없으니 지금 복사해 주세요. 요청한 선생님께만 보내 주세요.</div></div>`;
      document.getElementById('sa-copy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(`[${made.schoolName}] 쌤포트 학교 코드: ${made.code}\n쌤포트에 로그인하고 ‘부서실 → 우리 학교’에서 이 코드를 넣어 주세요. 처음 넣은 선생님이 학교 관리자가 되어 부서를 만들고 다른 선생님을 초대합니다.\n${until}까지 한 번만 쓸 수 있으니 다른 분께 전달하지 말아 주세요.`);
          window.toast('복사했습니다. 요청한 선생님께 보내 주세요.', 'success');
        } catch (_) { window.toast('복사하지 못했습니다. 코드를 직접 적어 주세요.', 'error'); }
      };
    };
  }

  window.registerPage('school_admin', { render, init });
})();
