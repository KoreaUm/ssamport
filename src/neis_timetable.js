// 나이스 시간표를 주 단위로 받아 학급·교사 시간표로 바꾼다. 메인 창과 위젯이 같이 쓴다.
(function () {
'use strict';
const CACHE_KEY = 'neis_week_cache';
const CONFIG_KEY = 'neis_teacher_config';
const FRESH_MS = 60 * 60 * 1000;
const CACHE_LIMIT = 24;
const KEEP_DATE_EDITS_DAYS = 60;

const parse = (raw, fallback) => { try { return JSON.parse(raw || '') || fallback; } catch (_) { return fallback; } };
const plain = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const normalizeClass = value => { const text = String(value == null ? '' : value).trim(); return /^\d+$/.test(text) ? String(Number(text)) : text; };
const dateKey = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

// 월~금 날짜. 토·일요일에는 지난 월요일이 든 주를 이번 주로 본다.
function weekDates(offset = 0, now = new Date()) {
  const dow = now.getDay();
  return [0, 1, 2, 3, 4].map(i =>
    dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (dow === 0 ? 6 : dow - 1) + offset * 7 + i)));
}

function weekLabel(offset) {
  return { '-1': '지난주', 0: '이번주', 1: '다음주' }[offset] || `${offset > 0 ? '+' : ''}${offset}주`;
}

// 엑셀을 올려 쓰던 선생님은 그대로 두고, 아직 아무것도 없을 때만 자동 방식을 기본으로 한다.
function sourceOf(settings) {
  if (['neis_auto', 'neis_excel', 'comcigan'].includes(settings.timetable_source)) return settings.timetable_source;
  const uploaded = parse(settings.class_timetable_json, []);
  return Array.isArray(uploaded) && uploaded.length ? 'neis_excel' : 'neis_auto';
}

function classCells(entries, dates, classNum) {
  const cells = new Map();
  for (const entry of entries) {
    const day = dates.indexOf(entry.date);
    if (day < 0 || normalizeClass(entry.classNum) !== normalizeClass(classNum)) continue;
    const key = `${day}_${entry.period}`;
    if (!cells.has(key)) cells.set(key, { day_of_week: day, period: entry.period, subjects: [] });
    if (!cells.get(key).subjects.includes(entry.subject)) cells.get(key).subjects.push(entry.subject);
  }
  return [...cells.values()].map(({ subjects, ...cell }) => ({ ...cell, subject: subjects.join(' / '), teacher: '' }));
}

function parseConfig(raw) {
  const value = plain(parse(raw, {}));
  return {
    enabled: value.enabled === true,
    lessons: (Array.isArray(value.lessons) ? value.lessons : []).filter(l => l && l.grade && l.classNum && l.subject),
    weekly: plain(value.weekly), dates: plain(value.dates)
  };
}

function lessonLabel(lesson) {
  const room = normalizeClass(lesson.classNum);
  return `${lesson.grade}${/^\d$/.test(room) ? '0' + room : room} ${lesson.subject}`;
}

// 직접 고친 칸이 먼저다. '그 날만'은 항상, '매주'는 나이스 내용이 고칠 때와 같을 때만 적용해
// 시간표가 바뀌어 들어온 수업을 가리지 않는다.
function teacherCells(config, entriesByGrade, dates) {
  const auto = new Map();
  for (const lesson of config.lessons) {
    for (const entry of entriesByGrade[lesson.grade] || []) {
      const day = dates.indexOf(entry.date);
      if (day < 0 || entry.subject !== lesson.subject || normalizeClass(entry.classNum) !== normalizeClass(lesson.classNum)) continue;
      const key = `${day}_${entry.period}`, label = lessonLabel(lesson);
      if (!auto.has(key)) auto.set(key, []);
      if (!auto.get(key).includes(label)) auto.get(key).push(label);
    }
  }
  const keys = new Set([...auto.keys(), ...Object.keys(config.weekly)]);
  dates.forEach((date, day) => Object.keys(config.dates).forEach(k => { if (k.startsWith(date + '_')) keys.add(`${day}_${k.split('_')[1]}`); }));
  const cells = [];
  for (const key of keys) {
    const [day, period] = key.split('_').map(Number);
    const autoText = (auto.get(key) || []).join(' / ');
    const once = config.dates[`${dates[day]}_${period}`], every = plain(config.weekly[key])[autoText];
    const edited = once !== undefined ? 'date' : every !== undefined ? 'weekly' : '';
    const subject = String(once !== undefined ? once : every !== undefined ? every : autoText);
    if (subject || edited) cells.push({ day_of_week: day, period, subject, auto: autoText, edited, teacher: '', room: '', is_my_class: true });
  }
  return cells.sort((a, b) => a.day_of_week - b.day_of_week || a.period - b.period);
}

// mode: 'none' | 'date' | 'weekly'. 한 칸의 직접 고친 내용을 바꾼 새 설정을 돌려준다.
function editCell(config, { date, day, period, auto, text, mode }, now = new Date()) {
  const next = JSON.parse(JSON.stringify(config));
  const slot = `${day}_${period}`;
  delete next.dates[`${date}_${period}`];
  if (mode !== 'date') {
    const weekly = plain(next.weekly[slot]);
    delete weekly[auto];
    if (mode === 'weekly') weekly[auto] = text;
    if (Object.keys(weekly).length) next.weekly[slot] = weekly; else delete next.weekly[slot];
  } else next.dates[`${date}_${period}`] = text;
  const oldest = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_DATE_EDITS_DAYS));
  for (const key of Object.keys(next.dates)) if (key.slice(0, 8) < oldest) delete next.dates[key];
  return next;
}

