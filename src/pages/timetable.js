(function () {
'use strict';

const DAYS = ['월', '화', '수', '목', '금'];
const IMAGE_HINT = '시간표 사진을 여기로 끌어다 놓거나, 이 칸을 눌러 사진을 선택하세요. 사진 없이 아래에 메모를 붙여 넣어도 됩니다.';
let MAX_PERIOD = 7;

let timetableData = {};
let selectedImage = null;
let autosaveTimer = null;
let pendingCells = null;
let saveQueue = Promise.resolve();

async function syncCloudIfPossible() {
  if (!window.syncCloudNow) return;
  try {
    await window.syncCloudNow();
  } catch (_) {}
}

async function render(container) {
  container.innerHTML = `
    <div class="page-wrap">
      <div class="page-header">
        <h1 class="page-header-title">시간표 관리</h1>
        <div class="flex gap-2">
          <button class="btn btn-secondary" id="tt-clear">초기화</button>
          <button class="btn btn-primary" id="tt-save">저장</button>
        </div>
      </div>

      <details class="card tt-import" id="tt-import">
        <summary>사진·AI로 시간표 채우기</summary>
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <div class="text-muted" style="font-size:13px">사진이나 글로 아래 시간표를 한 번에 채웁니다.</div>
            <div class="flex gap-2 flex-wrap">
              <button class="btn btn-secondary btn-sm" id="tt-image-pick">사진 선택</button>
              <button class="btn btn-secondary btn-sm" id="tt-ai-run">AI 분석 후 채우기</button>
              <button class="btn btn-secondary btn-sm" id="tt-ocr-run">로컬 OCR 채우기</button>
            </div>
          </div>
          <input type="file" id="tt-image-input" accept="image/*" class="hidden">
          <div id="tt-image-drop" class="tt-drop" data-file-drop>
            <div id="tt-image-name" class="tt-drop-text">${IMAGE_HINT}</div>
          </div>
          <div id="tt-ai-capability" class="text-sm" style="display:none;line-height:1.5"></div>
          <textarea id="tt-ai-input" class="input" style="min-height:96px;resize:vertical" placeholder="사진이 없으면 텍스트로도 가능합니다. 예: 월 1 107음악 / 수 3 105음악"></textarea>
          <div id="tt-ai-status" class="text-sm text-muted"></div>
        </div>
      </details>

      <div class="card tt-card">
        <div style="overflow-x:auto">
          <table id="tt-table" style="width:100%;border-collapse:separate;border-spacing:4px">
            <thead>
              <tr>
                <th class="tt-th-period">교시</th>
                ${DAYS.map((day) => `<th class="tt-th-day">${day}</th>`).join('')}
              </tr>
            </thead>
            <tbody id="tt-body"></tbody>
          </table>
        </div>

        <div class="text-sm text-muted">장소는 따로 분리하지 않고, 사진에 보이는 셀 텍스트를 그대로 과목 칸에 저장합니다.</div>
      </div>
    </div>
  `;
}

async function init() {
  timetableData = {};
  selectedImage = null;

  const timetable = await api.getTimetable();
  MAX_PERIOD = await schoolProfile.periods(timetable);
  for (const entry of timetable) {
    timetableData[`${entry.day_of_week}_${entry.period}`] = entry;
  }

  renderTable();
  bindEvents();
  renderAiCapabilityNotice();
}

// 선택한 AI가 'AI 분석 후 채우기'로 시간표를 읽을 수 있는지 미리 알려 준다.
// 사진을 고르고 실패한 뒤에야 알게 되면 번거롭기 때문이다.
async function renderAiCapabilityNotice() {
  const box = document.getElementById('tt-ai-capability');
  if (!box) return;
  const engine = await api.getSetting('ai_engine', 'local_lite');

  let message = '';
  if (engine === 'local_lite' || engine === 'local_basic' || engine === 'local_pro') {
    message = '지금 선택한 AI는 Local AI(내 컴퓨터)입니다. ‘AI 분석 후 채우기’는 외부 AI 전용이라 쓸 수 없습니다. ‘로컬 OCR 채우기’를 누르거나, 시간표를 아래 표에 직접 입력해 주세요.';
  } else if (engine === 'openrouter') {
    const model = await api.getSetting('ai_model', '');
    message = `지금 선택한 모델(${model || '미지정'})이 사진을 읽지 못하는 모델이면 사진 분석이 실패합니다. 그럴 때는 시간표를 텍스트로 붙여 넣거나 표에 직접 입력해 주세요.`;
  }

  box.textContent = message;
  box.style.color = 'var(--warning)';
  box.style.display = message ? '' : 'none';
}

function bindEvents() {
  document.getElementById('tt-save').onclick = () => saveAll().catch(error => toast('시간표 저장 실패: ' + error.message, 'error'));
  document.getElementById('tt-clear').onclick = () => clearAll().catch(error => toast('시간표 초기화 실패: ' + error.message, 'error'));
  document.getElementById('tt-ai-run').onclick = runTimetableAI;
  document.getElementById('tt-ocr-run').onclick = runTimetableOCR;
  document.getElementById('tt-image-pick').onclick = () => document.getElementById('tt-image-input').click();
  document.getElementById('tt-image-input').onchange = onImageSelected;
  bindImageDrop();
  document.getElementById('tt-body')?.addEventListener('input', scheduleAutosave);
}

function renderTable() {
  const body = document.getElementById('tt-body');
  if (!body) return;

  body.innerHTML = Array.from({ length: MAX_PERIOD }, (_, index) => {
    const period = index + 1;
    return `
      <tr>
        <td class="tt-period-cell">${period}교시</td>
        ${DAYS.map((_, dayIndex) => {
          const cell = timetableData[`${dayIndex}_${period}`] || {};
          return `
            <td>
              <input
                class="input tt-cell-input"
                id="ts-${dayIndex}-${period}"
                value="${escapeHtml(cell.subject || '')}"
                placeholder="과목"
              >
              <div class="tt-my-class-label">내 수업</div>
            </td>
          `;
        }).join('')}
      </tr>
    `;
  }).join('');
}

async function clearAll() {
  if (!confirm('시간표를 초기화할까요?')) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  pendingCells = [];
  await flushAutosave();
  timetableData = {};
  renderTable();
  setStatus('시간표를 초기화했습니다.', 'success');
}

async function saveAll() {
  pendingCells = readTableData();
  await flushAutosave();
  setStatus('시간표를 저장했습니다.', 'success');
}

function readTableData() {
  const next = [];
  for (let dayIndex = 0; dayIndex < 5; dayIndex += 1) {
    for (let period = 1; period <= MAX_PERIOD; period += 1) {
      const input = document.getElementById(`ts-${dayIndex}-${period}`);
      if (!input) throw new Error('시간표 입력 화면을 찾을 수 없습니다.');
      const subject = input.value.trim();
      if (!subject) continue;
      next.push({
        day_of_week: dayIndex,
        period,
        subject,
        room: '',
        is_my_class: true,
      });
    }
  }
  return next;
}

function persistTimetable(cells, shouldRender = true) {
  if (shouldRender) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    pendingCells = null;
  }
  const write = saveQueue.catch(() => {}).then(async () => {
    await api.replaceTimetable(cells);
    timetableData = Object.fromEntries(cells.map(cell => [`${cell.day_of_week}_${cell.period}`, cell]));
    if (shouldRender && document.getElementById('tt-body')) renderTable();
  });
  saveQueue = write;
  return write;
}

async function flushAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  if (pendingCells !== null) {
    const cells = pendingCells;
    pendingCells = null;
    try { await persistTimetable(cells, false); }
    catch (error) { if (pendingCells === null) pendingCells = cells; throw error; }
  }
  await saveQueue;
}

