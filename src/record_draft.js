// 생기부 문장 만들기: AI에 줄 지시문을 만들고, AI 답(JSON)을 문장·근거로 풀어낸다.
// 메인 프로세스에서 쓴다. 학생 이름은 이 모듈에 들어오기 전에 가려져 있어야 한다.
'use strict';

const { neisBytes, charCount } = require('./record_rules');

// 교사가 고른 분량(NEIS 바이트)을 지켜야 할 범위로. NEIS는 한글 3Byte, 띄어쓰기·영문·숫자·문장부호 1Byte로 센다.
// AI는 바이트를 셀 수 없으므로 대략의 글자수(한글 글에서 1자 ≈ 2.5~2.7Byte)도 함께 알려 주고, 맞았는지는 바이트로 잰다.
function lengthRange(targetBytes, maxChars) {
  const maxBytes = Math.max(150, Number(maxChars) || 500) * 3;
  const target = Math.min(maxBytes, Math.max(240, Number(targetBytes) || maxBytes));
  const min = Math.round(target * 0.9), max = Math.min(maxBytes, Math.round(target * 1.1));
  return { target, min, max, maxBytes, chars: { min: Math.round(min / 2.55), max: Math.round(max / 2.65) } };
}
function measure(text) { return { chars: charCount(text), bytes: neisBytes(text) }; }
function fits(text, range) {
  const b = neisBytes(text);
  return b >= range.min && b <= range.max;
}
// 범위에서 몇 바이트 벗어났는지(0이면 범위 안).
function lengthGap(text, range) {
  const b = neisBytes(text);
  return b > range.max ? b - range.max : b < range.min ? range.min - b : 0;
}
// 분량이 모자랄 때 다시 보낼 요청. AI는 글자수를 잘 못 세므로, 직전 문장은 그대로 두고
// 모자란 만큼을 "새 문장 몇 개"로 더하게 한다(AI가 쓰는 문장은 대개 55자 이상).
function lengthFixPrompt(parsed, range, unusedIds = []) {
  const m = measure(parsed.text);
  const prev = JSON.stringify({ sentences: parsed.sentences.map(s => ({ text: s.text, evidence: s.evidence })) });
  const goal = `NEIS ${range.min}~${range.max}바이트(공백 포함 약 ${range.chars.min}~${range.chars.max}자)`;
  if (m.bytes < range.min) {
    const need = Math.round(((range.min + range.max) / 2 - m.bytes) / 2.6);
    const add = Math.max(1, Math.ceil(need / 55)); // 넘치면 fitByDropping이 문장을 빼서 맞춘다
    return [
      `직전 답은 ${m.bytes}바이트(${m.chars}자)로 ${goal}보다 짧습니다. 약 ${need}자가 더 필요합니다.`,
      `직전 답: ${prev}`,
      `직전 답의 문장은 고치지 말고 그대로 두고, 새 문장 ${add}개(각각 60~80자)를 알맞은 자리에 더해 전체를 다시 JSON으로 주세요.`,
      unusedIds.length ? `새 문장에는 아직 쓰지 않은 근거 ${unusedIds.join(', ')}를 먼저 반영하세요.` : '',
      '새 문장도 근거에 없는 활동·수치·성과를 지어내지 말고, 근거 속 장면을 더 구체적으로 풀어 씁니다: 어떤 방법으로 했는지, 어떤 과정을 거쳤는지, 거기서 드러난 역량과 태도, 이후의 변화. 이미 쓴 내용을 되풀이하지 않습니다. 문장마다 evidence를 답니다.'
    ].filter(Boolean).join('\n');
  }
  return [
    `직전 답은 ${m.bytes}바이트(${m.chars}자)로 ${goal}보다 깁니다. 약 ${Math.round((m.bytes - (range.min + range.max) / 2) / 2.6)}자를 줄여 주세요.`,
    `직전 답: ${prev}`,
    '겹치는 표현과 덜 중요한 수식어부터 덜어 내고, 근거와 핵심 장면은 남깁니다. 문장마다 evidence를 답니다.'
  ].join('\n');
}
// 범위보다 길면 AI에게 다시 묻지 않고 이 PC에서 문장 하나를 빼서 맞춰 본다(요금 없음).
// 뺄 때는 다른 문장이 같은 근거를 다루고 있는 문장을 먼저 뺀다. 맞출 수 없으면 null.
function fitByDropping(parsed, range) {
  if (neisBytes(parsed.text) <= range.max) return null;
  const n = parsed.sentences.length;
  const candidates = [];
  for (let i = 0; i < n; i++) {
    const rest = parsed.sentences.filter((_, j) => j !== i);
    const text = rest.map(s => s.text).join(' ');
    const b = neisBytes(text);
    if (b < range.min || b > range.max) continue;
    const covered = new Set(rest.flatMap(s => s.evidence));
    const lost = parsed.sentences[i].evidence.filter(id => !covered.has(id)).length;
    candidates.push({ i, lost, sentences: rest, text });
  }
  candidates.sort((x, y) => x.lost - y.lost || y.i - x.i);
  return candidates.length ? { ...parsed, sentences: candidates[0].sentences, text: candidates[0].text } : null;
}
// 끝까지 NEIS 한도를 넘으면 마지막 문장부터 덜어 낸다(한 문장은 남긴다).
function trimToMax(parsed, range) {
  const sentences = [...parsed.sentences];
  while (sentences.length > 1 && neisBytes(sentences.map(s => s.text).join(' ')) > range.maxBytes) sentences.pop();
  return { ...parsed, sentences, text: sentences.map(s => s.text).join(' ') };
}

