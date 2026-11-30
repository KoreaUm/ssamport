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

  // 관련 학생마다 기호를 정한다. 같은 학생은 항상 같은 기호가 되도록 명단 순서를 따른다.
  function codesFor(students) {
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
    const map = {}; codesFor(students).forEach(({ code, name }) => { map[code] = name; });
    // 학교·직접 추가한 가릴 말도 원래 말로 되돌린다(같은 기호면 먼저 나온 긴 말을 쓴다).
    (terms || []).filter(t => t.kind !== 'given').forEach(t => { if (!map[t.code] || map[t.code].length < t.text.length) map[t.code] = t.text; });
    return String(text || '').replace(/\[?(피해관련[A-Z]|가해관련\d+|쌍방관련\d+|목격학생\d+|관련학생\d+)\]?|\[(학교\d+|가린말\d+)\]/g, (m, a, b) => map[a || b] || m);
  }

  return { codesFor, buildTerms, mask, leftovers, unmask };
});