function scheduleAutosave() {
  // Capture before navigation can remove the inputs.
  pendingCells = readTableData();
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    flushAutosave().then(() => setStatus('시간표를 자동 저장했습니다.', 'success'))
      .catch(error => toast('시간표 저장 실패: ' + error.message, 'error'));
  }, 500);
}

async function onImageSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) {
    selectedImage = null;
    updateImageLabel();
    return;
  }
  await acceptImageFile(file);
}

async function acceptImageFile(file) {
  if (!file.type || !file.type.startsWith('image/')) {
    setStatus('사진 파일만 넣을 수 있습니다. (jpg, png 등)', 'error');
    return;
  }
  selectedImage = await fileToPayload(file);
  updateImageLabel();
  setStatus(`선택한 사진: ${file.name}`, 'default');
}

function setDropActive(drop, active) {
  drop.classList.toggle('active', active);
}

function bindImageDrop() {
  const drop = document.getElementById('tt-image-drop');
  if (!drop) return;

  drop.onclick = () => document.getElementById('tt-image-input').click();

  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    setDropActive(drop, true);
  });
  // 안쪽 글자 위로 지나갈 때도 dragleave가 떠서, 진짜로 영역을 벗어났을 때만 해제한다.
  drop.addEventListener('dragleave', (event) => {
    if (drop.contains(event.relatedTarget)) return;
    setDropActive(drop, false);
  });
  drop.addEventListener('drop', async (event) => {
    event.preventDefault();
    setDropActive(drop, false);
    const file = event.dataTransfer?.files?.[0];
    if (file) await acceptImageFile(file);
  });
}