const AREA_GUIDE = {
  subject: {
    label: '과목별 세부능력 및 특기사항',
    focus: '성취기준에 따른 성취수준의 특성, 학습활동 참여도와 태도, 자기주도적 학습에 의한 변화와 성장 정도를 중심으로 쓴다. 수업과 수행평가에서 관찰한 구체적 장면(무엇을 탐구·발표·해결했는지)과 거기서 드러난 역량을 연결한다.',
    topic: '과목', scene: '수업에서 드러나는 학습 태도와 역량 중심으로', general: '수업 활동, 과제, 모둠 활동, 질의응답 등'
  },
  // 아래 네 영역의 기준: 기재요령 제13조(창의적 체험활동상황)·제16조(행동특성 및 종합의견)와 그 해설
  autonomy: {
    label: '창의적 체험활동 중 자율·자치활동 특기사항',
    focus: '활동 결과에 대한 평가보다 활동 과정에서 드러난 개별적인 행동 특성, 참여도, 협력도, 활동 실적과 실제로 맡은 역할을 중심으로 쓴다. 행사와 활동을 나열하지 말고 그 안에서 이 학생이 무엇을 했는지 쓴다. 임원 경력이 근거에 있으면 "전교", "학년", "학급"을 구분해 쓰고 재임기간을 근거에 적힌 그대로 괄호 안에 넣는다. 재임기간·횟수·시간이 근거에 없으면 지어내지 않고 뺀다. 교과 수업 이야기는 쓰지 않는다.',
    scene: '학급·학교의 자율·자치활동에서 드러나는 참여 태도와 역할 중심으로', general: '학급 활동, 공동체 활동, 맡은 역할 등'
  },
  club: {
    label: '창의적 체험활동 중 동아리활동 특기사항',
    focus: '참여도, 협력도, 열성도, 특별한 활동 실적을 바탕으로 동아리에서 실제로 한 활동과 맡은 역할을 중심으로 쓴다. 동아리 이름과 이수시간은 NEIS가 자동으로 넣으므로 문장에 쓰지 않는다. 자율동아리·청소년단체·방과후 학교스포츠클럽의 활동 내용은 쓰지 않는다. 자율탐구활동은 자료 수집·분석 능력 같은 특성만 쓰고 산출물의 제목·연구 주제·참여 인원·소요 시간은 쓰지 않는다.',
    topic: '동아리', scene: '동아리활동에서 드러나는 참여도·협력도·열성도 중심으로', general: '동아리 활동, 맡은 역할, 부원과의 협력 등'
  },
  career: {
    label: '창의적 체험활동 중 진로활동 특기사항',
    focus: '진로 희망과 관련된 학생의 자질, 학생이 기울인 노력과 활동, 진로검사·진로상담에서 확인된 특성, 활동 참여도와 의욕, 태도의 변화를 실제 활동 위주로 쓴다. 희망 분야나 직업은 근거에 있을 때만 쓰고, 없으면 짐작하지 않는다. 특정 대학 이름, 기관·업체·강사 이름은 쓰지 않는다. 상담 기록은 진로와 관련된 것만 쓰고 가정 형편·건강·가족 이야기는 옮기지 않는다.',
    scene: '진로활동에서 드러나는 진로 탐색 태도와 노력 중심으로', general: '진로 탐색 활동, 자기 이해, 진로 계획 세우기 등'
  },
  behavior: {
    label: '행동특성 및 종합의견',
    focus: '학급 담임교사가 학년 동안 지속적으로 관찰한 학습·행동·인성을 종합해 학생을 총체적으로 이해할 수 있게 쓴다. 한 과목의 수업 내용을 되풀이하지 말고, 여러 장면에서 드러난 성품·태도·대인관계와 성장 정도, 발전 가능성을 쓴다. 부족한 점은 낙인이 되지 않게 구체적인 행동과 나아지는 모습으로 쓴다. 상담 기록 속 가정 형편·건강·가족·교우 갈등 같은 사적인 사정은 옮기지 않는다. 영재교육 내용은 쓰지 않는다.',
    scene: '학교생활 전반에서 드러나는 성품·태도·대인관계 중심으로', general: '학급 생활, 학습 태도, 친구 관계, 맡은 일 등'
  }
};

