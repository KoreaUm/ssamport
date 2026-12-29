(function () {
const MODEL_OPTIONS = {
  claude: [
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
    { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  ],
  gemini: [
    { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  ],
  groq: [
    { value: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (무료)' },
    { value: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (무료)' },
  ],
  openrouter: [
    { value: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (무료)' },
    { value: 'google/gemma-4-26b-a4b-it:free', label: 'Gemma 4 26B (무료)' },
    { value: 'nvidia/nemotron-3-super-120b-a12b:free', label: 'Nemotron 3 Super 120B (무료)' },
  ],
};

// 메뉴 화면 목록과 기본 묶음은 index.html(왼쪽 메뉴)과 한곳에서 정해 같이 쓴다.
const MENU_PAGE_OPTIONS = (window.APP_MENU_DEFAULTS && window.APP_MENU_DEFAULTS.pages || []).map((item) => ({ key: item.key, label: item.label }));
const DEFAULT_MENU_GROUPS = (window.APP_MENU_DEFAULTS && window.APP_MENU_DEFAULTS.groups || [{ key: 'settings', label: '설정', items: ['settings'] }])
  .map((group) => ({ key: group.key, label: group.label, items: group.items.slice() }));

const DEFAULT_SHORTCUTS = [
  { type: 'url', label: 'NEIS', value: 'https://neis.go.kr' },
  { type: 'url', label: 'K-에듀파인', value: 'https://klef.jne.go.kr' },
];

let schoolResults = [];
let comciganSchoolResults = [];
let menuConfigState = cloneMenuGroups(DEFAULT_MENU_GROUPS);
let shortcutState = cloneShortcuts(DEFAULT_SHORTCUTS);
let subjectColorState = {};
let menuAutosaveTimer = null;
let shortcutAutosaveTimer = null;

// 설정은 묶음별로 나눠 한 번에 하나만 보여 준다. 새 설정 카드를 만들면 여기 sections에 추가한다.
const SETTINGS_TABS = [
  { key: 'school', label: '학교와 학급', sections: ['settings-onboarding-link', 'settings-class', 'settings-neis'] },
  { key: 'timetable', label: '학급 시간표', sections: ['settings-timetable', 'settings-subject-color'] },
  { key: 'menu', label: '메뉴와 바로가기', sections: ['settings-menu', 'settings-shortcuts'] },
  { key: 'ai', label: 'AI', sections: ['settings-ai'] },
  { key: 'google', label: 'Google 연동', sections: ['settings-google'] },
  { key: 'account', label: '계정', sections: ['settings-account'] },
  { key: 'app', label: '앱과 백업', sections: ['settings-app', 'settings-backup', 'settings-patch'] },
];
let lastSettingsTab = SETTINGS_TABS[0].key;

function showSettingsTab(key) {
  const tab = SETTINGS_TABS.find((item) => item.key === key) || SETTINGS_TABS[0];
  lastSettingsTab = tab.key;
  document.querySelectorAll('.settings-card').forEach((card) => {
    card.hidden = !tab.sections.includes(card.id);
  });
  document.querySelectorAll('.settings-nav button').forEach((button) => {
    button.classList.toggle('active', button.dataset.settingsTab === tab.key);
  });
}

async function render(container) {
  const settings = await api.getAllSettings();
  const appMeta = await api.getAppMeta();
  const authState = window.appAuthGetState ? window.appAuthGetState() : null;
  const savedEngine = settings.ai_engine || 'local_lite';
  const provider = ['claude', 'gemini', 'groq', 'openrouter'].includes(savedEngine) ? savedEngine : (settings.ai_provider || 'claude');
  const model = settings.ai_model || MODEL_OPTIONS[provider][0].value;
  const aiEngine = savedEngine === 'cloud' ? provider : (savedEngine === 'rule' ? 'local_lite' : savedEngine);
  const classTimetableCount = parseClassTimetableCount(settings.class_timetable_json);
  const classTimetableFileName = settings.class_timetable_file_name || '';
  const timetableSource = window.neisTimetable.sourceOf(settings);
  const classTimetableSource = settings.class_timetable_source || '';
  const classSubjects = parseClassTimetableSubjects(settings.class_timetable_json);
  const versionLabel = buildVersionLabel(appMeta);
  menuConfigState = parseMenuGroups(settings.menu_groups_config);
  // 구버전 "tools" 그룹 감지 → 즉시 기본값으로 마이그레이션
  const _hasOldTools = menuConfigState.some((g) => g.key === 'tools' && Array.isArray(g.items) && g.items.length >= 5);
  if (_hasOldTools) {
    menuConfigState = cloneMenuGroups(DEFAULT_MENU_GROUPS);
    scheduleMenuAutosave();
  }
  // 삭제된 페이지 키를 저장된 메뉴 설정에서 제거
  const _REMOVED_KEYS = new Set(['doc_deadline', 'neis_helper', 'class_budget', 'newsletter', 'efficiency']);
  const _hadRemovedKeys = menuConfigState.some((g) => g.items && g.items.some((k) => _REMOVED_KEYS.has(k)));
  if (_hadRemovedKeys) {
    menuConfigState.forEach((g) => {
      if (g.items) g.items = g.items.filter((k) => !_REMOVED_KEYS.has(k));
    });
    scheduleMenuAutosave();
  }
  shortcutState = parseShortcuts(settings.quick_links_config);
  subjectColorState = parseSubjectColors(settings.class_timetable_subject_colors, classSubjects);

  container.innerHTML = `
    <div class="page-wrap settings-page-wrap">
      <div class="page-header"><h1 class="page-header-title">설정</h1></div>

      <div class="settings-layout">
      <aside class="settings-nav">
        ${SETTINGS_TABS.map((tab) => `<button type="button" data-settings-tab="${tab.key}">${tab.label}</button>`).join('')}
      </aside>
      <div class="settings-stack">
        <section class="card settings-card" id="settings-app">
          <div class="settings-head">
            <div>
              <div class="settings-title">앱 버전</div>
              <div class="settings-note" id="app-version-label">${escapeHtml(versionLabel)}</div>
            </div>
          </div>
          ${window.nativeApi?.platform === 'win32' || window.nativeApi?.platform === 'darwin' ? `
          <div class="settings-head" style="margin-top:12px">
            <div>
              <div class="settings-title">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
                  <input type="checkbox" id="auto-launch-toggle" />
                  컴퓨터 시작 시 자동으로 실행
                </label>
              </div>
              <div class="settings-note">로그인할 때마다 쌤포트가 자동으로 켜집니다.</div>
            </div>
          </div>` : ''}
        </section>

        <section class="card settings-card" id="settings-account">
          <div class="settings-head">
            <div>
              <div class="settings-title">Firebase 계정</div>
              <div class="settings-note">${authState?.email ? `${escapeHtml(authState.email)} · ${authState.isAdmin ? '관리자' : '사용자'}` : (authState?.guest ? '로그인 없이 사용 중 (게스트 모드)' : '로그인 정보 없음')}</div>
              ${authState?.guest ? '<div class="settings-note" style="margin-top:4px">성적관리·다른 기기 동기화·공지사항은 로그인해야 사용할 수 있습니다.</div>' : ''}
            </div>
          </div>
          <div class="settings-actions">
            ${authState?.guest ? '' : '<button class="btn btn-secondary btn-sm" id="cloud-pull-btn">설정/시간표 불러오기</button><button class="btn btn-secondary btn-sm" id="cloud-push-btn">설정/시간표 동기화</button>'}
            ${authState?.isAdmin ? '<button class="btn btn-secondary btn-sm" id="open-user-management-btn">회원 관리</button><button class="btn btn-secondary btn-sm" id="open-feedback-admin-btn">피드백 관리</button>' : ''}
            ${authState?.guest || authState?.isAdmin || !authState?.email ? '' : '<button class="btn btn-danger btn-sm" id="account-delete-btn">계정 삭제</button>'}
            <button class="btn btn-primary btn-sm" id="auth-logout-btn">${authState?.guest ? '로그인하기' : '로그아웃'}</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-onboarding-link"><div class="settings-title">학교 · 담당 학급 초기 설정</div><p class="settings-note" style="margin:4px 0 12px">학교급, 학급 수, 담당 반, 교과, 날씨와 급식 학교를 설정합니다.</p><button class="btn btn-primary" onclick="navigateTo('onboarding')">초기 설정 열기 / 수정</button></section>
        <section class="card settings-card" id="settings-class">
          <div class="settings-head">
            <div class="settings-title">\uD559\uAE09 \uC815\uBCF4</div>
          </div>
          <div class="form-row row-2">
            <div><label>\uD559\uB144</label><input class="input" id="sy" value="${escapeHtml(settings.class_year || '')}" placeholder="\uC608: 3"></div>
            <div><label>\uBC18</label><input class="input" id="sn" value="${escapeHtml(settings.class_num || '')}" placeholder="\uC608: 2"></div>
          </div>
          <div class="form-row"><label>\uAD50\uC0AC\uBA85</label><input class="input" id="st" value="${escapeHtml(settings.teacher_name || '')}" placeholder="\uC608: \uC784\uC7AC\uD658"></div>
          <div class="form-row"><label>\uB0A0\uC528 \uC9C0\uC5ED</label><input class="input" id="sr" value="${escapeHtml(settings.weather_region || '\uC11C\uC6B8')}" placeholder="\uC608: \uC11C\uC6B8"></div>
          <div class="form-row"><label>\uD558\uB8E8 \uAD50\uC2DC \uC218</label><input class="input" id="spc" type="number" min="1" max="12" value="${escapeHtml(settings.period_count || '7')}" placeholder="\uC608: 7"></div>
          <div class="settings-actions">
            <button class="btn btn-primary btn-sm" id="sv-cl">\uC800\uC7A5</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-menu">
          <div class="settings-head">
            <div>
              <div class="settings-title">메뉴 구성</div>
              <div class="settings-note">\uD648\uC740 \uB300\uC2DC\uBCF4\uB4DC\uB85C \uACE0\uC815\uB418\uACE0, \uB098\uBA38\uC9C0 \uBC94\uC8FC\uB294 \uC774\uB984\uACFC \uC21C\uC11C, \uD3EC\uD568\uD560 \uBA54\uB274\uB97C \uC790\uC720\uB86D\uAC8C \uBC14\uAFC0 \uC218 \uC788\uC2B5\uB2C8\uB2E4.</div>
            </div>
          </div>
          <div id="menu-config-editor" class="menu-editor"></div>
          <div class="settings-actions">
            <button class="btn btn-secondary btn-sm" id="menu-add-group">\uBC94\uC8FC \uCD94\uAC00</button>
            <button class="btn btn-secondary btn-sm" id="menu-reset-default">\uAE30\uBCF8\uAC12 \uBCF5\uC6D0</button>
            <button class="btn btn-primary btn-sm" id="menu-save">\uBA54\uB274 \uC800\uC7A5</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-neis">
          <div class="settings-head">
            <div>
              <div class="settings-title">NEIS \uC124\uC815</div>
              <div class="settings-note">\uD559\uAD50\uB97C \uAC80\uC0C9\uD574 \uC120\uD0DD\uD558\uBA74 \uAD50\uC721\uCCAD \uCF54\uB4DC\uC640 \uD559\uAD50 \uCF54\uB4DC\uAC00 \uC790\uB3D9\uC73C\uB85C \uCC44\uC6CC\uC9D1\uB2C8\uB2E4.</div>
            </div>
          </div>
          <div class="form-row">
            <label>\uD559\uAD50 \uAC80\uC0C9</label>
            <div style="display:flex;gap:8px">
              <input class="input" id="school-keyword" placeholder="\uD559\uAD50\uBA85\uC744 \uC785\uB825\uD558\uC138\uC694">
              <button class="btn btn-secondary" id="school-search-btn">\uAC80\uC0C9</button>
            </div>
          </div>
          <div class="form-row">
            <label>\uAC80\uC0C9 \uACB0\uACFC</label>
            <select class="input" id="school-results" size="6">
              <option value="">\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.</option>
            </select>
          </div>
          <div class="form-row"><label>\uD559\uAD50 \uC774\uB984</label><input class="input" id="school-name" value="${escapeHtml(settings.school_name || '')}" placeholder="\uC608: \uCDA9\uC8FC\uCD08\uB4F1\uD559\uAD50"></div>
          <div class="settings-note" style="margin:-6px 0 8px">\uC5EC\uAE30\uC5D0 \uC800\uC7A5\uD55C \uD559\uAD50 \uC774\uB984\uC740 \uACF5\uBB38\uC11C \uC791\uC131\u00B7\uD55C\uAE00 \uC790\uB3D9 \uC11C\uC2DD \uB4F1 \uD559\uAD50\uBA85\uC774 \uD544\uC694\uD55C \uBAA8\uB4E0 \uAE30\uB2A5\uC5D0 \uC790\uB3D9\uC73C\uB85C \uC801\uC6A9\uB429\uB2C8\uB2E4.</div>
          <div class="form-row"><label>\uAD50\uC721\uCCAD \uCF54\uB4DC</label><input class="input" id="se" value="${escapeHtml(settings.edu_office_code || '')}" placeholder="\uC608: B10"></div>
          <div class="form-row"><label>\uD559\uAD50 \uCF54\uB4DC</label><input class="input" id="ss" value="${escapeHtml(settings.school_code || '')}" placeholder="\uD559\uAD50 \uCF54\uB4DC"></div>
          <div class="settings-actions">
            <button class="btn btn-primary btn-sm" id="sv-ne">\uC800\uC7A5</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-timetable">
          <div class="settings-head">
            <div>
              <div class="settings-title">\uD559\uAE09 \uC2DC\uAC04\uD45C \uAC00\uC838\uC624\uAE30</div>
              <div class="settings-note">학급 시간표를 어떤 방식으로 가져올지 선택하세요. \uB300\uC2DC\uBCF4\uB4DC \uD559\uAE09 \uC2DC\uAC04\uD45C\uC5D0 \uBC14\uB85C \uBC18\uC601\uB429\uB2C8\uB2E4.</div>
            </div>
          </div>
          <div class="form-row">
            <label>\uAC00\uC838\uC624\uAE30 \uBC29\uC2DD</label>
            <select class="input" id="timetable-source-sel" style="max-width:240px">
              <option value="neis_auto" ${timetableSource === 'neis_auto' ? 'selected' : ''}>나이스 자동 연동</option>
              <option value="neis_excel" ${timetableSource === 'neis_excel' ? 'selected' : ''}>NEIS \uC5D1\uC140 \uC5C5\uB85C\uB4DC</option>
              <option value="comcigan" ${timetableSource === 'comcigan' ? 'selected' : ''}>\uCEF4\uC2DC\uAC04\uC54C\uB9AC\uBBF8 \uC790\uB3D9 \uC5F0\uB3D9</option>
            </select>
          </div>

          <div id="timetable-neis-auto-block" style="display:${timetableSource === 'neis_auto' ? 'block' : 'none'}">
            <div class="settings-note">‘학교와 학급’에 저장한 학교와 담임 학년·반으로 이번 주 시간표를 자동으로 불러옵니다. 따로 올릴 파일이 없습니다. 내 수업 시간표는 ‘시간표 관리’에서 켤 수 있습니다.</div>
            <div class="settings-note" id="neis-auto-status" role="status" style="margin-top:8px"></div>
            <div class="settings-actions">
              <button class="btn btn-secondary btn-sm" id="neis-auto-fetch">지금 불러오기</button>
            </div>
          </div>

          <div id="timetable-neis-excel-block" style="display:${timetableSource === 'neis_excel' ? 'block' : 'none'}">
            <input type="file" id="class-timetable-file" accept=".xlsx,.xls" style="display:none">
            <div class="form-row">
              <label>\uD604\uC7AC \uC0C1\uD0DC</label>
              <div id="class-timetable-status" class="settings-note">
                ${escapeHtml(classTimetableFileName || (classTimetableCount ? `\uC5C5\uB85C\uB4DC\uB41C \uC218\uC5C5 ${classTimetableCount}\uCE78` : '\uC544\uC9C1 \uC5C5\uB85C\uB4DC\uB41C \uD559\uAE09 \uC2DC\uAC04\uD45C\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.'))}
              </div>
            </div>
            <div class="settings-actions">
              <button class="btn btn-secondary btn-sm" id="class-timetable-pick">\uC5D1\uC140 \uD30C\uC77C \uC120\uD0DD</button>
            </div>
          </div>

          <div id="timetable-comcigan-block" style="display:${timetableSource === 'comcigan' ? 'block' : 'none'}">
            <div class="settings-note" style="margin:-4px 0 10px;color:var(--danger,#c0392b)">\u26A0 \uCEF4\uC2DC\uAC04\uC54C\uB9AC\uBBF8 \uCABD\uC5D0\uC11C \uC678\uBD80 \uC811\uADFC\uC744 \uB9C9\uB294 \uBCF4\uD638 \uC7A5\uCE58\uB97C \uCD94\uAC00\uD574, \uD604\uC7AC\uB294 \uC790\uB3D9\uC73C\uB85C \uC2DC\uAC04\uD45C\uB97C \uBD88\uB7EC\uC62C \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uBCF5\uAD6C\uB420 \uB54C\uAE4C\uC9C0\uB294 \uC704\uC758 "NEIS \uC5D1\uC140 \uC5C5\uB85C\uB4DC"\uB97C \uC774\uC6A9\uD574 \uC8FC\uC138\uC694. \uC544\uB798 \uAE30\uB2A5\uC740 \uB0A8\uACA8\uB450\uC5C8\uC73C\uB2C8 \uB098\uC911\uC5D0 \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uBCF4\uC154\uB3C4 \uB429\uB2C8\uB2E4.</div>
            <div class="form-row">
              <label>\uD559\uAD50 \uAC80\uC0C9 (\uCEF4\uC2DC\uAC04\uC54C\uB9AC\uBBF8)</label>
              <div style="display:flex;gap:8px">
                <input class="input" id="comcigan-keyword" placeholder="\uD559\uAD50\uBA85\uC744 \uC785\uB825\uD558\uC138\uC694" value="${escapeHtml(settings.comcigan_school_name || '')}">
                <button class="btn btn-secondary" id="comcigan-search-btn">\uAC80\uC0C9</button>
              </div>
            </div>
            <div class="form-row">
              <label>\uAC80\uC0C9 \uACB0\uACFC</label>
              <select class="input" id="comcigan-results" size="6">
                <option value="">\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.</option>
              </select>
            </div>
            <div class="settings-note" id="comcigan-school-status">
              ${settings.comcigan_school_name ? `\uC120\uD0DD\uD55C \uD559\uAD50: ${escapeHtml(settings.comcigan_school_name)}` : '\uC120\uD0DD\uD55C \uD559\uAD50\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.'}
            </div>
            <div class="settings-note" id="comcigan-timetable-status">
              ${escapeHtml(classTimetableSource === 'comcigan' ? `\uBD88\uB7EC\uC628 \uC218\uC5C5 ${classTimetableCount}\uCE78` : '\uC544\uC9C1 \uBD88\uB7EC\uC628 \uD559\uAE09 \uC2DC\uAC04\uD45C\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.')}
            </div>
            <div class="settings-actions">
              <button class="btn btn-primary btn-sm" id="comcigan-fetch-btn">\uD559\uAE09 \uC2DC\uAC04\uD45C \uBD88\uB7EC\uC624\uAE30</button>
            </div>
          </div>
        </section>

        <section class="card settings-card" id="settings-subject-color">
          <div class="settings-head">
            <div>
              <div class="settings-title">학급 시간표 색상</div>
              <div class="settings-note">과목마다 원하는 파스텔 색을 직접 지정할 수 있습니다. 대시보드 학급 시간표에 바로 반영됩니다.</div>
            </div>
          </div>
          <div id="subject-color-editor" class="menu-editor"></div>
          <div class="settings-actions">
            <button class="btn btn-secondary btn-sm" id="subject-color-reset">기본색 복원</button>
            <button class="btn btn-primary btn-sm" id="subject-color-save">색상 저장</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-ai">
          <div class="settings-head">
            <div class="settings-title">AI \uC124\uC815</div>
          </div>
          <div class="ai-engine-list">
            <label class="ai-engine-option ${aiEngine === 'local_lite' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="local_lite" ${aiEngine === 'local_lite' ? 'checked' : ''}>
              <div><b>Local AI Lite · Qwen3 4B</b><span>보안: 외부 전송 없음 · 용도: 학생/상담 기본값 · 특징: 가볍고 빠르며 한국어 품질 우수</span></div>
            </label>
            <label class="ai-engine-option ${aiEngine === 'local_basic' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="local_basic" ${aiEngine === 'local_basic' ? 'checked' : ''}>
              <div><b>Local AI Basic · Qwen3 8B</b><span>보안: 외부 전송 없음 · 용도: 더 나은 문장 품질 · 특징: 느릴 수 있음, 8GB RAM 이상 권장</span></div>
            </label>
            <label class="ai-engine-option ${aiEngine === 'local_pro' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="local_pro" ${aiEngine === 'local_pro' ? 'checked' : ''}>
              <div><b>Local AI Pro · Qwen3 14B</b><span>보안: 외부 전송 없음 · 용도: 고품질 로컬 분석 · 특징: 가장 무거움, 16GB RAM 이상 권장</span></div>
            </label>
            <label class="ai-engine-option danger ${aiEngine === 'claude' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="claude" ${aiEngine === 'claude' ? 'checked' : ''}>
              <div><b>Claude 외부 AI</b><span>보안: 외부 서버 전송 가능 · 보호: 동의 필수, 민감 페이지는 로컬 우선/익명화 · 주의: 학생정보 입력 금지 권장</span></div>
            </label>
            <label class="ai-engine-option danger ${aiEngine === 'gemini' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="gemini" ${aiEngine === 'gemini' ? 'checked' : ''}>
              <div><b>Gemini 외부 AI</b><span>보안: 외부 서버 전송 가능 · 보호: 동의 필수, 민감 페이지는 로컬 우선/익명화 · 주의: 학생정보 입력 금지 권장</span></div>
            </label>
            <label class="ai-engine-option danger ${aiEngine === 'groq' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="groq" ${aiEngine === 'groq' ? 'checked' : ''}>
              <div><b>Groq 외부 AI (무료)</b><span>보안: 외부 서버 전송 가능 · 비용: 무료 티어 제공(발급만 하면 바로 사용) · 주의: 학생정보 입력 금지 권장</span></div>
            </label>
            <label class="ai-engine-option danger ${aiEngine === 'openrouter' ? 'selected' : ''}">
              <input type="radio" name="ai-engine" value="openrouter" ${aiEngine === 'openrouter' ? 'checked' : ''}>
              <div><b>OpenRouter 외부 AI (무료)</b><span>보안: 외부 서버 전송 가능 · 비용: ":free" 모델은 무료 · 주의: 학생정보 입력 금지 권장</span></div>
            </label>
          </div>
          <div class="settings-note" style="margin-bottom:12px">AI 도우미는 모든 페이지 상단의 <b>AI 도우미</b> 버튼으로 열 수 있습니다.</div>
          <div class="ai-model-status" id="ai-model-status">AI 엔진 상태를 확인하는 중...</div>
          <div class="settings-actions" style="margin-bottom:12px">
            <button class="btn btn-primary btn-sm" id="ai-ollama-install-btn">로컬 AI 자동 설치/확인</button>
            <button class="btn btn-primary btn-sm" id="ai-engine-apply-btn">엔진 적용/확인</button>
          </div>
          <details class="ai-advanced-tools">
            <summary>고급 설정: GGUF 직접 연결</summary>
            <div class="settings-actions" style="margin-top:10px;margin-bottom:12px">
              <button class="btn btn-secondary btn-sm" id="ai-model-download-btn">모델 다운로드 페이지</button>
              <button class="btn btn-secondary btn-sm" id="ai-model-folder-btn">모델 폴더 열기</button>
              <button class="btn btn-secondary btn-sm" id="ai-model-pick-btn">모델 파일 선택</button>
              <button class="btn btn-secondary btn-sm" id="ai-runtime-download-btn">실행 엔진 다운로드</button>
              <button class="btn btn-secondary btn-sm" id="ai-runtime-folder-btn">실행 엔진 폴더</button>
            </div>
          </details>
          <div class="form-row">
            <label>외부 AI 제공업체</label>
            <select class="input" id="sp">
              <option value="claude" ${provider === 'claude' ? 'selected' : ''}>Claude (Anthropic)</option>
              <option value="gemini" ${provider === 'gemini' ? 'selected' : ''}>Gemini (Google)</option>
              <option value="groq" ${provider === 'groq' ? 'selected' : ''}>Groq (무료)</option>
              <option value="openrouter" ${provider === 'openrouter' ? 'selected' : ''}>OpenRouter (무료 모델)</option>
            </select>
          </div>
          <div class="settings-note" id="ai-key-guide">
            <div id="ai-key-guide-claude" style="${provider === 'claude' ? '' : 'display:none'}">
              <b>Claude API 키 발급 방법</b><br>
              1. 아래 버튼으로 Anthropic 콘솔 페이지를 열어 로그인(또는 회원가입)합니다.<br>
              2. 왼쪽 메뉴에서 API Keys를 선택하고 Create Key 버튼을 누릅니다.<br>
              3. 생성된 키(sk-ant-로 시작)를 복사해 아래 입력칸에 붙여넣습니다.<br>
              <button type="button" class="btn btn-secondary btn-sm" id="ai-key-link-claude" style="margin-top:6px">Anthropic API 키 발급 페이지 열기</button>
            </div>
            <div id="ai-key-guide-gemini" style="${provider === 'gemini' ? '' : 'display:none'}">
              <b>Gemini API 키 발급 방법 (무료 티어 제공)</b><br>
              1. 아래 버튼으로 Google AI Studio 페이지를 열어 구글 계정으로 로그인합니다.<br>
              2. Create API key 버튼을 눌러 키를 생성합니다.<br>
              3. 생성된 키를 복사해 아래 입력칸에 붙여넣습니다.<br>
              <button type="button" class="btn btn-secondary btn-sm" id="ai-key-link-gemini" style="margin-top:6px">Google AI Studio API 키 발급 페이지 열기</button>
            </div>
            <div id="ai-key-guide-groq" style="${provider === 'groq' ? '' : 'display:none'}">
              <b>Groq API 키 발급 방법 (무료)</b><br>
              1. 아래 버튼으로 GroqCloud 콘솔 페이지를 열어 로그인(또는 회원가입)합니다.<br>
              2. 왼쪽 메뉴에서 API Keys를 선택하고 Create API Key 버튼을 누릅니다.<br>
              3. 생성된 키(gsk_로 시작)를 복사해 아래 입력칸에 붙여넣습니다.<br>
              <button type="button" class="btn btn-secondary btn-sm" id="ai-key-link-groq" style="margin-top:6px">GroqCloud API 키 발급 페이지 열기</button>
            </div>
            <div id="ai-key-guide-openrouter" style="${provider === 'openrouter' ? '' : 'display:none'}">
              <b>OpenRouter API 키 발급 방법 (":free" 모델은 무료)</b><br>
              1. 아래 버튼으로 OpenRouter 키 발급 페이지를 열어 로그인(또는 회원가입)합니다.<br>
              2. Create Key 버튼을 눌러 키를 생성합니다.<br>
              3. 생성된 키(sk-or-v1-로 시작)를 복사해 아래 입력칸에 붙여넣습니다.<br>
              4. 모델 목록(openrouter.ai/models)에서 "free"로 검색해 마음에 드는 모델을 고른 뒤, 이름이 ":free"로 끝나는 모델 이름을 그대로 복사해 아래 "모델" 칸에 붙여넣으세요. 과금되지 않습니다.<br>
              <button type="button" class="btn btn-secondary btn-sm" id="ai-key-link-openrouter" style="margin-top:6px">OpenRouter API 키 발급 페이지 열기</button>
            </div>
          </div>
          <div class="form-row"><label>외부 AI API \uD0A4</label><input class="input" type="password" id="sk" value="${escapeHtml(settings.ai_api_key || '')}" placeholder="Claude/Gemini를 사용할 때만 입력"></div>
          <div class="form-row" id="sm-select-wrap">
            <label>\uBAA8\uB378</label>
            <select class="input" id="sm"></select>
          </div>
          <div class="form-row" id="sm-text-wrap" style="display:none">
            <label>모델 이름 (직접 입력)</label>
            <input class="input" type="text" id="sm-text" placeholder="예: google/gemma-4-31b-it:free" value="${escapeHtml(provider === 'openrouter' ? (settings.ai_model || '') : '')}">
          </div>
          <div class="settings-actions">
            <button class="btn btn-primary btn-sm" id="sv-ai">\uC800\uC7A5</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-google">
          <div class="settings-head">
            <div>
              <div class="settings-title">Google 계정 연동</div>
              <div class="settings-note">할일은 Google Tasks에 동기화하고, 일정형 마감은 Google 캘린더와 함께 사용할 수 있습니다.</div>
            </div>
          </div>

          ${settings.gcal_refresh_token ? `
          <div style="background:var(--success);color:#fff;border-radius:8px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
            <span>✅ Google 계정 연동됨</span>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-sm" style="background:rgba(255,255,255,0.2);color:#fff;border:none" id="gcal-connect">권한 다시 연결</button>
              <button class="btn btn-sm" style="background:rgba(255,255,255,0.2);color:#fff;border:none" id="gcal-disconnect">연동 해제</button>
            </div>
          </div>` : `
          <div style="background:var(--bg2,#f4f6fb);border-radius:10px;padding:14px 16px;margin-bottom:14px;font-size:14px;line-height:1.8">
            <b>사용자는 Google 계정 연결만 하면 됩니다.</b><br>
            <span style="color:var(--text2)">
              OAuth 앱 설정은 쌤포트 배포판에 포함됩니다. 선생님은 아래 버튼을 눌러 개인 Google 계정으로 로그인하고 Calendar/Tasks 권한만 허용해 주세요.
            </span>
          </div>
          <div id="gcal-status" style="font-size:13px;color:var(--text3);margin-bottom:4px">연동되지 않음</div>
          `}

          ${!settings.gcal_refresh_token ? `
          <div style="background:#fff8e1;border-radius:8px;padding:10px 14px;font-size:13px;color:#7a5c00;margin-bottom:12px">
            💡 학교 Google 계정은 기관 정책으로 차단될 수 있습니다. 가능하면 개인 Gmail 계정으로 연결해 주세요.
          </div>
          <div class="settings-actions">
            <button class="btn btn-primary" id="gcal-connect">Google 계정 연결하기</button>
          </div>` : ''}
        </section>

        <section class="card settings-card" id="settings-backup">
          <div class="settings-head">
            <div>
              <div class="settings-title">\uB370\uC774\uD130 \uBC31\uC5C5 / \uBCF5\uC6D0</div>
              <div class="settings-note">\uC5EC\uB7EC \uCEF4\uD4E8\uD130\uC5D0\uC11C \uC4F8 \uB54C\uB294 \uD55C \uCABD\uC5D0\uC11C \uBC31\uC5C5\uD55C \uD30C\uC77C\uC744 \uB2E4\uB978 \uCABD\uC5D0\uC11C \uBCF5\uC6D0\uD558\uBA74 \uC548\uC815\uC801\uC73C\uB85C \uC62E\uAE38 \uC218 \uC788\uC2B5\uB2C8\uB2E4.</div>
            </div>
          </div>
          <div class="settings-actions">
            <button class="btn btn-secondary btn-sm" id="export-backup-btn">\uBC31\uC5C5 \uC800\uC7A5</button>
            <button class="btn btn-primary btn-sm" id="import-backup-btn">\uBC31\uC5C5 \uBCF5\uC6D0</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-shortcuts">
          <div class="settings-head">
            <div>
              <div class="settings-title">\uBC14\uB85C\uAC00\uAE30</div>
              <div class="settings-note">\uC6F9\uC0AC\uC774\uD2B8 URL\uACFC \uD3F4\uB354 \uACBD\uB85C\uB97C \uC800\uC7A5\uD558\uBA74 \uD648 \uD654\uBA74\uC5D0\uC11C \uBC14\uB85C \uC5F4 \uC218 \uC788\uC2B5\uB2C8\uB2E4.</div>
            </div>
          </div>
          <div id="shortcut-editor" class="menu-editor"></div>
          <div class="settings-actions">
            <button class="btn btn-secondary btn-sm" id="shortcut-add-url">URL \uCD94\uAC00</button>
            <button class="btn btn-secondary btn-sm" id="shortcut-add-folder">\uD3F4\uB354 \uCD94\uAC00</button>
            <button class="btn btn-primary btn-sm" id="shortcut-save">\uBC14\uB85C\uAC00\uAE30 \uC800\uC7A5</button>
          </div>
        </section>

        <section class="card settings-card" id="settings-patch">
          <div class="settings-head">
            <div>
              <div class="settings-title">프로그램 패치 적용</div>
              <div class="settings-note">패치용 app.asar 파일을 고르면 프로그램이 종료된 뒤 자동으로 교체되고 다시 실행됩니다.</div>
            </div>
          </div>
          <div class="settings-actions">
            <button class="btn btn-primary btn-sm" id="apply-patch-btn">패치 적용하기</button>
          </div>
        </section>
      </div>
      </div>
    </div>
  `;

  renderModelSelect(provider, model);
  renderMenuConfigEditor();
  renderShortcutEditor();
  renderSubjectColorEditor();
  document.getElementById('subject-color-editor')?.closest('.settings-card')?.remove();
}

async function init() {
  const autosaveTimers = {};
  let currentAiEngine = document.querySelector('input[name="ai-engine"]:checked')?.value || 'local_lite';
  const selectedAiEngine = () => document.querySelector('input[name="ai-engine"]:checked')?.value || 'local_lite';
  const isExternalAiEngine = (engine) => engine === 'claude' || engine === 'gemini' || engine === 'groq' || engine === 'openrouter';
  const externalAiLabel = (engine) => engine === 'gemini' ? 'Gemini' : engine === 'groq' ? 'Groq' : engine === 'openrouter' ? 'OpenRouter' : 'Claude';
  const setAiEngineSelection = (engine) => {
    document.querySelectorAll('input[name="ai-engine"]').forEach((input) => {
      input.checked = input.value === engine;
      input.closest('.ai-engine-option')?.classList.toggle('selected', input.checked);
    });
  };
  const syncKeyGuide = (selected) => {
    ['claude', 'gemini', 'groq', 'openrouter'].forEach((key) => {
      const guide = document.getElementById(`ai-key-guide-${key}`);
      if (guide) guide.style.display = selected === key ? '' : 'none';
    });
  };
  const confirmExternalAiConsent = (engine) => {
    const label = externalAiLabel(engine);
    const bodyLines = [
      `${label}를 사용하면, 입력한 질문이나 내용이 인터넷을 통해 외부 AI 서버로 전송됩니다.`,
      '학생 이름, 성적, 상담 내용처럼 민감한 정보는 입력하지 않는 것을 권장합니다.',
      '외부로 내용을 보내지 않으려면 "Local AI"를 선택하세요. 내 컴퓨터 안에서만 실행됩니다.',
      '계속하려면 아래 입력창에 정확히 "동의합니다"를 입력하세요.',
    ];
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const modal = window.showModal(
        '<div class="modal-header">' +
        `<span class="modal-title">${escapeHtml(label)} 외부 AI 사용 동의</span>` +
        '<button class="modal-close" data-close>×</button>' +
        '</div>' +
        '<div class="modal-body" style="display:grid;gap:10px">' +
        bodyLines.map((line) => `<div>${escapeHtml(line)}</div>`).join('') +
        '<input class="input" id="ai-consent-input" type="text" placeholder="동의합니다" autocomplete="off">' +
        '</div>' +
        '<div class="modal-footer">' +
        '<button class="btn btn-secondary" data-close>취소</button>' +
        '<button class="btn btn-primary" id="ai-consent-confirm-btn">동의하고 계속</button>' +
        '</div>',
        () => settle(false)
      );
      const input = modal.el.querySelector('#ai-consent-input');
      const confirmBtn = modal.el.querySelector('#ai-consent-confirm-btn');
      confirmBtn.addEventListener('click', () => {
        const agreed = input.value.trim() === '동의합니다';
        if (!agreed) {
          toast('"동의합니다"를 정확히 입력해 주세요.', 'warning');
          return;
        }
        settle(true);
        modal.close();
      });
      input?.focus();
    });
  };
  const refreshAiStatus = async () => {
    const box = document.getElementById('ai-model-status');
    if (!box || !api.getAiEngineStatus) return;
    const status = await api.getAiEngineStatus(selectedAiEngine());
    const ready = status?.ready;
    box.className = `ai-model-status ${ready ? 'ready' : 'not-ready'}`;
    box.innerHTML = `
      <b>${escapeHtml(status?.label || 'AI 엔진')}</b>
      <span>${escapeHtml(status?.message || status?.error || '상태를 확인할 수 없습니다.')}</span>
      ${status?.modelDir ? `<small>모델 폴더: ${escapeHtml(status.modelDir)}</small>` : ''}
      ${status?.modelPath ? `<small>모델 파일: ${escapeHtml(status.modelPath)}</small>` : ''}
      ${status?.model ? `<small>Ollama 모델: ${escapeHtml(status.model)}</small>` : ''}
      ${status?.ollamaPath ? `<small>Ollama 위치: ${escapeHtml(status.ollamaPath)}</small>` : ''}
      ${status?.runtimeDir ? `<small>실행 엔진 폴더: ${escapeHtml(status.runtimeDir)}</small>` : ''}
      ${status?.runtimePath ? `<small>실행 엔진: ${escapeHtml(status.runtimePath)}</small>` : ''}
    `;
  };
  const renderOllamaProgress = (progress = {}) => {
    const box = document.getElementById('ai-model-status');
    if (!box) return;
    const percent = Number.isFinite(progress.percent) ? Math.max(0, Math.min(100, progress.percent)) : null;
    box.className = `ai-model-status ${progress.step === 'done' ? 'ready' : 'not-ready'}`;
    box.innerHTML = `
      <b>${escapeHtml(progress.step === 'done' ? '로컬 AI 준비 완료' : '로컬 AI 준비 중')}</b>
      <span>${escapeHtml(progress.message || '진행 상황을 확인하는 중입니다.')}</span>
      ${percent == null ? '' : `
        <div class="ai-progress-track"><div class="ai-progress-fill" style="width:${percent}%"></div></div>
        <small>진행률: ${percent}%</small>
      `}
      ${progress.detail ? `<small>${escapeHtml(progress.detail)}</small>` : ''}
    `;
  };
  if (window.__removeOllamaInstallProgress) window.__removeOllamaInstallProgress();
  if (api.onOllamaInstallProgress) {
    window.__removeOllamaInstallProgress = api.onOllamaInstallProgress(renderOllamaProgress);
  }
  const autosaveSetting = (id, key, options = {}) => {
    const element = document.getElementById(id);
    if (!element) return;
    const delay = options.delay || 500;
    const eventName = options.event || (element.tagName === 'SELECT' ? 'change' : 'input');
    element.addEventListener(eventName, () => {
      if (autosaveTimers[key]) clearTimeout(autosaveTimers[key]);
      autosaveTimers[key] = setTimeout(async () => {
        const value = options.read ? options.read(element) : element.value.trim();
        await api.setSetting(key, value);
        if (options.after) await options.after();
      }, delay);
    });
  };

  autosaveSetting('sy', 'class_year', { after: () => window.updateClassInfo?.() });
  autosaveSetting('sn', 'class_num', { after: () => window.updateClassInfo?.() });
  autosaveSetting('st', 'teacher_name', { after: () => window.updateClassInfo?.() });
  autosaveSetting('sr', 'weather_region');
  autosaveSetting('spc', 'period_count', { read: (el) => String(Math.min(12, Math.max(1, Number(el.value) || 7))) });
  autosaveSetting('se', 'edu_office_code');
  autosaveSetting('ss', 'school_code');
  document.querySelectorAll('input[name="ai-engine"]').forEach((input) => {
    input.addEventListener('change', async () => {
      const nextEngine = input.value;
      if (isExternalAiEngine(nextEngine) && !(await confirmExternalAiConsent(nextEngine))) {
        setAiEngineSelection(currentAiEngine);
        toast('외부 AI 사용 동의가 없어 이전 설정으로 되돌렸습니다.', 'warning', 4500);
        return;
      }
      setAiEngineSelection(nextEngine);
      currentAiEngine = nextEngine;
      await api.setSetting('ai_engine', nextEngine);
      if (isExternalAiEngine(nextEngine)) {
        await api.setSetting('ai_provider', nextEngine);
        await api.setSetting('ai_external_consent_provider', nextEngine);
        await api.setSetting('ai_external_consent_at', new Date().toISOString());
        const providerSelect = document.getElementById('sp');
        if (providerSelect) {
          providerSelect.value = nextEngine;
          await fillAiSlot(nextEngine);
          syncKeyGuide(nextEngine);
        }
      }
      await refreshAiStatus();
      toast(isExternalAiEngine(nextEngine) ? `${externalAiLabel(nextEngine)} 외부 AI 설정을 저장했습니다.` : '로컬 AI 설정을 저장했습니다. 로컬 AI는 외부 전송이 없습니다.', 'success');
    });
  });
  document.querySelectorAll('.settings-nav button').forEach((button) => {
    button.onclick = () => {
      showSettingsTab(button.dataset.settingsTab);
      document.getElementById('page-content').scrollTop = 0;
    };
  });
  const scrollTarget = window.__settingsScrollTarget;
  window.__settingsScrollTarget = null;
  const targetTab = SETTINGS_TABS.find((tab) => tab.sections.includes(scrollTarget));
  showSettingsTab(targetTab ? targetTab.key : lastSettingsTab);
  if (targetTab) {
    setTimeout(() => document.getElementById(scrollTarget)?.scrollIntoView({ block: 'start' }), 50);
  }
  document.getElementById('ai-ollama-install-btn')?.addEventListener('click', async () => {
    const engine = selectedAiEngine();
    if (isExternalAiEngine(engine)) {
      toast('로컬 AI를 선택한 뒤 자동 설치를 실행해 주세요.', 'warning');
      return;
    }
    const button = document.getElementById('ai-ollama-install-btn');
    if (button) {
      button.disabled = true;
      button.textContent = '로컬 AI 준비 중...';
    }
    const box = document.getElementById('ai-model-status');
    if (box) {
      renderOllamaProgress({
        step: 'start',
        percent: 1,
        message: 'Ollama 설치 확인, 실행, 모델 다운로드, 작동 테스트를 시작합니다. 모델 다운로드는 처음 한 번만 오래 걸립니다.'
      });
    }
    const result = await api.installOllamaAi(engine);
    if (button) {
      button.disabled = false;
      button.textContent = '로컬 AI 자동 설치/확인';
    }
    await refreshAiStatus();
    toast(result?.message || result?.error || '로컬 AI 준비 작업이 끝났습니다.', result?.success ? 'success' : 'warning', 7000);
  });
  document.getElementById('ai-model-download-btn')?.addEventListener('click', async () => {
    const engine = selectedAiEngine();
    if (isExternalAiEngine(engine)) {
      toast('로컬 AI 엔진을 선택하면 모델 다운로드 페이지를 열 수 있습니다.', 'warning');
      return;
    }
    await api.openAiModelDownload(engine);
  });
  document.getElementById('ai-model-folder-btn')?.addEventListener('click', async () => {
    await api.openAiModelFolder();
  });
  document.getElementById('ai-runtime-download-btn')?.addEventListener('click', async () => {
    if (!api.openAiRuntimeDownload) {
      toast('실행 엔진 다운로드 기능을 사용할 수 없습니다.', 'warning');
      return;
    }
    await api.openAiRuntimeDownload();
  });
  document.getElementById('ai-runtime-folder-btn')?.addEventListener('click', async () => {
    if (!api.openAiRuntimeFolder) {
      toast('실행 엔진 폴더를 열 수 없습니다.', 'warning');
      return;
    }
    await api.openAiRuntimeFolder();
  });
  document.getElementById('ai-model-pick-btn')?.addEventListener('click', async () => {
    const engine = selectedAiEngine();
    if (isExternalAiEngine(engine)) {
      toast('로컬 AI 엔진을 선택한 뒤 모델 파일을 지정해 주세요.', 'warning');
      return;
    }
    const result = await api.selectAiModelFile(engine);
    if (result?.cancelled) return;
    if (result?.error) return toast(result.error, 'error');
    await refreshAiStatus();
    toast(result?.ready ? '모델 파일을 연결했습니다.' : '모델 파일 상태를 확인해 주세요.', result?.ready ? 'success' : 'warning');
  });
  document.getElementById('ai-engine-apply-btn')?.addEventListener('click', async () => {
    const result = await api.applyAiEngine(selectedAiEngine());
    await refreshAiStatus();
    if (result?.applied) toast(result.message || 'AI 엔진이 준비되었습니다.', 'success');
    else toast(result?.message || result?.error || 'AI 엔진을 적용할 수 없습니다.', 'warning', 4500);
  });
  await refreshAiStatus();
  document.getElementById('sp')?.addEventListener('change', async (event) => {
    const provider = event.target.value;
    if (!(await confirmExternalAiConsent(provider))) {
      event.target.value = isExternalAiEngine(currentAiEngine) ? currentAiEngine : 'claude';
      toast('외부 AI 사용 동의가 없어 제공업체 변경을 취소했습니다.', 'warning', 4500);
      return;
    }
    await api.setSetting('ai_provider', provider);
    await api.setSetting('ai_engine', provider);
    await api.setSetting('ai_external_consent_provider', provider);
    await api.setSetting('ai_external_consent_at', new Date().toISOString());
    currentAiEngine = provider;
    setAiEngineSelection(provider);
    await fillAiSlot(provider);
    await refreshAiStatus();
    toast(`${externalAiLabel(provider)} 외부 AI 설정을 저장했습니다. 민감정보 입력에 주의해 주세요.`, 'success');
  });
  autosaveSetting('sk', 'ai_api_key');
  autosaveSetting('sm', 'ai_model', { event: 'change', read: (element) => element.value });

  document.getElementById('cloud-pull-btn')?.addEventListener('click', async () => {
    if (!window.pullCloudNow) return;
    const ok = await window.pullCloudNow();
    toast(ok ? '학생 정보 제외 항목만 클라우드에서 불러왔습니다.' : '불러올 클라우드 내용이 없습니다.', ok ? 'success' : 'warning');
    if (ok && window.navigateTo) {
      await window.navigateTo('settings');
      return;
    }
    if (window.updateClassInfo) await window.updateClassInfo();
  });

  document.getElementById('cloud-push-btn')?.addEventListener('click', async () => {
    if (!window.syncCloudNow) return;
    const ok = await window.syncCloudNow();
    toast(ok ? '학생 정보 제외 항목만 클라우드와 동기화했습니다.' : '동기화할 수 있는 로그인 상태가 아닙니다.', ok ? 'success' : 'warning');
  });

  document.getElementById('auth-logout-btn')?.addEventListener('click', async () => {
    if (!window.appAuthLogout) return;
    await window.appAuthLogout();
  });

  document.getElementById('account-delete-btn')?.addEventListener('click', async () => {
    try { await window.appAuthDeleteMyAccount(); } catch (error) { toast(error.message || '계정을 삭제하지 못했습니다.', 'error', 6000); }
  });

  document.getElementById('open-user-management-btn')?.addEventListener('click', () => {
    if (window.navigateTo) window.navigateTo('user_management');
  });

  const autoLaunchToggle = document.getElementById('auto-launch-toggle');
  if (autoLaunchToggle && window.nativeApi?.getAutoLaunch) {
    window.nativeApi.getAutoLaunch().then((enabled) => { autoLaunchToggle.checked = !!enabled; });
    autoLaunchToggle.addEventListener('change', async () => {
      const wanted = autoLaunchToggle.checked;
      const result = await window.nativeApi.setAutoLaunch(wanted);
      autoLaunchToggle.checked = !!result;
      toast(result === wanted ? (wanted ? '시작 시 자동 실행을 켰습니다.' : '시작 시 자동 실행을 껐습니다.') : '설정을 변경할 수 없습니다.', result === wanted ? 'success' : 'warning');
    });
  }

  document.getElementById('open-feedback-admin-btn')?.addEventListener('click', () => {
    if (window.navigateTo) window.navigateTo('feedback_admin');
  });

  document.getElementById('timetable-source-sel').onchange = async (event) => {
    const source = event.target.value;
    await api.setSetting('timetable_source', source);
    document.getElementById('timetable-neis-auto-block').style.display = source === 'neis_auto' ? 'block' : 'none';
    document.getElementById('timetable-neis-excel-block').style.display = source === 'neis_excel' ? 'block' : 'none';
    document.getElementById('timetable-comcigan-block').style.display = source === 'comcigan' ? 'block' : 'none';
    if (source === 'neis_auto') loadNeisAutoTimetable();
  };
  document.getElementById('neis-auto-fetch').onclick = () => loadNeisAutoTimetable({ force: true });
  if (document.getElementById('timetable-source-sel').value === 'neis_auto') loadNeisAutoTimetable();

  document.getElementById('comcigan-search-btn').onclick = async () => {
    const keyword = document.getElementById('comcigan-keyword').value.trim();
    if (!keyword) {
      toast('학교명을 입력하세요.', 'warning');
      return;
    }
    const select = document.getElementById('comcigan-results');
    select.innerHTML = '<option value="">검색 중...</option>';
    const result = await api.comciganSearchSchools(keyword);
    if (result?.error) {
      select.innerHTML = '<option value="">검색 결과가 없습니다.</option>';
      toast(`학교 검색 실패: ${result.error}`, 'error');
      return;
    }
    comciganSchoolResults = Array.isArray(result) ? result : [];
    if (!comciganSchoolResults.length) {
      select.innerHTML = '<option value="">검색 결과가 없습니다.</option>';
      toast('검색 결과가 없습니다.', 'warning');
      return;
    }
    select.innerHTML = comciganSchoolResults.map((school, index) =>
      `<option value="${index}">${escapeHtml(`${school.name} (${school.region})`)}</option>`
    ).join('');
    select.selectedIndex = 0;
    await applySelectedComciganSchool();
  };
  document.getElementById('comcigan-keyword').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      document.getElementById('comcigan-search-btn').click();
    }
  });
  document.getElementById('comcigan-results').onchange = applySelectedComciganSchool;
  document.getElementById('comcigan-fetch-btn').onclick = () => fetchComciganTimetable({ announceMissing: true });

  document.getElementById('sv-cl').onclick = async () => {
    await api.setSetting('class_year', document.getElementById('sy').value.trim());
    await api.setSetting('class_num', document.getElementById('sn').value.trim());
    await api.setSetting('teacher_name', document.getElementById('st').value.trim());
    await api.setSetting('weather_region', document.getElementById('sr').value.trim());
    await api.setSetting('period_count', String(Math.min(12, Math.max(1, Number(document.getElementById('spc').value) || 7))));
    toast('\uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4', 'success');
    if (typeof updateClassInfo === 'function') updateClassInfo();
    await autoFetchComciganTimetableIfReady();
  };

  document.getElementById('menu-add-group').onclick = () => {
    menuConfigState.push({
      key: `custom_${Date.now()}`,
      label: `\uC0C8 \uBC94\uC8FC ${menuConfigState.length + 1}`,
      items: [],
    });
    renderMenuConfigEditor();
    scheduleMenuAutosave();
  };

  document.getElementById('menu-reset-default').onclick = () => {
    menuConfigState = cloneMenuGroups(DEFAULT_MENU_GROUPS);
    renderMenuConfigEditor();
    scheduleMenuAutosave();
    toast('\uAE30\uBCF8 \uBA54\uB274 \uAD6C\uC131\uC744 \uBD88\uB7EC\uC654\uC2B5\uB2C8\uB2E4.', 'success');
  };

  document.getElementById('menu-save').onclick = saveMenuConfig;

  document.getElementById('school-search-btn').onclick = searchSchools;
  document.getElementById('school-keyword').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      searchSchools();
    }
  });
  document.getElementById('school-results').onchange = applySelectedSchool;

  document.getElementById('sv-ne').onclick = async () => {
    await api.setSetting('edu_office_code', document.getElementById('se').value.trim());
    await api.setSetting('school_code', document.getElementById('ss').value.trim());
    await api.setSetting('school_name', document.getElementById('school-name').value.trim());
    toast('\uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4', 'success');
  };

  document.getElementById('class-timetable-pick').onclick = () => {
    document.getElementById('class-timetable-file').click();
  };

  document.getElementById('class-timetable-file').onchange = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const base64 = arrayBufferToBase64(await file.arrayBuffer());
    const result = await api.importClassTimetableExcel({ name: file.name, data: base64 });
    if (result?.error) {
      toast(result.error, 'error');
      return;
    }
    const status = document.getElementById('class-timetable-status');
    if (status) {
      status.textContent = `${file.name} · ${result.count}칸 반영됨`;
    }
    const refreshed = await api.getAllSettings();
    await api.setSetting('class_timetable_json', refreshed.class_timetable_json || '[]');
    await api.setSetting('class_timetable_file_name', refreshed.class_timetable_file_name || file.name);
    subjectColorState = parseSubjectColors(refreshed.class_timetable_subject_colors, parseClassTimetableSubjects(refreshed.class_timetable_json));
    renderSubjectColorEditor();
    if (window.__pages?.dashboard?.refresh) await window.__pages.dashboard.refresh();
    toast('\uD559\uAE09 \uC2DC\uAC04\uD45C\uAC00 \uBC18\uC601\uB418\uC5C8\uC2B5\uB2C8\uB2E4.', 'success');
    event.target.value = '';
  };

  document.getElementById('subject-color-reset')?.addEventListener('click', () => {
    const currentSubjects = Array.from(document.querySelectorAll('.subject-color-input')).map((input) => input.dataset.subject).filter(Boolean);
    subjectColorState = buildDefaultSubjectColors(currentSubjects);
    renderSubjectColorEditor();
    api.setSetting('class_timetable_subject_colors', JSON.stringify(subjectColorState));
  });

  document.getElementById('subject-color-save')?.addEventListener('click', async () => {
    // 다른 주에만 나오는 과목에 정해 둔 색은 목록에 없어도 남긴다.
    let saved = {};
    try { saved = JSON.parse(await api.getSetting('class_timetable_subject_colors', '{}')) || {}; } catch (_) {}
    await api.setSetting('class_timetable_subject_colors', JSON.stringify({ ...saved, ...subjectColorState }));
    if (window.__pages?.dashboard?.refresh) await window.__pages.dashboard.refresh();
    toast('학급 시간표 색상을 저장했습니다.', 'success');
  });

  document.getElementById('sp').onchange = () => {
    renderModelSelect(document.getElementById('sp').value);
  };

  document.getElementById('sv-ai').onclick = async () => {
    const selectedEngine = document.querySelector('input[name="ai-engine"]:checked')?.value || 'local_lite';
    if (isExternalAiEngine(selectedEngine) && !(await confirmExternalAiConsent(selectedEngine))) {
      toast('외부 AI 사용 동의가 없어 저장하지 않았습니다.', 'warning', 4500);
      return;
    }
    await api.setSetting('ai_engine', selectedEngine);
    await api.setSetting('ai_provider', isExternalAiEngine(selectedEngine) ? selectedEngine : document.getElementById('sp').value);
    if (isExternalAiEngine(selectedEngine)) {
      await api.setSetting('ai_external_consent_provider', selectedEngine);
      await api.setSetting('ai_external_consent_at', new Date().toISOString());
    }
    await api.setSetting('ai_api_key', document.getElementById('sk').value.trim());
    await api.setSetting('ai_model', getModelSelectValue(document.getElementById('sp').value));
    toast('\uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4', 'success');
  };

  document.getElementById('ai-key-link-claude')?.addEventListener('click', () => {
    api.openUrl?.('https://console.anthropic.com/settings/keys');
  });
  document.getElementById('ai-key-link-gemini')?.addEventListener('click', () => {
    api.openUrl?.('https://aistudio.google.com/apikey');
  });
  document.getElementById('ai-key-link-groq')?.addEventListener('click', () => {
    api.openUrl?.('https://console.groq.com/keys');
  });
  document.getElementById('ai-key-link-openrouter')?.addEventListener('click', () => {
    api.openUrl?.('https://openrouter.ai/settings/keys');
  });
  document.getElementById('sp')?.addEventListener('change', (event) => {
    syncKeyGuide(event.target.value);
  });

  document.getElementById('shortcut-add-url').onclick = () => {
    shortcutState.push({ type: 'url', label: '새 웹사이트', value: 'https://' });
    renderShortcutEditor();
    scheduleShortcutAutosave();
  };

  document.getElementById('shortcut-add-folder').onclick = () => {
    shortcutState.push({ type: 'path', label: '새 폴더', value: '' });
    renderShortcutEditor();
    scheduleShortcutAutosave();
  };

  document.getElementById('shortcut-save').onclick = saveShortcuts;

  document.getElementById('export-backup-btn').onclick = async () => {
    const result = await api.exportBackup();
    if (result?.cancelled) return;
    if (result?.error) {
      toast(result.error, 'error');
      return;
    }
    toast('\uBC31\uC5C5 \uD30C\uC77C\uC744 \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4.', 'success');
  };

  document.getElementById('import-backup-btn').onclick = async () => {
    const result = await api.importBackup();
    if (result?.cancelled) return;
    if (result?.error) {
      toast(result.error, 'error');
      return;
    }
    toast('\uBC31\uC5C5\uC744 \uBCF5\uC6D0\uD588\uC2B5\uB2C8\uB2E4. \uD654\uBA74\uC744 \uC0C8\uB85C \uBD88\uB7EC\uC635\uB2C8\uB2E4.', 'success');
  };

  document.getElementById('apply-patch-btn').onclick = async () => {
    const result = await api.applyAppPatch();
    if (result?.cancelled) return;
    if (result?.error) {
      toast(result.error, 'error');
      return;
    }
    toast('패치 적용을 시작합니다. 잠시 후 프로그램이 다시 열립니다.', 'success', 3000);
  };

  // ── Google Calendar OAuth ──
  document.getElementById('gcal-connect')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('gcal-status');
    if (statusEl) { statusEl.style.color = 'var(--text2)'; statusEl.textContent = '🔄 브라우저에서 로그인 후 허용 클릭...'; }

    const result = await api.gcalOAuthStart();
    if (result?.error) {
      if (statusEl) { statusEl.style.color = 'var(--danger)'; statusEl.textContent = '❌ ' + result.error; }
      toast(result.error, 'error');
      return;
    }
    await api.setSetting('gcal_refresh_token', result.refresh_token);
    toast('Google 계정 연동 완료! 페이지를 새로고침합니다.', 'success');
    setTimeout(() => window.registerPage && window.__pages?.settings?.refresh
      ? window.__pages.settings.refresh()
      : window.navigateTo?.('settings'), 1500);
  });

  document.getElementById('gcal-disconnect')?.addEventListener('click', async () => {
    await api.setSetting('gcal_refresh_token', '');
    toast('연동이 해제되었습니다', 'success');
    setTimeout(() => window.__pages?.settings?.refresh
      ? window.__pages.settings.refresh()
      : window.navigateTo?.('settings'), 800);
  });
}