function updateImageLabel() {
  const label = document.getElementById('tt-image-name');
  if (!label) return;
  label.textContent = selectedImage
    ? `${selectedImage.name} 선택됨`
    : IMAGE_HINT;
}

async function runTimetableAI() {
  const engine = await api.getSetting('ai_engine', 'local_lite');
  if (engine === 'local_lite' || engine === 'local_basic' || engine === 'local_pro') {
    setStatus('Local AI는 이 기능을 쓸 수 없습니다. ‘로컬 OCR 채우기’를 누르거나 표에 직접 입력해 주세요.', 'error');
    return;
  }

  const apiKey = await api.getSetting('ai_api_key', '');
  if (!apiKey) {
    setStatus('설정에서 AI API 키를 먼저 입력해 주세요.', 'error');
    return;
  }

  const model = await api.getSetting('ai_model', 'claude-opus-5-5');
  const provider = await api.getSetting('ai_provider', 'claude');
  const text = document.getElementById('tt-ai-input').value.trim();
  const button = document.getElementById('tt-ai-run');

  if (!selectedImage && !text) {
    setStatus('시간표 사진을 선택하거나 텍스트를 입력해 주세요.', 'error');
    return;
  }

  button.disabled = true;
  button.textContent = '분석 중...';
  setStatus(selectedImage ? '시간표 사진을 분석하고 있습니다.' : '시간표 텍스트를 분석하고 있습니다.', 'default');

  let result;
  if (selectedImage) {
    result = await api.aiExtractTimetableImage(apiKey, model, provider, {
      mimeType: selectedImage.mimeType,
      data: selectedImage.data,
      name: selectedImage.name,
    });
  } else {
    result = await api.aiExtractTimetable(apiKey, model, provider, text);
  }

  button.disabled = false;
  button.textContent = 'AI 분석 후 채우기';

  if (result?.error) {
    setStatus(`오류: ${result.error}`, 'error');
    return;
  }

  const raw = result?.result || '';
  const parsed = parseTimetableAIResult(raw);
  if (!parsed.length) {
    const preview = raw ? `\nAI 응답: ${raw.slice(0, 160)}` : '';
    setStatus(`시간표를 읽지 못했습니다. 사진 상태를 확인하거나 텍스트로 다시 시도해 주세요.${preview}`, 'warning');
    return;
  }

  await persistTimetable(parsed);
  setStatus(`시간표 ${parsed.length}칸을 자동으로 채웠습니다. 필요한 칸은 아래에서 수정하세요.`, 'success');
}