const BANNED = [
  '공인어학시험(TOEIC·HSK 등) 이름·점수',
  '교내·외 대회 이름, 참가 사실, 수상 실적(행사로 바꿔 쓰기도 금지)',
  '교외상(표창장·감사장 등), 인증시험, 자격증 이름·취득 사실',
  '모의고사·학력평가 성적, 등급·석차·원점수, 수행평가 점수 같은 성적 수치',
  '논문 투고·학회 발표, 도서 출간, 특허 등 지식재산권',
  '해외 활동, 부모·친척의 직업·지위 암시, 장학금',
  '특정 대학명·기관명·상호명·강사명, 학교명·학교 축제명·학교 별칭',
  '방과후학교, MOOC·KOCW, 학원·과외 등 사교육',
  '연구보고서(소논문)의 제목·주제·참여 인원·소요 시간'
];

const TRAITS_ONLY_BASE = 150;
const TRAITS_ONLY_PER = 180;

// AI가 생기부 문장 대신 거절·안내 글을 돌려준 경우(JSON이 아니고 마크다운·목록·"작성할 수 없습니다" 따위).
function looksLikeRefusal(parsed, raw) {
  if (parsed.structured) return false;
  return /할 수 없|작성하기 어렵|자료가 (없|필요)|근거가 (없|필요)|제공해 주|알려 주시면|\*\*|^\s*(?:\d+\.|[-*])\s/m.test(String(raw || ''));
}

function evidenceLine(e) {
  const head = [e.id, e.kind, e.date].filter(Boolean).join(' · ');
  return `- [${head}] ${String(e.text || '').replace(/\s+/g, ' ').trim()}`;
}

