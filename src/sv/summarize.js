// 확인서 요약을 두 단계로 나눠 AI에 맡긴다.
//  1단계: 확인서를 몇 건씩 묶어 보내 확인서마다 따로 정리한다(긴 확인서도 짧은 확인서도 같은 무게).
//  2단계: 정리된 짧은 내용만 모아 접수 요약·공통 진술·쟁점을 만든다.
// 한 번에 많이 보내면 AI가 빈 답을 보내거나 길게 쓴 학생 쪽으로 치우치기 쉬워서 이렇게 나눈다.
// call(system, user, maxTokens) → { result } | { error } 를 넘겨받으므로 클라우드·로컬 AI 모두 같은 흐름을 쓴다.
'use strict';
const { SUMMARY_PROMPT } = require('./mask');

const STATEMENT_PROMPT = [
  '당신은 학교폭력 책임교사를 돕는 문서 정리 도우미입니다. 아래는 학생들이 직접 쓴 작성 확인서 몇 건입니다.',
  '학생 이름·학교·연락처는 [학생A], [학생B], [학교1] 같은 기호로 가려져 있습니다. 기호를 그대로 쓰고, 실제 이름을 추측하거나 만들지 마세요. 기호의 알파벳 순서는 아무 의미가 없으며, 누가 피해자·가해자인지는 알려 주지 않았으니 짐작하지 마세요.',
  '확인서 하나하나를 따로, 같은 무게로 정리하세요. 어느 쪽이 맞는지 판단하지 말고 그 학생이 쓴 내용만 옮기세요.',
  '모든 내용은 "~라고 진술함"처럼 그 학생의 주장으로 쓰세요. 확인서에 없는 사실·동기·감정·정도 표현을 덧붙이지 마세요.',
  '반드시 한국어로, 아래 JSON 하나만 출력하세요. 받은 확인서를 하나도 빠뜨리지 말고 확인서 번호 순서대로 쓰세요.',
  '{"확인서별":[{"확인서":"확인서 번호(예: 확인서3)","학생":"작성한 학생 기호","주장":"이 확인서의 핵심 주장 1~3문장","인정":"상대 주장 중 인정한 내용(없으면 빈칸)","부인":"부인하거나 다르게 설명한 내용(없으면 빈칸)","언급":"확인서에 나온 일시·장소·관련 학생(없으면 빈칸)"}]}'
].join('\n');

// 확인서가 이 정도 이하이면 한 번에 요약한다.
const SINGLE_MAX_ITEMS = 3;
const SINGLE_MAX_CHARS = 3000;
// 1단계에서 한 번에 보낼 묶음 크기
const BATCH_ITEMS = 4;
const BATCH_CHARS = 3500;