const url = () => window.__neisTimetableUrl || `https://asia-northeast3-${window.__firebaseConfig.projectId}.cloudfunctions.net/neisTimetable`;

async function requestGrade(payload) {
  const user = window.firebase && window.firebase.auth().currentUser;
  if (!user) throw new Error('로그인하면 나이스 시간표를 자동으로 불러올 수 있습니다.');
  const idToken = await user.getIdToken();
  let res;
  try {
    res = await fetch(url(), {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` }, body: JSON.stringify(payload)
    });
  } catch (_) {
    throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok !== true || !Array.isArray(body.entries)) throw new Error(body.message || '나이스 시간표를 불러오지 못했습니다.');
  return body.entries;
}

// 받아 온 자료는 클라우드에 올릴 필요가 없어 nativeApi로 이 컴퓨터에만 저장한다.
const readCache = async () => plain(parse(await window.nativeApi.getSetting(CACHE_KEY, '{}'), {}));
let cacheQueue = Promise.resolve();
function writeCache(key, value) {
  cacheQueue = cacheQueue.catch(() => {}).then(async () => {
    const cache = { ...await readCache(), [key]: value };
    const kept = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_LIMIT);
    await window.nativeApi.setSetting(CACHE_KEY, JSON.stringify(Object.fromEntries(kept)));
  });
  return cacheQueue;
}

const inFlight = new Map();
async function loadGrade(settings, grade, dates, { cacheOnly = false, force = false } = {}) {
  const eduCode = String(settings.edu_office_code || '').trim(), schoolCode = String(settings.school_code || '').trim();
  if (!eduCode || !schoolCode) throw new Error('설정에서 학교를 먼저 선택해 주세요.');
  const key = [eduCode, schoolCode, grade, dates[0]].join('|');
  const saved = (await readCache())[key];
  if (cacheOnly || (saved && !force && Date.now() - saved.at < FRESH_MS)) return { entries: saved ? saved.entries : [], at: saved ? saved.at : 0 };
  if (!inFlight.has(key)) {
    inFlight.set(key, requestGrade({ eduCode, schoolCode, grade: String(grade), from: dates[0] })
      .then(async entries => { const value = { at: Date.now(), entries }; await writeCache(key, value); return value; })
      .finally(() => inFlight.delete(key)));
  }
  try {
    return await inFlight.get(key);
  } catch (error) {
    if (saved) return { ...saved, warning: error.message }; // 연결이 안 되면 마지막으로 받은 내용을 보여준다
    throw error;
  }
}

async function classWeek(offset = 0, options) {
  const settings = await window.nativeApi.getAllSettings(), dates = weekDates(offset);
  const grade = normalizeClass(settings.class_year), classNum = normalizeClass(settings.class_num);
  if (!grade || !classNum) throw new Error('설정에서 담임 학년과 반을 먼저 저장해 주세요.');
  const loaded = await loadGrade(settings, grade, dates, options);
  return { dates, cells: classCells(loaded.entries, dates, classNum), at: loaded.at, warning: loaded.warning || '' };
}

const getConfig = async () => parseConfig(await window.nativeApi.getSetting(CONFIG_KEY, '{}'));
const saveConfig = config => window.api.setSetting(CONFIG_KEY, JSON.stringify(config));

// 자동 시간표를 쓰지 않으면 null
async function teacherWeek(offset = 0, options) {
  const config = await getConfig();
  if (!config.enabled) return null;
  const settings = await window.nativeApi.getAllSettings(), dates = weekDates(offset), byGrade = {};
  const grades = [...new Set(config.lessons.map(l => String(l.grade)))];
  const loaded = await Promise.all(grades.map(grade => loadGrade(settings, grade, dates, options)
    .catch(error => ({ entries: [], at: 0, warning: error.message })))); // 못 받아도 직접 고친 칸은 보여준다
  grades.forEach((grade, i) => { byGrade[grade] = loaded[i].entries; });
  const warning = (loaded.find(l => l.warning) || {}).warning || '';
  return { dates, config, cells: teacherCells(config, byGrade, dates), warning, hasData: loaded.some(l => l.entries.length) };
}

// 담당 수업을 고를 때 쓸 과목과 반. 시험·방학 주에도 고를 수 있게 최근 4주를 모은다.
async function gradeSubjects(grade) {
  const settings = await window.nativeApi.getAllSettings();
  const weeks = await Promise.all([0, -1, -2, -3].map(offset => loadGrade(settings, grade, weekDates(offset))));
  const subjects = new Map();
  for (const { entries } of weeks) for (const { subject, classNum } of entries) {
    if (!subjects.has(subject)) subjects.set(subject, new Set());
    subjects.get(subject).add(normalizeClass(classNum));
  }
  const compare = (a, b) => a.localeCompare(b, 'ko', { numeric: true });
  return [...subjects].map(([subject, classes]) => ({ subject, classes: [...classes].sort(compare) })).sort((a, b) => compare(a.subject, b.subject));
}

const lib = { weekDates, weekLabel, sourceOf, classCells, parseConfig, lessonLabel, teacherCells, editCell, classWeek, teacherWeek, gradeSubjects, getConfig, saveConfig };
if (typeof window !== 'undefined') window.neisTimetable = lib;
if (typeof module !== 'undefined' && module.exports) module.exports = lib;
})();
