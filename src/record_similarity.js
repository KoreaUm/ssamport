// 학생들 생기부 문장끼리 같거나 비슷한 부분을 찾는다. AI 없이 PC 안에서만 돈다.
// 띄어쓰기·문장부호를 뺀 글자를 견주어 (1) 같은 문장 (2) 거의 같은 문장 (3) 비슷한 문장 (4) 긴 표현이 겹치는 문장을 가려낸다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecordSimilarity = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GRAM = 3;
  const MIN_LEN = 8;    // 이보다 짧은 문장("성실함." 등)은 겹칠 수밖에 없어 견주지 않는다
  const NEAR = 0.8;     // 거의 같음
  const SIMILAR = 0.6;  // 비슷함
  const MIN_RUN = 18;   // 이만큼(띄어쓰기 뺀 글자) 연달아 같으면 긴 표현이 겹친 것
  const LEVELS = { same: '같은 문장', near: '거의 같음', similar: '비슷함', phrase: '긴 표현이 겹침' };
  const RANK = { same: 0, near: 1, similar: 2, phrase: 3 };

  // 문장과 원문 속 위치. 날짜(2026. 3. 1.)와 소수점에서는 끊지 않는다.
  function splitSentences(text) {
    const value = String(text || '');
    const out = [];
    const push = (from, to) => {
      const raw = value.slice(from, to);
      const lead = raw.length - raw.trimStart().length;
      const t = raw.trim();
      if (t) out.push({ text: t, start: from + lead, end: from + lead + t.length });
    };
    const re = /(?<=[^\d\s])[.!?]+(?=\s|$|[가-힣])|\n/g;
    let from = 0, m;
    while ((m = re.exec(value))) { push(from, m.index + m[0].length); from = m.index + m[0].length; }
    push(from, value.length);
    return out;
  }

  // 견줄 글자만 남기고, 각 글자가 원문 몇 번째였는지 함께 둔다(강조 표시에 쓴다).
  function normalize(text) {
    const chars = [], at = [];
    const value = String(text || '');
    for (let i = 0; i < value.length; i++) if (/[0-9A-Za-z가-힣]/.test(value[i])) { chars.push(value[i].toLowerCase()); at.push(i); }
    return { norm: chars.join(''), at };
  }
  function grams(norm) {
    const set = new Set();
    for (let i = 0; i + GRAM <= norm.length; i++) set.add(norm.slice(i, i + GRAM));
    return set;
  }
  function prepare(text) {
    const n = normalize(text);
    return { ...n, grams: grams(n.norm) };
  }
  // MIN_RUN 글자가 연달아 같은 곳이 있는가
  function sharesRun(a, b) {
    for (let i = 0; i + MIN_RUN <= a.length; i++) if (b.includes(a.slice(i, i + MIN_RUN))) return true;
    return false;
  }
  // 두 문장의 겹침. shared: 이미 세어 둔 공통 조각 수. 기준에 못 미치면 null.
  function compare(a, b, shared) {
    if (a.norm.length < MIN_LEN || b.norm.length < MIN_LEN) return null;
    if (a.norm === b.norm) return { level: 'same', score: 1 };
    if (shared == null) { shared = 0; a.grams.forEach(g => { if (b.grams.has(g)) shared++; }); }
    const score = 2 * shared / (a.grams.size + b.grams.size);
    if (score >= NEAR) return { level: 'near', score };
    if (score >= SIMILAR) return { level: 'similar', score };
    if (shared >= MIN_RUN - GRAM + 1 && sharesRun(a.norm, b.norm)) return { level: 'phrase', score };
    return null;
  }

  // docs: [{ key, studentId, text, ... }] → 문장 목록
  function sentencesOf(docs) {
    return (docs || []).flatMap(doc => splitSentences(doc.text).map(s => ({ ...s, doc, ...prepare(s.text) }))).filter(s => s.norm.length >= MIN_LEN);
  }

  // 서로 다른 학생의 문장 가운데 겹치는 것을 묶어 돌려준다.
  // 반환: { groups:[{ level, items:[{doc,text,start,end,level,score}] }], students:겹친 학생 수, sentences:견준 문장 수 }
  function findSimilar(docs) {
    const list = sentencesOf(docs);
    const links = list.map(() => new Map());
    // 조각 → 번호 → 그 조각이 들어 있는 문장들. 문장마다 앞선 문장과 함께 가진 조각 수를 센다.
    const gramId = new Map(), size = [], who = new Map();
    const owner = Int32Array.from(list, s => { const k = s.doc.studentId; if (!who.has(k)) who.set(k, who.size); return who.get(k); });
    const ids = list.map(s => Int32Array.from(s.grams, g => { let id = gramId.get(g); if (id == null) { id = size.length; gramId.set(g, id); size.push(0); } size[id]++; return id; }));
    const posts = size.map(n => (n > 1 ? new Int32Array(n) : null)); // 한 문장에만 있는 조각은 볼 필요가 없다
    const filled = new Int32Array(size.length), counts = new Uint16Array(list.length), touched = new Int32Array(list.length);
    list.forEach((s, i) => {
      let n = 0;
      for (const id of ids[i]) {
        const post = posts[id];
        if (!post) continue;
        const len = filled[id];
        for (let k = 0; k < len; k++) { const j = post[k]; if (counts[j]++ === 0) touched[n++] = j; }
        post[len] = i; filled[id]++;
      }
      for (let k = 0; k < n; k++) {
        const j = touched[k], shared = counts[j];
        counts[j] = 0;
        if (shared < GRAM || owner[j] === owner[i]) continue;
        const hit = compare(s, list[j], shared);
        if (hit) { links[i].set(j, hit); links[j].set(i, hit); }
      }
    });
    // 겹친 문장이 가장 많은 것을 기준 문장으로 삼아 차례로 묶는다(30명이 같은 문장을 써도 한 묶음).
    const students = new Set();
    links.forEach((l, i) => { if (l.size) students.add(list[i].doc.studentId); });
    const groups = [];
    const left = links.map(l => new Set(l.keys()));
    const order = left.map((_, i) => i).filter(i => left[i].size).sort((x, y) => links[y].size - links[x].size || x - y);
    for (const head of order) {
      if (!left[head].size) continue;
      const members = [...left[head]].sort((x, y) => RANK[links[head].get(x).level] - RANK[links[head].get(y).level] || links[head].get(y).score - links[head].get(x).score);
      const group = [head, ...members];
      const inGroup = new Set(group);
      group.forEach(x => left[x].forEach(y => { if (inGroup.has(y)) left[x].delete(y); }));
      const item = (i, hit) => ({ doc: list[i].doc, text: list[i].text, start: list[i].start, end: list[i].end, level: hit ? hit.level : '', score: hit ? hit.score : 1 });
      groups.push({ level: links[head].get(members[0]).level, items: [item(head), ...members.map(i => item(i, links[head].get(i)))] });
    }
    groups.sort((a, b) => RANK[a.level] - RANK[b.level] || b.items.length - a.items.length);
    return { groups, students: students.size, sentences: list.length };
  }

  // text에서 other와 겹치는 구간 [[시작,끝],...] (글자 5개 이상 이어진 것)
  function commonRanges(text, other) {
    const a = normalize(text), b = normalize(other).norm, N = 5;
    const hit = new Array(a.norm.length).fill(false);
    for (let i = 0; i + N <= a.norm.length; i++) if (b.includes(a.norm.slice(i, i + N))) for (let k = 0; k < N; k++) hit[i + k] = true;
    const out = [];
    for (let i = 0; i < hit.length; i++) {
      if (!hit[i]) continue;
      let j = i; while (j + 1 < hit.length && hit[j + 1]) j++;
      out.push([a.at[i], a.at[j] + 1]); i = j;
    }
    return out;
  }

  // 고쳐 쓴 글이 다른 학생 문장과 아직 겹치는지. sentences는 sentencesOf() 결과.
  function stillSimilar(text, studentId, sentences) {
    let worst = null;
    splitSentences(text).forEach(s => {
      const p = prepare(s.text);
      sentences.forEach(o => {
        if (o.doc.studentId === studentId) return;
        const hit = compare(p, o);
        if (hit && (!worst || RANK[hit.level] < RANK[worst.level])) worst = { ...hit, doc: o.doc, text: o.text };
      });
    });
    return worst;
  }

  return { LEVELS, splitSentences, findSimilar, commonRanges, sentencesOf, stillSimilar, compare: (a, b) => compare(prepare(a), prepare(b)) };
});
