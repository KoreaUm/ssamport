// 클라우드 AI로 나가는 글에서 학생 이름·학번·반번호를 가리고, 보내기 직전에 남은 것이 없는지 다시 본다.
// 메인 프로세스에서만 쓴다. 누가 어떤 가명인지(매핑)는 이 PC 메모리에만 있고 외부로 나가지 않는다.
'use strict';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 이름 글자 사이에 띄어쓰기가 들어가도 찾는다(예: 김 민 수).
const spaced = s => [...String(s)].map(escRe).join('\\s?');

function pseudonymLabel(index) {
  let n = index;
  let suffix = '';
  do {
    suffix = LETTERS[n % 26] + suffix;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `학생${suffix}`;
}

const cleanName = v => String(v || '').replace(/\s+/g, '').trim();
const cleanId = v => String(v || '').replace(/[\s-]/g, '').trim();

// 학생 명단(현재 학생 + 취업 데이터의 학생·졸업생)에서 가릴 말을 모은다.
// 같은 이름은 같은 가명을 쓴다.
function buildRoster({ students = [], careers = [] } = {}) {
  const people = [];
  const byName = new Map();
  const ids = new Set();
  const others = [];
  const addPerson = name => {
    const n = cleanName(name);
    if (n.length < 2) return null;
    if (!byName.has(n)) {
      const p = { name: n, pseudo: pseudonymLabel(people.length) };
      people.push(p);
      byName.set(n, p);
    }
    return byName.get(n);
  };
  (students || []).forEach(s => {
    if (!s) return;
    const p = addPerson(s.name);
    const tag = p ? p.pseudo : '학생';
    [['phone', '연락처'], ['parent_phone', '보호자연락처'], ['address', '주소'], ['birth_date', '생년월일']].forEach(([k, label]) => {
      const v = String(s[k] || '').trim();
      if (v.length >= (k === 'address' ? 4 : 6)) others.push({ text: v, to: `${tag}-${label}` });
    });
    ['school_number', 'schoolNumber', 'student_id'].forEach(k => { const id = cleanId(s[k]); if (id.length >= 3) ids.add(id); });
  });
  (careers || []).forEach(c => {
    if (!c) return;
    addPerson(c.name);
    const id = cleanId(c.schoolNumber || c.school_number);
    if (id.length >= 3) ids.add(id);
  });
  return { people, ids: [...ids], others };
}

// 학번·반번호 형태. 학생 문맥이 아니어도 늘 가린다.
const ALWAYS = [
  { re: /\d\s?학년\s?\d{1,2}\s?반\s?\d{1,2}\s?번/g, to: '[학년반번호]' },
  { re: /\d{1,2}\s?반\s?\d{1,2}\s?번/g, to: '[반번호]' },
  { re: /학\s?번\s*[:：]?\s*\d{3,10}/g, to: '학번 [학번]' },
  { re: /(?<!\d)\d\s?-\s?\d{1,2}\s?-\s?\d{1,2}\s?번/g, to: '[학년반번호]' }
];
// 학생 기록 문맥에서만 추가로 가리는 것(숫자가 많은 공문 등에는 쓰지 않는다).
const STUDENT_CONTEXT = [
  { re: /01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/g, to: '[전화번호]' },
  { re: /0\d{1,2}[\s.-]\d{3,4}[\s.-]\d{4}/g, to: '[전화번호]' },
  { re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, to: '[이메일]' },
  { re: /\d{6}\s?-\s?[1-4]\d{6}/g, to: '[주민번호]' },
  // 다섯 자리 학번(예: 30105). 금액·연도·단위가 붙은 숫자는 건너뛴다.
  { re: /(?<![\d,.])[1-6]\d{4}(?![\d,.]|\s?(?:원|명|개|건|회|점|년|%|㎞|km|m\b))/g, to: '[학번]' },
  { re: /\(\s*\d{1,3}\s?번\s*\)/g, to: '' },
  { re: /(?<![\d])\d{1,3}\s?번(?=\s?(?:학생|\[|학생[A-Z]))/g, to: '' }
];

// 이름을 가릴 말 목록으로. 긴 것부터 바꾸어 "김민"이 "김민준"보다 먼저 바뀌지 않게 한다.
function nameTerms(roster, { given }) {
  const terms = [];
  (roster.people || []).forEach(p => {
    terms.push({ text: p.name, to: p.pseudo, spaced: true });
    if (given && /^[가-힣]+$/.test(p.name)) {
      if (p.name.length === 3) terms.push({ text: p.name.slice(1), to: p.pseudo, spaced: false });
      if (p.name.length === 4) terms.push({ text: p.name.slice(2), to: p.pseudo, spaced: false });
    }
  });
  return terms.sort((a, b) => b.text.length - a.text.length);
}

function applyTerms(value, terms) {
  let out = value;
  terms.forEach(t => {
    out = out.replace(new RegExp(t.spaced ? spaced(t.text) : escRe(t.text), 'g'), t.to);
  });
  return out;
}

function maskIds(value, roster) {
  let out = value;
  (roster.ids || []).slice().sort((a, b) => b.length - a.length).forEach(id => {
    out = out.replace(new RegExp(`(?<!\\d)${[...id].map(escRe).join('[\\s-]?')}(?!\\d)`, 'g'), '[학번]');
  });
  ALWAYS.forEach(r => { out = out.replace(r.re, r.to); });
  return out;
}

// 학생 기록(상담·관찰·생기부 등)을 보낼 때: 성명·부르는 이름·연락처·학번·반번호를 모두 가명/표시로 바꾼다.
function maskStudentText(text, roster) {
  let out = String(text || '');
  (roster.others || []).slice().sort((a, b) => b.text.length - a.text.length).forEach(o => { out = out.split(o.text).join(o.to); });
  out = applyTerms(out, nameTerms(roster, { given: true }));
  out = maskIds(out, roster);
  STUDENT_CONTEXT.forEach(r => { out = out.replace(r.re, r.to); });
  return out.replace(/[ \t]{2,}/g, ' ');
}

// 모든 클라우드 호출에 거는 마지막 관문용: 성명(띄어 쓴 것 포함)과 학번·반번호만 가린다.
// 부르는 이름(두 글자)은 '지원', '하늘' 같은 일반 낱말과 겹치므로 여기서는 가리지 않는다.
function maskForAnyCloud(text, roster, codeOf) {
  let out = String(text || '');
  const terms = (roster.people || []).map(p => ({ text: p.name, to: codeOf(p), spaced: true }))
    .sort((a, b) => b.text.length - a.text.length);
  out = applyTerms(out, terms);
  return maskIds(out, roster);
}

// 가린 뒤에도 성명·학번·반번호가 남아 있는지 본다. 남은 원문 조각 목록을 돌려준다.
function findLeftovers(text, roster) {
  const value = String(text || '');
  const found = new Set();
  (roster.people || []).forEach(p => {
    const m = value.match(new RegExp(spaced(p.name)));
    if (m) found.add(m[0]);
  });
  (roster.ids || []).forEach(id => {
    const m = value.match(new RegExp(`(?<!\\d)${[...id].map(escRe).join('[\\s-]?')}(?!\\d)`));
    if (m) found.add(m[0]);
  });
  ALWAYS.forEach(r => {
    const m = value.match(new RegExp(r.re.source));
    if (m) found.add(m[0]);
  });
  return [...found];
}

// 가명 → 실제 이름 복원. "학생AA"가 "학생A"보다 먼저 바뀌도록 긴 것부터.
function restore(text, pairs) {
  let out = String(text || '');
  (pairs || []).slice().sort((a, b) => b.from.length - a.from.length).forEach(({ from, to }) => {
    if (from && to) out = out.split(from).join(to);
  });
  return out;
}

module.exports = { buildRoster, maskStudentText, maskForAnyCloud, findLeftovers, restore, pseudonymLabel };
