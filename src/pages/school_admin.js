(function () {
  'use strict';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const isAdmin = () => !!(window.appAuthGetState && window.appAuthGetState().isAdmin);

  async function render(container) {
    container.innerHTML = `<div class="page-wrap"><div class="page-header"><h1 class="page-header-title">학교 개설 관리</h1></div><div id="school-admin">${isAdmin() ? '<div class="settings-note">불러오는 중…</div>' : '<section class="card settings-card"><div class="settings-note">쌤포트 운영자만 볼 수 있습니다.</div></section>'}</div></div>`;
  }

  async function init() {
    const root = document.getElementById('school-admin');
    if (!root || !isAdmin()) return;
    let apps, schools;
    try {
      [apps, schools] = await Promise.all([window.schoolNet.applications(), window.schoolNet.schools()]);
    } catch (_) {
      root.innerHTML = '<section class="card settings-card"><div class="settings-note">불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</div></section>';
      return;
    }
    const early = a => a.kind === 'recover' && a.availableAt.toMillis() > Date.now();
    const line = 'style="padding:14px 0;border-top:1px solid var(--border)"';
    root.innerHTML = `<section class="card settings-card mb-4"><div class="settings-title">개설 신청 ${apps.length}건</div>
      <div class="settings-note mb-3">아래 <b>대표번호</b>(NEIS 공개 정보)로 직접 전화해 재직과 관리자 역할을 확인한 뒤 승인하세요. 신청자가 알려준 번호로 확인하면 안 됩니다.</div>
      ${apps.map(a => `<div ${line}><b>${esc(a.schoolName)}</b> <span class="settings-note">${esc(a.schoolAddress)}</span>
        <div>대표번호 <b>${esc(a.schoolPhone || '정보 없음 (학교 홈페이지에서 확인)')}</b></div>
        <div class="settings-note">신청자 ${esc(a.applicantName)} · ${esc(a.position || '맡은 일 미입력')} · ${esc(a.applicantEmail)}</div>
        ${a.kind === 'recover' ? `<div style="margin-top:6px"><span class="badge badge-warning">관리 되찾기</span> 이미 열린 학교입니다. 지금 관리자가 정말 없는지, 신청자에게 관리를 맡겨도 되는지 학교에 확인하세요.${early(a) ? ` <b>${a.availableAt.toDate().toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}부터 승인할 수 있습니다.</b>` : ''}</div>` : ''}
        <div class="settings-actions"><button class="btn btn-secondary btn-sm" data-no="${esc(a.id)}">거절</button><button class="btn btn-primary btn-sm" data-ok="${esc(a.id)}"${early(a) ? ' disabled' : ''}>전화로 확인했고, 승인합니다</button></div></div>`).join('') || '<div class="settings-note">기다리는 신청이 없습니다.</div>'}</section>
      <section class="card settings-card"><div class="settings-title">열린 학교 ${schools.length}곳</div>
      <div class="settings-note mb-3">운영자도 학교 안의 사람과 부서 내용은 볼 수 없습니다. 문제가 있을 때 학교 전체를 멈출 수만 있습니다.</div>
      ${schools.map(s => `<div ${line} class="flex items-center justify-between gap-3"><div><b>${esc(s.name)}</b> <span class="badge ${s.status === 'active' ? 'badge-success' : 'badge-danger'}">${s.status === 'active' ? '사용 중' : '멈춤'}</span></div>
        <button class="btn btn-secondary btn-sm" data-school="${esc(s.id)}" data-active="${s.status !== 'active'}">${s.status === 'active' ? '사용 멈추기' : '다시 열기'}</button></div>`).join('')}</section>`;
    const act = (button, question, action, payload, done) => {
      button.onclick = async () => {
        if (!window.confirm(question)) return;
        button.disabled = true;
        try {
          if (await window.schoolNet.call(action, payload)) { window.toast(done, 'success'); await init(); return; }
        } catch (error) { window.toast(error.message, 'error', 5000); }
        button.disabled = false;
      };
    };
    const app = id => apps.find(a => a.id === id), school = id => schools.find(s => s.id === id);
    root.querySelectorAll('[data-ok]').forEach(b => act(b, app(b.dataset.ok).kind === 'recover' ? `${app(b.dataset.ok).applicantName} 선생님을 ${app(b.dataset.ok).schoolName}의 관리자로 지정할까요?\n\n지금 관리자의 권한은 그대로 남습니다.` : `${app(b.dataset.ok).schoolName}을(를) 열고 ${app(b.dataset.ok).applicantName} 선생님을 첫 관리자로 지정할까요?`, 'reviewSchool', { applicantUid: b.dataset.ok, approve: true }, '승인했습니다.'));
    root.querySelectorAll('[data-no]').forEach(b => act(b, `${app(b.dataset.no).schoolName} 신청을 거절할까요?`, 'reviewSchool', { applicantUid: b.dataset.no, approve: false }, '거절했습니다.'));
    root.querySelectorAll('[data-school]').forEach(b => {
      const active = b.dataset.active === 'true';
      act(b, active ? `${school(b.dataset.school).name}을(를) 다시 열까요?` : `${school(b.dataset.school).name}의 사용을 멈출까요?\n\n이 학교 선생님 모두가 학교 자료를 볼 수 없게 됩니다.`, 'setSchoolStatus', { schoolId: b.dataset.school, active }, '변경했습니다.');
    });
  }

  window.registerPage('school_admin', { render, init });
})();