// 입력: { area, subject, evidence:[{id,kind,date,text}], traits:[string], style, targetBytes, maxChars, tone }
function buildPrompt(input) {
  const area = AREA_GUIDE[input.area] || AREA_GUIDE.subject;
  const evidence = (input.evidence || []).filter(e => e && String(e.text || '').trim());
  const traits = (input.traits || []).map(t => String(t).trim()).filter(Boolean);
  // 관찰 기록·보고서 없이 특성만 있는 학생: 특성 하나를 두어 문장으로 풀 만큼만 쓴다(그보다 길면 지어내게 된다).
  const traitsOnly = !evidence.length && traits.length > 0;
  const wanted = Number(input.targetBytes) || 0;
  const traitsCap = TRAITS_ONLY_BASE + TRAITS_ONLY_PER * traits.length;
  const range = lengthRange(traitsOnly ? Math.min(wanted || Infinity, traitsCap) : wanted, input.maxChars);
  const system = [
    '당신은 한국 고등학교 교사가 학교생활기록부 문장을 다듬는 것을 돕는 보조 도구입니다.',
    '「2026학년도 학교생활기록부 기재요령(고등학교)」을 반드시 지킵니다. 최종 입력과 책임은 교사에게 있습니다.',
    '가장 중요한 원칙: 교사가 준 근거에 있는 사실만 씁니다. 근거에 없는 활동·수치·성과·감정·진로를 지어내거나 부풀리지 않습니다. 분량은 지어내서 채우지 말고, 근거 속 장면을 구체적으로 풀어 채웁니다.',
    `영역: ${area.label}. ${area.focus}`,
    '문체: 학생 이름이나 "학생은", "이 학생은" 같은 주어를 쓰지 않고, 문장을 "~함.", "~임.", "~음.", "~보임."처럼 명사형으로 끝맺습니다. 1인칭(나는, 저는)과 "~습니다"체를 쓰지 않습니다.',
    '단순 나열을 피하고, 활동 → 드러난 역량 → 변화·성장의 흐름이 보이게 씁니다. 과장된 수식어(매우 탁월한, 놀라운 등)를 남발하지 않습니다.',
    `다음은 어떤 경우에도 쓰지 않습니다: ${BANNED.join('; ')}.`,
    '근거 글 속 [학생A], 학생B 같은 기호는 다른 학생이거나 이 학생을 가린 것입니다. 결과 문장에 기호나 다른 학생 이야기를 넣지 말고, "모둠원", "친구"처럼 씁니다.',
    '"학생 보고서" 근거는 학생이 직접 쓴 산출물입니다. 학생의 문장을 그대로 옮기거나 짜깁기하지 말고, 보고서에서 확인되는 수행 사실(탐구 주제의 성격, 탐구 방법, 자료 해석, 결론을 끌어낸 과정)과 "교사 평가"를 중심으로 교사가 관찰한 문장으로 새로 씁니다. 보고서 제목, 참고 도서·논문·웹사이트 이름, 외부 기관·대학 이름, 보고서 속 수치는 옮기지 않습니다.',
    '교사가 고른 특성은 근거와 어긋나지 않을 때만 반영합니다. 개선이 필요한 특성은 성장을 돕는 교육적 관점에서 완곡하고 구체적으로 씁니다.',
    `분량: NEIS 바이트로 ${range.min}~${range.max}바이트에 맞춥니다(한글 1자 3바이트, 띄어쓰기·숫자·문장부호 1바이트). 공백 포함 약 ${range.chars.min}~${range.chars.max}자, ${Math.max(2, Math.round(range.chars.max / 90))}문장 안팎입니다. 이 범위보다 짧으면 안 되고, ${range.maxBytes}바이트는 절대 넘지 않습니다.`,
    '출력은 JSON 하나만: {"sentences":[{"text":"문장.","evidence":["E1"]}]}. 각 문장의 evidence에는 그 문장의 근거가 된 id(E·M·T로 시작)를 하나 이상 넣습니다. 근거로 댈 수 없는 문장은 쓰지 않습니다. 설명이나 마크다운은 쓰지 않습니다.'
  ].join('\n');
  const user = [
    input.subject && area.topic ? `${area.topic}: ${String(input.subject).trim()}` : '',
    evidence.length ? `교사의 관찰·평가 근거:\n${evidence.map(evidenceLine).join('\n')}` : '교사의 관찰·평가 근거: (없음)',
    traits.length ? `교사가 고른 학생 특성:\n${traits.map((t, i) => `- [T${i + 1}] ${t}`).join('\n')}` : '',
    traitsOnly ? `이 학생은 관찰 기록·보고서 없이 교사가 고른 특성만 있습니다. 거절하거나 자료를 요청하지 말고 반드시 JSON으로 문장을 씁니다. 교사가 한 해 동안 본 이 학생의 모습을 특성으로 고른 것이므로, 각 특성을 ${area === AREA_GUIDE.subject && input.subject ? `${String(input.subject).trim()} ` : ''}${area.scene} 자연스럽게 풀어 씁니다. 교사가 고르지 않은 특성(예: 질문을 자주 함, 발표에 적극적)을 덧붙이지 않고, 같은 뜻을 되풀이하지 않습니다. 특정 활동 이름·주제·장면·수치·결과물은 지어내지 않고, 이 영역 전반에 대해 쓸 수 있는 일반적 표현(${area.general})만 씁니다. 각 문장의 evidence에는 반영한 특성의 T 번호를 넣습니다.` : '',
    input.style ? `교사 문체 예시(문체만 참고하고 내용은 가져오지 말 것):\n${String(input.style).trim()}` : '',
    input.tone === 'shorter' ? '이전보다 더 짧고 핵심만 담아 주세요.' : input.tone === 'longer' ? '근거 안에서 장면을 더 구체적으로 풀어 주세요. 분량 한도는 지킵니다.' : '',
    '위 근거로 문장을 써 주세요.'
  ].filter(Boolean).join('\n\n');
  return { system, user, range, traitsOnly, capped: traitsOnly && (!wanted || wanted > traitsCap), traitIds: traits.map((t, i) => ({ id: `T${i + 1}`, text: t })) };
}