function getEffectiveMenuPageOptions() {
  const isAdmin = window.appAuthGetState ? window.appAuthGetState()?.isAdmin : false;
  const extra = isAdmin ? [{ key: 'user_management', label: '\uD68C\uC6D0 \uAD00\uB9AC' }] : [];
  return MENU_PAGE_OPTIONS.concat(extra);
}

function renderMenuConfigEditor() {
  const root = document.getElementById('menu-config-editor');
  if (!root) return;

  const allOptions = getEffectiveMenuPageOptions();
  const assigned = new Set(menuConfigState.flatMap((group) => group.items));

  root.innerHTML = menuConfigState.map((group, groupIndex) => {
    const availableOptions = allOptions
      .filter((page) => !assigned.has(page.key) || group.items.includes(page.key))
      .filter((page) => !group.items.includes(page.key))
      .map((page) => `<option value="${page.key}">${page.label}</option>`)
      .join('');

    return `
      <div class="menu-group-card">
        <div class="menu-group-toolbar">
          <div class="menu-group-toolbar-main">
            <input class="input menu-group-label" data-group-index="${groupIndex}" value="${escapeHtml(group.label)}" placeholder="\uBC94\uC8FC \uC774\uB984">
          </div>
          <div class="menu-item-actions">
            <button class="btn btn-secondary btn-xs menu-group-up" data-group-index="${groupIndex}" ${groupIndex === 0 ? 'disabled' : ''}>\uC704</button>
            <button class="btn btn-secondary btn-xs menu-group-down" data-group-index="${groupIndex}" ${groupIndex === menuConfigState.length - 1 ? 'disabled' : ''}>\uC544\uB798</button>
            <button class="btn btn-danger btn-xs menu-group-remove" data-group-index="${groupIndex}" ${menuConfigState.length === 1 ? 'disabled' : ''}>\uC0AD\uC81C</button>
          </div>
        </div>

        <div class="menu-items-list">
          ${group.items.map((itemKey, itemIndex) => {
            const item = allOptions.find((page) => page.key === itemKey);
            if (!item) return '';
            return `
              <div class="menu-item-row">
                <span class="menu-item-name">${item.label}</span>
                <div class="menu-item-actions">
                  <button class="btn btn-secondary btn-xs menu-item-up" data-group-index="${groupIndex}" data-item-index="${itemIndex}" ${itemIndex === 0 ? 'disabled' : ''}>\uC704</button>
                  <button class="btn btn-secondary btn-xs menu-item-down" data-group-index="${groupIndex}" data-item-index="${itemIndex}" ${itemIndex === group.items.length - 1 ? 'disabled' : ''}>\uC544\uB798</button>
                  <button class="btn btn-danger btn-xs menu-item-remove" data-group-index="${groupIndex}" data-item-index="${itemIndex}">\uC81C\uAC70</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="menu-add-row">
          <select class="input menu-add-select" data-group-index="${groupIndex}" style="max-width:260px">
            <option value="">\uCD94\uAC00\uD560 \uBA54\uB274 \uC120\uD0DD</option>
            ${availableOptions}
          </select>
          <button class="btn btn-secondary btn-xs menu-item-add" data-group-index="${groupIndex}">\uBA54\uB274 \uCD94\uAC00</button>
        </div>
      </div>
    `;
  }).join('');

  bindMenuConfigEvents();
}

function renderShortcutEditor() {
  const root = document.getElementById('shortcut-editor');
  if (!root) return;

  root.innerHTML = shortcutState.map((item, index) => `
    <div class="menu-group-card">
      <div class="menu-group-toolbar">
        <div class="menu-group-toolbar-main">
          <input class="input shortcut-label" data-index="${index}" value="${escapeHtml(item.label || '')}" placeholder="\uBC14\uB85C\uAC00\uAE30 \uC774\uB984">
          <select class="input shortcut-type" data-index="${index}" style="max-width:120px">
            <option value="url" ${item.type === 'url' ? 'selected' : ''}>URL</option>
            <option value="path" ${item.type === 'path' ? 'selected' : ''}>\uD3F4\uB354</option>
          </select>
        </div>
        <div class="menu-item-actions">
          <button class="btn btn-secondary btn-xs shortcut-up" data-index="${index}" ${index === 0 ? 'disabled' : ''}>\uC704</button>
          <button class="btn btn-secondary btn-xs shortcut-down" data-index="${index}" ${index === shortcutState.length - 1 ? 'disabled' : ''}>\uC544\uB798</button>
          <button class="btn btn-danger btn-xs shortcut-remove" data-index="${index}">\uC0AD\uC81C</button>
        </div>
      </div>
      <input class="input shortcut-value" data-index="${index}" value="${escapeHtml(item.value || '')}" placeholder="${item.type === 'url' ? 'https://example.com' : 'C:\\\\Users\\\\...'}">
    </div>
  `).join('');

  bindShortcutEvents();
}

function bindShortcutEvents() {
  document.querySelectorAll('.shortcut-label').forEach((input) => {
    input.oninput = (event) => {
      shortcutState[Number(event.target.dataset.index)].label = event.target.value;
      scheduleShortcutAutosave();
    };
  });

  document.querySelectorAll('.shortcut-type').forEach((select) => {
    select.onchange = (event) => {
      shortcutState[Number(event.target.dataset.index)].type = event.target.value;
      renderShortcutEditor();
      scheduleShortcutAutosave();
    };
  });

  document.querySelectorAll('.shortcut-value').forEach((input) => {
    input.oninput = (event) => {
      shortcutState[Number(event.target.dataset.index)].value = event.target.value;
      scheduleShortcutAutosave();
    };
  });

  document.querySelectorAll('.shortcut-up').forEach((button) => {
    button.onclick = () => {
      moveShortcutItem(Number(button.dataset.index), -1);
      scheduleShortcutAutosave();
    };
  });

  document.querySelectorAll('.shortcut-down').forEach((button) => {
    button.onclick = () => {
      moveShortcutItem(Number(button.dataset.index), 1);
      scheduleShortcutAutosave();
    };
  });

  document.querySelectorAll('.shortcut-remove').forEach((button) => {
    button.onclick = () => {
      shortcutState.splice(Number(button.dataset.index), 1);
      renderShortcutEditor();
      scheduleShortcutAutosave();
    };
  });
}

async function saveShortcuts() {
  const cleaned = sanitizeShortcuts(shortcutState);
  shortcutState = cleaned;
  await api.setSetting('quick_links_config', JSON.stringify(cleaned));
  if (window.__pages?.dashboard?.refresh) await window.__pages.dashboard.refresh();
  if (window.refreshShortcuts) await window.refreshShortcuts();
  toast('\uBC14\uB85C\uAC00\uAE30\uAC00 \uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4.', 'success');
  renderShortcutEditor();
}

function scheduleShortcutAutosave() {
  if (shortcutAutosaveTimer) clearTimeout(shortcutAutosaveTimer);
  shortcutAutosaveTimer = setTimeout(async () => {
    shortcutAutosaveTimer = null;
    const cleaned = sanitizeShortcuts(shortcutState);
    shortcutState = cleaned;
    await api.setSetting('quick_links_config', JSON.stringify(cleaned));
    if (window.__pages?.dashboard?.refresh) await window.__pages.dashboard.refresh();
    if (window.refreshShortcuts) await window.refreshShortcuts();
  }, 500);
}

function bindMenuConfigEvents() {
  document.querySelectorAll('.menu-group-label').forEach((input) => {
    input.addEventListener('input', (event) => {
      const groupIndex = Number(event.target.dataset.groupIndex);
      menuConfigState[groupIndex].label = event.target.value;
      scheduleMenuAutosave();
    });
  });

  document.querySelectorAll('.menu-group-up').forEach((button) => {
    button.onclick = () => {
      moveArrayItem(menuConfigState, Number(button.dataset.groupIndex), -1);
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-group-down').forEach((button) => {
    button.onclick = () => {
      moveArrayItem(menuConfigState, Number(button.dataset.groupIndex), 1);
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-group-remove').forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.groupIndex);
      if (menuConfigState.length === 1) return;
      menuConfigState.splice(index, 1);
      renderMenuConfigEditor();
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-item-up').forEach((button) => {
    button.onclick = () => {
      const groupIndex = Number(button.dataset.groupIndex);
      moveArrayItem(menuConfigState[groupIndex].items, Number(button.dataset.itemIndex), -1);
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-item-down').forEach((button) => {
    button.onclick = () => {
      const groupIndex = Number(button.dataset.groupIndex);
      moveArrayItem(menuConfigState[groupIndex].items, Number(button.dataset.itemIndex), 1);
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-item-remove').forEach((button) => {
    button.onclick = () => {
      const groupIndex = Number(button.dataset.groupIndex);
      const itemIndex = Number(button.dataset.itemIndex);
      menuConfigState[groupIndex].items.splice(itemIndex, 1);
      if (!menuConfigState[groupIndex].items.length && menuConfigState.length > 1) {
        menuConfigState.splice(groupIndex, 1);
      }
      renderMenuConfigEditor();
      scheduleMenuAutosave();
    };
  });

  document.querySelectorAll('.menu-item-add').forEach((button) => {
    button.onclick = () => {
      const groupIndex = Number(button.dataset.groupIndex);
      const select = document.querySelector(`.menu-add-select[data-group-index="${groupIndex}"]`);
      const value = select.value;
      if (!value) {
        toast('\uCD94\uAC00\uD560 \uBA54\uB274\uB97C \uC120\uD0DD\uD558\uC138\uC694.', 'warning');
        return;
      }
      if (!menuConfigState[groupIndex].items.includes(value)) {
        removeItemEverywhere(value);
        menuConfigState[groupIndex].items.push(value);
      }
      renderMenuConfigEditor();
      scheduleMenuAutosave();
    };
  });
}

async function saveMenuConfig() {
  const cleaned = sanitizeMenuConfig(menuConfigState);
  menuConfigState = cleaned;
  await api.setSetting('menu_groups_config', JSON.stringify(cleaned));
  if (window.reloadTopNavigation) await window.reloadTopNavigation();
  toast('메뉴 구성\uC774 \uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4.', 'success');
  renderMenuConfigEditor();
}

function scheduleMenuAutosave() {
  if (menuAutosaveTimer) clearTimeout(menuAutosaveTimer);
  menuAutosaveTimer = setTimeout(async () => {
    menuAutosaveTimer = null;
    const cleaned = sanitizeMenuConfig(menuConfigState);
    menuConfigState = cleaned;
    await api.setSetting('menu_groups_config', JSON.stringify(cleaned));
    if (window.reloadTopNavigation) await window.reloadTopNavigation();
  }, 500);
}

function sanitizeMenuConfig(groups) {
  const used = new Set();
  const next = groups.map((group, index) => {
    const label = String(group.label || '').trim() || `\uBC94\uC8FC ${index + 1}`;
    const key = String(group.key || `group_${index}`).trim() || `group_${index}`;
    const items = group.items.filter((itemKey) => {
      if (!getEffectiveMenuPageOptions().some((page) => page.key === itemKey)) return false;
      if (used.has(itemKey)) return false;
      used.add(itemKey);
      return true;
    });
    return { key, label, items };
  }).filter((group) => group.items.length > 0);

  getEffectiveMenuPageOptions().forEach((page) => {
    if (!used.has(page.key)) {
      // 새로 생긴 화면은 기본 묶음 중 원래 자리로 넣고, 그 묶음이 없으면 마지막 묶음에 넣는다.
      const home = DEFAULT_MENU_GROUPS.find((group) => group.items.includes(page.key));
      const homeGroup = home && next.find((group) => group.key === home.key);
      if (!next.length) next.push({ key: 'group_0', label: '\uAE30\uD0C0', items: [] });
      (homeGroup || next[next.length - 1]).items.push(page.key);
    }
  });

  return next.length ? next : cloneMenuGroups(DEFAULT_MENU_GROUPS);
}

function parseMenuGroups(raw) {
  if (!raw) return cloneMenuGroups(DEFAULT_MENU_GROUPS);
  try {
    // 저장된 구성을 읽을 때만 넣는다. 편집 중에 '부서실' 묶음을 지우면 다시 생기지 않는다.
    const saved = JSON.parse(raw).map((group) => ({ ...group, items: Array.isArray(group.items) ? group.items : [] }));
    return sanitizeMenuConfig(window.APP_MENU_DEFAULTS.addSchoolGroup(saved));
  } catch (error) {
    return cloneMenuGroups(DEFAULT_MENU_GROUPS);
  }
}

function cloneMenuGroups(groups) {
  return groups.map((group) => ({
    key: group.key,
    label: group.label,
    items: group.items.slice(),
  }));
}

function cloneShortcuts(items) {
  return items.map((item) => ({ type: item.type, label: item.label, value: item.value }));
}

function parseClassTimetableCount(raw) {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch (error) {
    return 0;
  }
}

function parseShortcuts(raw) {
  if (!raw) return cloneShortcuts(DEFAULT_SHORTCUTS);
  try {
    return sanitizeShortcuts(JSON.parse(raw));
  } catch (error) {
    return cloneShortcuts(DEFAULT_SHORTCUTS);
  }
}

function sanitizeShortcuts(items) {
  const next = Array.isArray(items) ? items.map((item) => ({
    type: item.type === 'path' ? 'path' : 'url',
    label: String(item.label || '').trim(),
    value: String(item.value || '').trim(),
  })).filter((item) => item.label && item.value) : [];
  return next;
}

function moveArrayItem(list, index, direction) {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(nextIndex, 0, item);
  renderMenuConfigEditor();
}

function moveShortcutItem(index, direction) {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= shortcutState.length) return;
  const [item] = shortcutState.splice(index, 1);
  shortcutState.splice(nextIndex, 0, item);
  renderShortcutEditor();
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function buildVersionLabel(appMeta) {
  const version = appMeta?.version || '알 수 없음';
  const patchedAt = formatPatchedAt(appMeta?.patchedAt);
  return patchedAt ? `버전 ${version} · 패치 ${patchedAt}` : `버전 ${version}`;
}

function formatPatchedAt(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function removeItemEverywhere(itemKey) {
  menuConfigState.forEach((group) => {
    group.items = group.items.filter((entry) => entry !== itemKey);
  });
}

async function searchSchools() {
  const keyword = document.getElementById('school-keyword').value.trim();
  if (!keyword) {
    toast('\uD559\uAD50\uBA85\uC744 \uC785\uB825\uD558\uC138\uC694.', 'warning');
    return;
  }
  const select = document.getElementById('school-results');
  select.innerHTML = '<option value="">\uAC80\uC0C9 \uC911...</option>';
  schoolResults = await api.neisSearchSchools(keyword);
  if (!schoolResults.length) {
    select.innerHTML = '<option value="">\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.</option>';
    toast('\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.', 'warning');
    return;
  }
  select.innerHTML = schoolResults.map((school, index) =>
    `<option value="${index}">${escapeHtml(`${school.schoolName} (${school.officeName})`)}</option>`
  ).join('');
  select.selectedIndex = 0;
  applySelectedSchool();
}

function applySelectedSchool() {
  const select = document.getElementById('school-results');
  const item = schoolResults[Number(select.value)];
  if (!item) return;
  document.getElementById('se').value = item.eduCode || '';
  document.getElementById('ss').value = item.schoolCode || '';
  api.setSetting('edu_office_code', item.eduCode || '');
  api.setSetting('school_code', item.schoolCode || '');
  const schoolNameEl = document.getElementById('school-name');
  if (schoolNameEl) {
    schoolNameEl.value = item.schoolName || '';
    api.setSetting('school_name', item.schoolName || '');
  }
  toast(`${item.schoolName} \uCF54\uB4DC\uAC00 \uC785\uB825\uB418\uC5C8\uC2B5\uB2C8\uB2E4.`, 'success', 1800);
}

async function applySelectedComciganSchool() {
  const select = document.getElementById('comcigan-results');
  const item = comciganSchoolResults[Number(select.value)];
  if (!item) return;
  await api.setSetting('comcigan_school_code', String(item.code));
  await api.setSetting('comcigan_school_name', item.name || '');
  const statusEl = document.getElementById('comcigan-school-status');
  if (statusEl) statusEl.textContent = `\uC120\uD0DD\uD55C \uD559\uAD50: ${item.name} (${item.region})`;
  toast(`${item.name} \uD559\uAD50\uAC00 \uC120\uD0DD\uB418\uC5C8\uC2B5\uB2C8\uB2E4.`, 'success', 1800);
  await autoFetchComciganTimetableIfReady();
}

async function fetchComciganTimetable({ announceMissing = false } = {}) {
  const settings = await api.getAllSettings();
  const schoolCode = settings.comcigan_school_code;
  const grade = Number(settings.class_year);
  const classNum = Number(settings.class_num);
  if (!schoolCode || !grade || !classNum) {
    if (announceMissing) toast('\uCEF4\uC2DC\uAC04\uC54C\uB9AC\uBBF8 \uD559\uAD50 \uAC80\uC0C9\uACFC \uD559\uAE09 \uC815\uBCF4(\uD559\uB144/\uBC18)\uB97C \uBA3C\uC800 \uC800\uC7A5\uD574 \uC8FC\uC138\uC694.', 'warning');
    return;
  }
  const button = document.getElementById('comcigan-fetch-btn');
  if (button) button.disabled = true;
  try {
    const result = await api.comciganFetchTimetable({
      schoolCode,
      schoolName: settings.comcigan_school_name || '',
      grade,
      classNum,
    });
    if (result?.error) {
      toast(`\uD559\uAE09 \uC2DC\uAC04\uD45C\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4: ${result.error}`, 'error');
      return;
    }
    const statusEl = document.getElementById('comcigan-timetable-status');
    if (statusEl) statusEl.textContent = `\uBD88\uB7EC\uC628 \uC218\uC5C5 ${result.count}\uCE78 (${grade}\uD559\uB144 ${classNum}\uBC18)`;
    const refreshed = await api.getAllSettings();
    subjectColorState = parseSubjectColors(refreshed.class_timetable_subject_colors, parseClassTimetableSubjects(refreshed.class_timetable_json));
    renderSubjectColorEditor();
    // \uB300\uC2DC\uBCF4\uB4DC\uAC00 \uC2E4\uC81C\uB85C \uADF8\uB824\uC838 \uC788\uC744 \uB54C\uB9CC \uC0C8\uB85C\uACE0\uCE68\uD55C\uB2E4.
    // window.__pages.dashboard.refresh\uB294 dashboard.init\uACFC \uAC19\uC544\uC11C, \uC124\uC815 \uD654\uBA74\uC5D0\uC11C \uADF8\uB0E5 \uBD80\uB974\uBA74
    // \uB300\uC2DC\uBCF4\uB4DC DOM\uC774 \uC5C6\uC5B4 'cal-prev' \uB4F1 \uC5D8\uB9AC\uBA3C\uD2B8\uB97C \uCC3E\uB2E4\uAC00 TypeError\uAC00 \uB09C\uB2E4.
    if (window.__pages?.dashboard?.refresh && document.getElementById('neis-tt-wrap')) {
      try { await window.__pages.dashboard.refresh(); } catch (_) { /* \uB300\uC2DC\uBCF4\uB4DC\uAC00 \uB5A0 \uC788\uC9C0 \uC54A\uC73C\uBA74 \uBB34\uC2DC */ }
    }
    toast(`${grade}\uD559\uB144 ${classNum}\uBC18 \uC2DC\uAC04\uD45C\uB97C \uBD88\uB7EC\uC654\uC2B5\uB2C8\uB2E4.`, 'success');
  } catch (error) {
    toast(`\uD559\uAE09 \uC2DC\uAC04\uD45C\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4: ${error.message}`, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

// 불러온 결과를 알려 주고, 불러온 과목도 색상 설정에 나오게 한다.
async function loadNeisAutoTimetable(options) {
  const status = document.getElementById('neis-auto-status'), button = document.getElementById('neis-auto-fetch');
  if (!status || !button) return;
  button.disabled = true;
  status.textContent = '나이스에서 불러오는 중입니다...';
  try {
    const week = await window.neisTimetable.classWeek(0, options);
    status.textContent = week.warning || (week.cells.length ? `이번 주 수업 ${week.cells.length}칸을 불러왔습니다.` : '나이스에 이번 주 시간표가 없습니다.');
    const settings = await api.getAllSettings();
    const fresh = week.cells.map((cell) => cell.subject).filter((subject) => !(subject in subjectColorState));
    if (fresh.length) {
      subjectColorState = { ...parseSubjectColors(settings.class_timetable_subject_colors, [...new Set(fresh)]), ...subjectColorState };
      renderSubjectColorEditor();
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function autoFetchComciganTimetableIfReady() {
  const sourceSel = document.getElementById('timetable-source-sel');
  if (sourceSel?.value === 'neis_auto') { await loadNeisAutoTimetable(); return; }
  if (!sourceSel || sourceSel.value !== 'comcigan') return;
  await fetchComciganTimetable({ announceMissing: false });
}

function usesFreeTextModel(provider) {
  return provider === 'openrouter';
}

// AI마다 따로 기억해 둔 키·모델을 입력칸에 채운다(다른 AI로 갔다 와도 다시 입력하지 않게).
async function fillAiSlot(provider) {
  let slots = null;
  try { slots = api.getAiSlots ? await api.getAiSlots() : null; } catch (_) { slots = null; }
  const key = document.getElementById('sk');
  if (key) key.value = slots ? (slots.keys[provider] || '') : await api.getSetting('ai_api_key', '');
  renderModelSelect(provider, (slots && slots.models[provider]) || MODEL_OPTIONS[provider][0].value);
}

function renderModelSelect(provider, selectedModel) {
  const select = document.getElementById('sm');
  const selectWrap = document.getElementById('sm-select-wrap');
  const textWrap = document.getElementById('sm-text-wrap');
  const textInput = document.getElementById('sm-text');
  if (!select) return;
  const freeText = usesFreeTextModel(provider);
  if (selectWrap) selectWrap.style.display = freeText ? 'none' : '';
  if (textWrap) textWrap.style.display = freeText ? '' : 'none';
  if (freeText) {
    if (textInput) textInput.value = selectedModel || '';
    return;
  }
  const models = MODEL_OPTIONS[provider] || MODEL_OPTIONS.claude;
  const nextModel = selectedModel && models.some((model) => model.value === selectedModel)
    ? selectedModel
    : models[0].value;
  select.innerHTML = models.map((model) =>
    `<option value="${model.value}" ${model.value === nextModel ? 'selected' : ''}>${model.label}</option>`
  ).join('');
}

function getModelSelectValue(provider) {
  if (usesFreeTextModel(provider)) return (document.getElementById('sm-text')?.value || '').trim();
  return document.getElementById('sm')?.value || '';
}

function parseClassTimetableSubjects(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.map((item) => String(item?.subject || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko'));
  } catch (error) {
    return [];
  }
}

function parseSubjectColors(raw, subjects) {
  let parsed = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch (error) {
    parsed = {};
  }
  const next = buildDefaultSubjectColors(subjects);
  subjects.forEach((subject) => {
    const value = String(parsed?.[subject] || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value)) next[subject] = value;
  });
  return next;
}

function buildDefaultSubjectColors(subjects) {
  const palette = [
    '#93c5fd','#86efac','#fdba74','#f9a8d4','#c4b5fd','#67e8f9','#fca5a5','#bef264',
    '#7dd3fc','#fcd34d','#6ee7b7','#f0abfc','#a5b4fc','#fda4af','#99f6e4','#d9f99d',
    '#bfdbfe','#bbf7d0','#fed7aa','#f5d0fe','#ddd6fe','#a7f3d0','#fde68a','#fecdd3'
  ];
  const next = {};
  subjects.forEach((subject, index) => {
    next[subject] = palette[index % palette.length];
  });
  return next;
}

function renderSubjectColorEditor() {
  const root = document.getElementById('subject-color-editor');
  if (!root) return;
  const subjects = Object.keys(subjectColorState);
  if (!subjects.length) {
    root.innerHTML = '<div class="settings-note">학급 시간표를 불러오면 과목별 색상을 설정할 수 있습니다.</div>';
    return;
  }
  root.innerHTML = subjects.map((subject) => `
    <div class="menu-group-card" style="padding:12px 14px">
      <div style="display:flex;align-items:center;gap:12px">
        <input type="color" class="subject-color-input" data-subject="${escapeHtml(subject)}" value="${escapeHtml(subjectColorState[subject])}" style="width:44px;height:32px;border:none;background:none;padding:0;cursor:pointer">
        <div style="flex:1;min-width:0">
          <div style="font-size:14px;font-weight:700;color:var(--text)">${escapeHtml(subject)}</div>
          <div style="margin-top:6px;display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;background:${escapeHtml(subjectColorState[subject])};color:#fff;font-size:13px;font-weight:700">${escapeHtml(subject)}</div>
        </div>
      </div>
    </div>
  `).join('');
  root.querySelectorAll('.subject-color-input').forEach((input) => {
    input.oninput = (event) => {
      subjectColorState[event.target.dataset.subject] = event.target.value;
      api.setSetting('class_timetable_subject_colors', JSON.stringify(subjectColorState));
      renderSubjectColorEditor();
    };
  });
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.registerPage('settings', { render, init });
})();
