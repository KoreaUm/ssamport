// 학생 작성 확인서를 AI로 요약하기 전에 누구인지 알 수 있는 말을 가리고, 받은 답은 PC 안에서 되돌린다.
// 화면(가리기·미리보기)과 메인 프로세스(보내기 직전 마지막 점검)가 같은 규칙을 쓴다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SvMask = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 이름 글자 사이에 띄어쓰기가 들어가도 찾는다(예: 김 민 수).
  const spaced = s => [...String(s)].map(escRe).join('\\s?');

  // 관련 학생마다 '학생A', '학생B' 같은 기호를 정한다.
  // 기호에 피해·가해 구분을 넣지 않아, AI가 누가 피해자인지 전제를 깔고 읽지 않게 한다.
  // 신고한 학생이 늘 '학생A'가 되지 않도록, 기호를 붙이는 순서를 명단(이름들)에 따라 섞는다. 같은 명단이면 늘 같은 기호가 된다.
  const hash = t => { let h = 2166136261; for (const ch of String(t)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
  const letterCode = i => '학생' + (i < 26 ? LETTERS[i] : LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26]);
  function codesFor(students) {
    const list = (students || []).filter(s => s && String(s.name || '').trim()).map(s => ({ name: String(s.name).trim(), role: String(s.role || '') }));
    const seed = hash(list.map(x => x.name).sort().join('|'));
    const order = list.map((x, i) => ({ i, k: hash(seed + ':' + x.name) })).sort((a, b) => a.k - b.k || a.i - b.i);
    const codes = []; order.forEach((o, j) => { codes[o.i] = letterCode(j); });
    return list.map((x, i) => ({ code: codes[i], name: x.name, role: x.role }));
  }
  // 예전 버전(피해관련A·가해관련1 기호)으로 받아 둔 요약을 되돌리기 위해 남겨 둔다.
  function legacyCodes(students) {
    const n = { v: 0, o: 0, b: 0, w: 0, e: 0 };
    return (students || []).filter(s => s && String(s.name || '').trim()).map(s => {
      const r = String(s.role || '');
      const k = /쌍방/.test(r) ? 'b' : /피해/.test(r) ? 'v' : /가해/.test(r) ? 'o' : /목격/.test(r) ? 'w' : 'e';
      const i = n[k]++;
      const code = k === 'v' ? `피해관련${LETTERS[i] || i + 1}` : k === 'o' ? `가해관련${i + 1}` : k === 'b' ? `쌍방관련${i + 1}` : k === 'w' ? `목격학생${i + 1}` : `관련학생${i + 1}`;
      return { code, name: String(s.name).trim() };
    });
  }

  // 가릴 말 목록(긴 것부터)을 만든다. 세 글자 이름은 성을 뺀 두 글자(부르는 이름)도 함께 가린다.
  function buildTerms({ students, schools, extra }) {
    const terms = [];
    const add = (text, code, kind) => { const t = String(text || '').trim(); if (t && !terms.some(x => x.text === t)) terms.push({ text: t, code, kind }); };
    codesFor(students).forEach(({ code, name }) => {
      add(name, code, 'name');
      if (name.length === 3 && /^[가-힣]+$/.test(name)) add(name.slice(1), code, 'given');
      if (name.length === 4 && /^[가-힣]+$/.test(name)) add(name.slice(2), code, 'given');
    });
    let k = 1;
    (schools || []).filter(Boolean).forEach(s => {
      const full = String(s).trim(); if (!full) return; const code = `학교${k++}`;
      add(full, code, 'school');
      const short = full.replace(/초등학교$/, '초').replace(/중학교$/, '중').replace(/고등학교$/, '고');
      if (short !== full && short.length >= 2) add(short, code, 'school');
    });
    let j = 1;
    (extra || []).forEach(t => { const text = String(t && t.text !== undefined ? t.text : t).trim(); if (text) add(text, (t && t.code) || `가린말${j++}`, 'extra'); });
    return terms.sort((a, b) => b.text.length - a.text.length);
  }

  const AUTO = [
    { re: /01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/g, code: '전화번호' },
    { re: /0\d{1,2}[\s.-]\d{3,4}[\s.-]\d{4}/g, code: '전화번호' },
    { re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, code: '이메일' },
    { re: /\d{6}\s?-\s?[1-4]\d{6}/g, code: '주민번호' },
    { re: /(?<![\d,])[1-6]\d{4}(?!\d|,\d|\s?원)/g, code: '학번' },
    { re: /\d\s?학년\s?\d{1,2}\s?반\s?\d{1,2}\s?번/g, code: '학년반번호' },
    { re: /(?:@|instagram\.com\/|insta\s?:?\s?)[A-Za-z0-9._]{3,30}/gi, code: '계정' }
  ];

  // 가린 글과 함께, 무엇이 몇 번 가려졌는지 돌려준다.
  function mask(text, terms) {
    let out = String(text || ''); const hits = {};
    const count = (code, original) => { const h = hits[code] = hits[code] || { code, originals: {}, n: 0 }; h.n++; h.originals[original] = 1; };
    (terms || []).forEach(t => {
      out = out.replace(new RegExp(t.kind === 'name' || t.kind === 'given' ? spaced(t.text) : escRe(t.text), 'g'), m => { count(t.code, m); return `[${t.code}]`; });
    });
    AUTO.forEach(a => { out = out.replace(a.re, m => { count(a.code, m); return `[${a.code}]`; }); });
    return { text: out, hits: Object.values(hits).map(h => ({ code: h.code, n: h.n, originals: Object.keys(h.originals) })) };
  }

  // 보내기 직전, 가렸어야 할 말이 글에 남아 있는지 다시 본다.
  function leftovers(text, terms) {
    const t = String(text || ''); const found = [];
    (terms || []).forEach(x => { if (new RegExp(x.kind === 'name' || x.kind === 'given' ? spaced(x.text) : escRe(x.text)).test(t)) found.push(x.text); });
    AUTO.forEach(a => { const m = t.match(new RegExp(a.re.source, a.re.flags.replace('g', ''))); if (m) found.push(m[0]); });
    return found;
  }

  // AI가 돌려준 기호를 실제 이름으로 바꾼다. 기호가 학생 기호가 아니면(전화번호 등) 그대로 둔다.
  function unmask(text, students, terms) {
    const map = {}; legacyCodes(students).forEach(({ code, name }) => { map[code] = name; }); codesFor(students).forEach(({ code, name }) => { map[code] = name; });
    // 학교·직접 추가한 가릴 말도 원래 말로 되돌린다(같은 기호면 먼저 나온 긴 말을 쓴다).
    (terms || []).filter(t => t.kind !== 'given').forEach(t => { if (!map[t.code] || map[t.code].length < t.text.length) map[t.code] = t.text; });
    // 이름 뒤 조사를 받침에 맞게 고친다(장지훈와 → 장지훈과).
    const fix = (name, rest) => {
      const last = String(name).slice(-1).charCodeAt(0); const batchim = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0;
      const rules = batchim ? [['랑', '이랑'], ['와', '과'], ['는', '은'], ['가', '이'], ['를', '을'], ['야', '아']] : [['이랑', '랑'], ['과', '와'], ['은', '는'], ['을', '를'], ['아', '야']];
      if (!batchim && rest === '이') return '가';
      const hit = rules.find(([from]) => rest.startsWith(from) && !(batchim && from === '랑' && rest.startsWith('이랑')));
      return hit ? hit[1] + rest.slice(hit[0].length) : rest;
    };
    const swap = (src, re, pick) => src.replace(new RegExp('(?:' + re.source + ')([가-힣]{0,2})', re.flags), (...a) => { const groups = a.slice(1, -2); const tail = groups[groups.length - 1] || ''; const name = pick(groups.slice(0, -1)); return name ? name + fix(name, tail) : a[0]; });
    let out = String(text || '').replace(/학생\s([A-Z]{1,2})(?![A-Za-z0-9])/g, '학생$1');
    out = swap(out, /\[?(학생[A-Z]{1,2}(?![A-Za-z])|피해관련[A-Z]|가해관련\d+|쌍방관련\d+|목격학생\d+|관련학생\d+)\]?|\[?(학교\d+|가린말\d+)\]?/g, g => map[g[0] || g[1]]);
    // AI가 '[학생I]' 대신 'I'처럼 알파벳만 남겨 답하는 경우가 있다.
    // 다른 영문·숫자와 붙어 있지 않은 한두 글자 대문자가 이 사안의 학생 기호와 맞을 때만 되돌린다(PC방, A4 등은 그대로).
    out = swap(out, /(?<![A-Za-z0-9])\[?([A-Z]{1,2})\]?(?![A-Za-z0-9])/g, g => map['학생' + g[0]]);
    return out;
  }

  // 화면에 보여 줄 기호 대응표(이 PC 안에서만). 알파벳 순.
  function legend(students) {
    return codesFor(students).slice().sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code)).map(c => ({ code: c.code, letter: c.code.replace('학생', ''), name: c.name, role: c.role }));
  }

  // AI에게 주는 요약 지시문. 앱 안 AI 호출과 '프롬프트 복사'(무료 웹 AI용)가 같은 글을 쓴다.
  const SUMMARY_PROMPT = [
  '당신은 학교폭력 책임교사를 돕는 문서 정리 도우미입니다. 아래는 학생들이 직접 쓴 작성 확인서입니다.',
  '학생 이름·학교·연락처는 [학생A], [학생B], [학교1] 같은 기호로 가려져 있습니다. 실제 이름을 추측하거나 만들지 마세요.',
  '학생을 가리킬 때는 반드시 대괄호까지 포함해 [학생A], [학생B]처럼 받은 기호를 그대로 쓰세요. "A", "학생 A", "A학생"처럼 줄여 쓰지 마세요. 그래야 교사가 실제 이름으로 되돌릴 수 있습니다.',
  '기호의 알파벳 순서는 아무 의미가 없습니다. 누가 신고했는지, 누가 피해자·가해자인지 알려 주지 않았으니 짐작하지 마세요.',
  '',
  '[가장 중요한 원칙: 중립]',
  '이 요약은 학교폭력 여부를 판단하기 전 단계의 기록입니다. 어느 한쪽 편에서 쓰지 말고, 모든 학생의 진술을 같은 무게로 옮기세요.',
  '1. 확인서마다 같은 비중으로 다루세요. 길게 쓴 확인서라고 더 많이, 짧게 쓴 확인서라고 덜 다루지 마세요. 짧은 확인서의 주장도 빠짐없이 옮기세요.',
  '2. 어떤 학생의 주장도 사실처럼 쓰지 마세요. 모든 내용은 "[누구]는 ~라고 진술함"처럼 누가 한 말인지 밝혀 쓰세요. 이것은 모든 학생에게 똑같이 적용합니다.',
  '3. "괴롭혔다", "따돌렸다", "폭행했다", "장난이었다" 같은 말은 그 말을 한 학생의 주장으로만 인용하세요. 요약하는 사람의 말로 쓰지 마세요.',
  '4. 상대가 인정한 부분, 부인한 부분, 다르게 설명한 부분을 모두 쓰세요. 부인하거나 반박한 진술을 빼거나 줄이지 마세요.',
  '5. "심하게", "상습적으로", "일방적으로", "단순한" 같이 정도를 키우거나 줄이는 말을 확인서에 없으면 쓰지 마세요.',
  '6. 진술한 학생 수나 확인서 분량으로 어느 쪽이 맞는지 정하지 마세요.',
  '7. 학생들의 진술이 서로 같은 부분은 공통진술에, 다른 부분은 쟁점에 쓰세요.',
  '8. 확인서에 적힌 내용만 쓰세요. 적혀 있지 않은 사실, 동기, 감정, 결과를 덧붙이지 마세요. 날짜·시간·장소·횟수가 없으면 비워 두세요.',
  '9. 누가 피해자·가해자인지 정하거나 부르지 마세요. 학생은 기호로만 부르고, "피해", "가해" 같은 말은 학생이 직접 쓴 표현을 인용할 때만 쓰세요.',
  '10. 목격 진술이라고 표시된 확인서는 당사자가 아닌 학생의 진술로 다루세요.',
  '',
  '반드시 한국어로, 아래 JSON 하나만 출력하세요. 설명이나 코드블록은 쓰지 마세요.',
  '{"접수요약":"사안접수 보고서의 내용 칸에 넣을 글. 무엇이 신고되었는지(누가 무엇을 신고했다고 진술했는지)와, 그에 대한 각 학생의 진술(인정·부인·다른 설명)과 목격 진술을 모두 담아 육하원칙으로 간략히 씀. 모든 확인서를 한 번 이상 인용하고, 같은 주장은 묶어 써도 됨. 각 문장 끝에 근거 확인서 번호를 (확인서1, 확인서3)처럼 붙임",',
  ' "학생별":[{"확인서":"확인서 번호","학생":"기호","주장":"그 확인서의 핵심 주장 1~2문장(인정한 것과 부인한 것을 모두)"}]  ← 확인서 하나당 한 항목, 빠짐없이, 확인서 번호 순서대로,',
  ' "공통진술":["여러 학생이 똑같이 진술한 내용 (근거 확인서 번호)"],',
  ' "쟁점":[{"쟁점":"서로 말이 다르거나 확인이 필요한 점","주장":[{"학생":"기호","주장":"이 쟁점에 대한 그 학생의 진술"}],"목격진술":"목격 진술 확인서의 관련 내용(없으면 빈칸)","근거":"확인서 번호"}],',
  ' "빠진정보":["확인서에 없어 추가 조사가 필요한 정보(예: 정확한 날짜, 장소)"]}'
  ].join('\n');

  // AI 요약이 한쪽 진술에 치우쳤는지 앱이 직접 확인한다(어떤 AI를 쓰든 같은 기준).
  // count: 보낸 확인서 번호 목록, data: 읽어 낸 답
  // 교육청에 보내는 글에는 '(확인서1, 확인서2)' 같은 번호를 쓰지 않는다(스캔본은 순서가 섞여 번호가 맞지 않는다).
  // AI에게는 점검용으로 번호를 달게 하고, 화면·복사·사안 내용에 넣기 전에 여기서 지운다.
  function stripCites(text) {
    return String(text || '')
      .replace(/\s*[(（\[]\s*(?:근거\s*[:：]\s*)?확인서\s*\d+(?:\s*(?:[,，·、~∼-]|와|및|등)\s*(?:확인서\s*)?\d+)*\s*(?:등)?\s*[)）\]]/g, '')
      .replace(/(?:확인서\s*\d+\s*(?:[,，·、]|와|및)\s*)*확인서\s*\d+\s*(?:에서는|에서|에는|에|의)?\s*/g, '')
      .replace(/\s+([.,。])/g, '$1').replace(/[ \t]{2,}/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  function balanceCheck(data, numbers, label) {
    const out = []; if (!data) return out;
    const name = label || (n => `확인서${n}`); const names = list => list.map(name).join(', ');
    const cited = t => new Set([...String(t || '').matchAll(/확인서\s*(\d+)/g)].map(m => Number(m[1])));
    const nums = (numbers || []).map(Number);
    const per = new Set((data['학생별'] || []).flatMap(x => [...cited(`${x['확인서'] || ''} ${x['근거'] || ''}`)]));
    const missPer = nums.filter(n => !per.has(n));
    if (missPer.length) out.push(`학생별 주장에 ${names(missPer)}의 확인서 내용이 없습니다.`);
    const inSum = cited(data['접수요약']);
    const missSum = nums.filter(n => !inSum.has(n));
    if (missSum.length && nums.length > 1) out.push(`접수 요약에 ${names(missSum)}의 진술이 들어가지 않았습니다. 한쪽 주장만 담겼을 수 있습니다.`);
    // 누가 한 말인지 밝히지 않은 단정적인 문장
    const sentences = String(data['접수요약'] || '').split(/(?<=[.다함음])\s+|\n/).map(t => t.trim()).filter(t => t.length > 6);
    const bare = sentences.filter(t => !/진술|주장|라고|이라고|밝힘|말함|답함|부인|인정|설명|신고|작성/.test(t));
    if (bare.length) { const b = stripCites(bare[0]); out.push(`누가 한 말인지 밝히지 않은 문장이 있습니다: “${b.slice(0, 60)}${b.length > 60 ? '…' : ''}”`); }
    return out;
  }

  return { stripCites, legend, SUMMARY_PROMPT, balanceCheck, codesFor, buildTerms, mask, leftovers, unmask };
});