// AI 답에서 JSON을 꺼낸다. 코드 블록·앞뒤 설명이 붙어도 견딘다.
function extractJson(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

// 결과 문장에서 가명 기호와 주어를 걷어 낸다(학생 이름은 생기부 문장에 들어가지 않는다).
function cleanSentence(s) {
  return String(s || '')
    .replace(/\[?학생[A-Z]{1,2}\]?(?:은|는|이|가|의|을|를|와|과)?\s?/g, '')
    .replace(/\[(?:학생|이름\d+|학번|반번호|학년반번호|번호|전화번호|이메일)\]\s?/g, '')
    .replace(/^(?:이\s)?학생(?:은|는|이)\s/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// 답을 문장 목록으로. 알 수 없는 근거 id는 버린다. JSON이 아니면 문장으로 잘라 근거 없음으로 둔다.
function parseResult(raw, validIds) {
  const valid = new Set(validIds || []);
  const json = extractJson(raw);
  let sentences = [];
  if (json && Array.isArray(json.sentences)) {
    sentences = json.sentences.map(s => ({
      text: cleanSentence(typeof s === 'string' ? s : s && s.text),
      evidence: (Array.isArray(s && s.evidence) ? s.evidence : []).map(x => String(x).trim()).filter(id => valid.has(id))
    }));
  } else {
    const plain = String(raw || '').replace(/```[\s\S]*?```/g, '').trim();
    sentences = (plain.match(/[^.!?\n]+[.!?]?/g) || []).map(t => ({ text: cleanSentence(t), evidence: [] }));
  }
  sentences = sentences.filter(s => s.text).map(s => ({ ...s, text: /[.!?]$/.test(s.text) ? s.text : s.text + '.' }));
  return { sentences, text: sentences.map(s => s.text).join(' '), structured: !!json };
}

// 다른 학생 문장과 겹친 한 문장을 다시 쓰게 하는 지시문.
// 입력: { area, subject, sentence, context, evidence:[{id,kind,date,text}], traits, avoid:[string], minBytes, maxBytes }
function buildRewritePrompt(input) {
  const area = AREA_GUIDE[input.area] || AREA_GUIDE.subject;
  const system = [
    '당신은 한국 고등학교 교사가 학교생활기록부 문장을 다듬는 것을 돕는 보조 도구입니다.',
    '한 학생의 생기부 문장이 다른 학생의 문장과 겹칩니다. 그 문장 하나만 이 학생에게 맞게 다시 씁니다. 거절하거나 자료를 요청하지 않습니다.',
    '가장 중요한 원칙: "고칠 문장"과 "이 학생의 근거"에 있는 사실만 씁니다. 겹치지 않게 하려고 새로운 활동·역할·수치·성과를 지어내지 않습니다. 고칠 문장의 핵심 내용은 남깁니다.',
    '근거에 이 학생만의 구체적인 장면이 있으면 그것을 살려 구별합니다. 없으면 같은 사실을 다른 낱말, 다른 문장 구조, 다른 순서로 씁니다. 낱말 한두 개나 끝맺음만 바꾸는 것으로는 부족합니다.',
    '"피할 문장"과 표현이 겹치지 않아야 합니다. 피할 문장은 다른 학생의 것이므로 거기에만 있는 내용을 가져오지 않습니다. "같은 글의 나머지"에 이미 있는 내용도 되풀이하지 않습니다.',
    `영역: ${area.label}. ${area.focus}`,
    '문체: "학생은" 같은 주어를 쓰지 않고 "~함.", "~임.", "~보임."처럼 명사형으로 끝맺습니다. 과장하지 않습니다. 학생을 가리키는 기호를 쓰지 않습니다.',
    `다음은 어떤 경우에도 쓰지 않습니다: ${BANNED.join('; ')}.`,
    '"학생 보고서" 근거는 학생이 쓴 글이므로 문장을 그대로 옮기지 않습니다.',
    `분량: 한 문장으로, ${input.minBytes}~${input.maxBytes}바이트(공백 포함 약 ${Math.round(input.minBytes / 2.55)}~${Math.round(input.maxBytes / 2.65)}자)로 씁니다.`,
    '출력은 JSON 하나만: {"sentence":"다시 쓴 문장."}. 설명이나 마크다운은 쓰지 않습니다.'
  ].join('\n');
  const evidence = (input.evidence || []).filter(e => e && String(e.text || '').trim());
  const user = [
    input.subject && area.topic ? `${area.topic}: ${String(input.subject).trim()}` : '',
    `고칠 문장:\n${input.sentence}`,
    `이 학생의 근거:\n${evidence.length ? evidence.map(evidenceLine).join('\n') : '(없음. 고칠 문장에 있는 사실만 쓸 것)'}`,
    (input.traits || []).length ? `교사가 고른 이 학생의 특성: ${input.traits.join(', ')}` : '',
    input.context ? `같은 글의 나머지(되풀이하지 말 것):\n${input.context}` : '',
    (input.avoid || []).length ? `피할 문장(다른 학생의 것):\n${input.avoid.map(t => `- ${t}`).join('\n')}` : ''
  ].filter(Boolean).join('\n\n');
  return { system, user };
}
function parseRewrite(raw) {
  const json = extractJson(raw);
  const text = json && typeof json.sentence === 'string' ? cleanSentence(json.sentence.replace(/\s+/g, ' ')) : '';
  return text ? (/[.!?]$/.test(text) ? text : text + '.') : '';
}
// 고친 문장에 원래 문장·근거에 없던 숫자가 생겼는지(지어낸 수치 막기)
function newNumbers(text, sources) {
  const known = new Set((sources.join(' ').match(/\d+(?:\.\d+)?/g)) || []);
  return (String(text).match(/\d+(?:\.\d+)?/g) || []).filter(n => !known.has(n));
}

module.exports = { buildRewritePrompt, parseRewrite, newNumbers, looksLikeRefusal, TRAITS_ONLY_BASE, TRAITS_ONLY_PER, lengthRange, measure, fits, lengthGap, lengthFixPrompt, fitByDropping, trimToMax, buildPrompt, parseResult, cleanSentence, extractJson, AREA_GUIDE };