// 로컬 OCR (Tesseract) → Qwen 파싱
async function runTimetableOCR() {
  if (!selectedImage) {
    setStatus('먼저 시간표 사진을 선택해주세요.', 'error');
    return;
  }

  const button = document.getElementById('tt-ocr-run');
  button.disabled = true;
  button.textContent = 'OCR 중...';
  setStatus('Tesseract로 텍스트를 추출하고 있습니다... (첫 실행 시 언어 파일 다운로드로 1~2분 소요)', 'default');

  try {
    // 1단계: Tesseract OCR
    const ocrResult = await api.ocrImage(selectedImage.data, 'kor+eng');
    if (ocrResult.error) {
      setStatus(`OCR 오류: ${ocrResult.error}`, 'error');
      button.disabled = false;
      button.textContent = '로컬 OCR 채우기';
      return;
    }

    const ocrText = ocrResult.text || '';
    if (!ocrText.trim()) {
      setStatus('텍스트를 추출하지 못했습니다. 사진 화질을 확인해주세요.', 'error');
      button.disabled = false;
      button.textContent = '로컬 OCR 채우기';
      return;
    }

    // OCR 결과를 텍스트 입력란에 표시
    document.getElementById('tt-ai-input').value = ocrText;
    setStatus('OCR 완료! 로컬 AI로 시간표를 파싱하고 있습니다...', 'default');
    button.textContent = 'AI 파싱 중...';

    // 2단계: Qwen으로 구조화
    const engine = await api.getSetting('ai_engine', 'local_lite');
    const localEngine = (engine === 'local_lite' || engine === 'local_basic' || engine === 'local_pro') ? engine : 'local_lite';

    const prompt = `다음은 교사 시간표를 OCR로 추출한 텍스트입니다. 이를 분석하여 JSON 배열로 출력하세요.

각 항목 형식: {"day_of_week":요일번호, "period":교시번호, "subject":"과목명"}
- 요일번호: 월=0, 화=1, 수=2, 목=3, 금=4
- 교시번호: 1~${MAX_PERIOD} 정수
- 코드블록 없이 JSON 배열만 출력

OCR 텍스트:
${ocrText}`;

    const aiResult = await api.aiLocalChat({
      engine: localEngine,
      page: '시간표',
      question: prompt,
      context: ''
    });

    if (aiResult.error) {
      setStatus(`AI 파싱 오류: ${aiResult.error} (OCR 텍스트는 위 입력란에서 확인 후 직접 수정 가능)`, 'error');
      button.disabled = false;
      button.textContent = '로컬 OCR 채우기';
      return;
    }

    const parsed = parseTimetableAIResult(aiResult.result || '');
    if (!parsed.length) {
      setStatus(`AI가 시간표 구조를 파악하지 못했습니다. OCR 텍스트(위 입력란)를 확인하고 'AI 분석' 버튼으로 다시 시도해보세요.`, 'warning');
      button.disabled = false;
      button.textContent = '로컬 OCR 채우기';
      return;
    }

    await persistTimetable(parsed);
    setStatus(`✅ 시간표 ${parsed.length}칸을 채웠습니다. (Tesseract OCR + 로컬 AI)`, 'success');
  } catch (err) {
    setStatus(`오류: ${err.message}`, 'error');
  }

  button.disabled = false;
  button.textContent = '로컬 OCR 채우기';
}

function parseTimetableAIResult(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => Number.isInteger(item.day_of_week) && item.day_of_week >= 0 && item.day_of_week < 5)
      .filter((item) => Number.isInteger(item.period) && item.period >= 1 && item.period <= MAX_PERIOD)
      .map((item) => ({
        day_of_week: item.day_of_week,
        period: item.period,
        subject: String(item.subject || '').trim(),
        room: '',
        is_my_class: true,
      }))
      .filter((item) => item.subject);
  } catch (error) {
    return [];
  }
}

function fileToPayload(file) {
  return preprocessTimetableImage(file).catch(() => readImageFileAsPayload(file));
}

function readImageFileAsPayload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',').pop() : '';
      resolve({
        name: file.name,
        mimeType: file.type || 'image/png',
        data: base64,
      });
    };
    reader.onerror = () => reject(reader.error || new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function preprocessTimetableImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        try {
          const longest = Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height);
          const targetLongest = 2400;
          const scale = Math.max(1, Math.min(4, targetLongest / Math.max(1, longest)));
          const width = Math.round((image.naturalWidth || image.width) * scale);
          const height = Math.round((image.naturalHeight || image.height) * scale);
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) throw new Error('canvas unavailable');

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(image, 0, 0, width, height);

          const data = ctx.getImageData(0, 0, width, height);
          const pixels = data.data;
          for (let i = 0; i < pixels.length; i += 4) {
            const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
            const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.75 + 128));
            pixels[i] = boosted;
            pixels[i + 1] = boosted;
            pixels[i + 2] = boosted;
          }
          ctx.putImageData(data, 0, 0);

          const base64 = canvas.toDataURL('image/png').split(',').pop() || '';
          resolve({
            name: `${file.name || 'timetable'}-enhanced.png`,
            mimeType: 'image/png',
            data: base64,
          });
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
      image.src = String(reader.result || '');
    };
    reader.onerror = () => reject(reader.error || new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function setStatus(message, type) {
  const element = document.getElementById('tt-ai-status');
  if (!element) return;
  const colorMap = {
    default: 'var(--text3)',
    success: 'var(--success)',
    warning: 'var(--warning)',
    error: 'var(--danger)',
  };
  element.style.color = colorMap[type] || colorMap.default;
  element.textContent = message;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.registerPage('timetable', { render, init, beforeLeave: flushAutosave });
})();