function parseJson(raw) {
  const t = String(raw || '').replace(/```(?:json)?/gi, '');
  try { return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { return null; }
}

function batches(items) {
  const out = []; let cur = [], size = 0;
  items.forEach(it => {
    const n = it.text.length + it.head.length;
    if (cur.length && (cur.length >= BATCH_ITEMS || size + n > BATCH_CHARS)) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += n;
  });
  if (cur.length) out.push(cur);
  return out;
}

const block = it => `${it.head}\n${it.text}`;

// 빈 답이거나 형식이 깨졌으면 한 번 더 시도한다.
async function ask(call, system, user, maxTokens, needJson) {
  let last = null;
  for (let i = 0; i < 2; i++) {
    const r = await call(system, user, maxTokens);
    if (r && r.error) return r;
    const text = String((r && r.result) || '');
    if (text.trim() && (!needJson || parseJson(text))) return { result: text };
    last = text.trim() ? 'AI 답이 정해진 형식이 아니었습니다.' : 'AI가 빈 답을 보냈습니다.';
  }
  return { error: last };
}

// items: [{ n: 확인서 번호, head: '[확인서3] 작성: [학생C] (최초)', text: 가린 확인서 내용 }]
async function summarizeStatements(items, call, onStep) {
  const list = (items || []).filter(it => it && String(it.text || '').trim());
  if (!list.length) return { error: '요약할 확인서 내용이 없습니다.' };
  const total = list.reduce((n, it) => n + it.text.length, 0);
  const step = msg => { if (onStep) onStep(msg); };

  if (list.length <= SINGLE_MAX_ITEMS && total <= SINGLE_MAX_CHARS) {
    step('요약하는 중');
    const r = await ask(call, SUMMARY_PROMPT, `작성 확인서 ${list.length}건\n\n${list.map(block).join('\n\n')}`, 6000, true);
    return r.error ? { error: r.error, stage: '요약' } : { result: r.result, staged: false };
  }

  // 1단계: 확인서별 정리
  const per = {};
  const groups = batches(list);
  for (let g = 0; g < groups.length; g++) {
    const grp = groups[g];
    step(`확인서 정리 ${g + 1}/${groups.length}`);
    const r = await ask(call, STATEMENT_PROMPT, `작성 확인서 ${grp.length}건\n\n${grp.map(block).join('\n\n')}`, 3000, true);
    const label = `1단계(확인서${grp[0].n}${grp.length > 1 ? '~' + grp[grp.length - 1].n : ''} 정리)`;
    if (r.error) return { error: r.error, stage: label };
    const rows = (parseJson(r.result) || {})['확인서별'];
    (Array.isArray(rows) ? rows : []).forEach(row => {
      const m = String((row && row['확인서']) || '').match(/\d+/);
      const n = m ? Number(m[0]) : NaN;
      if (grp.some(it => it.n === n) && !per[n]) per[n] = row;
    });
  }

  // AI가 빠뜨린 확인서는 원문(앞부분)을 그대로 넘겨 2단계에서도 빠지지 않게 한다.
  const lines = list.map(it => {
    const row = per[it.n];
    if (!row) return `${it.head}\n(정리되지 않아 원문 일부) ${it.text.slice(0, 600)}`;
    const part = (k, v) => (v && String(v).trim() ? ` ${k}: ${String(v).trim()}` : '');
    return `${it.head}\n주장: ${String(row['주장'] || '').trim()}${part('인정', row['인정'])}${part('부인', row['부인'])}${part('언급', row['언급'])}`;
  });

  // 2단계: 전체 요약
  step('전체 요약');
  const r = await ask(call, SUMMARY_PROMPT,
    `아래는 작성 확인서 ${list.length}건을 확인서마다 따로 정리한 내용입니다. 이 내용만 근거로 정리하세요.\n\n${lines.join('\n\n')}`, 5000, true);
  if (r.error) return { error: r.error, stage: '2단계(전체 요약)' };

  // 확인서별 주장은 1단계 결과를 그대로 써서, 모든 확인서가 빠짐없이 같은 무게로 남게 한다.
  const final = parseJson(r.result) || {};
  final['학생별'] = list.map(it => {
    const row = per[it.n];
    const who = (it.head.match(/작성:\s*(\[[^\]]+\])/) || [])[1] || '';
    if (!row) return { '확인서': `확인서${it.n}`, '학생': who, '주장': '(AI가 정리하지 못했습니다. 원문을 확인해 주세요.)' };
    const extra = [row['인정'] && `인정: ${row['인정']}`, row['부인'] && `부인: ${row['부인']}`].filter(v => v && String(v).trim().length > 4).join(' / ');
    return { '확인서': `확인서${it.n}`, '학생': row['학생'] || who, '주장': String(row['주장'] || '').trim() + (extra ? ` (${extra})` : '') };
  });
  return { result: JSON.stringify(final), staged: true, missing: list.filter(it => !per[it.n]).map(it => it.n) };
}

module.exports = { summarizeStatements, STATEMENT_PROMPT, parseJson };
