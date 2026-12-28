// 나이스 시간표 조회. 인증키가 앱에 들어가지 않도록 서버에서만 나이스를 부른다.
const SERVICES = { 초등학교: 'elsTimetable', 중학교: 'misTimetable', 고등학교: 'hisTimetable', 특수학교: 'spsTimetable' };
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const CACHE_MS = 30 * 60 * 1000;
const CACHE_LIMIT = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

class NeisError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

function createTimetableApi({ getKey, fetchJson, now = Date.now }) {
  const kinds = new Map();
  const cache = new Map();

  async function request(service, params) {
    const query = new URLSearchParams({ KEY: getKey(), Type: 'json', ...params });
    let json;
    try {
      json = await fetchJson(`https://open.neis.go.kr/hub/${service}?${query}`);
    } catch (_) { // 오류 내용에 인증키가 든 주소가 있을 수 있어 그대로 전달하지 않는다
      throw new NeisError('unavailable', '나이스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503);
    }
    if (json && json[service]) {
      const [head, body] = json[service];
      return { total: Number(head.head[0].list_total_count) || 0, rows: (body && body.row) || [] };
    }
    const code = String((json && json.RESULT && json.RESULT.CODE) || '');
    if (code === 'INFO-200') return { total: 0, rows: [] };
    console.error('neisTimetable', service, code || 'unexpected response');
    throw new NeisError('unavailable', '나이스에서 시간표를 받지 못했습니다. 잠시 후 다시 시도해 주세요.', 503);
  }

  async function serviceFor(edu, school) {
    const id = `${edu}|${school}`;
    if (!kinds.has(id)) {
      const { rows } = await request('schoolInfo', { pIndex: 1, pSize: 1, ATPT_OFCDC_SC_CODE: edu, SD_SCHUL_CODE: school });
      if (!rows.length) throw new NeisError('not-found', '학교를 찾지 못했습니다. 설정에서 학교를 다시 선택해 주세요.', 404);
      const kind = String(rows[0].SCHUL_KND_SC_NM || '');
      const service = SERVICES[kind];
      if (!service) throw new NeisError('unsupported', '이 학교 종류는 나이스에서 시간표를 제공하지 않습니다.');
      kinds.set(id, service);
    }
    return kinds.get(id);
  }

  return async function getTimetable(body) {
    const edu = String(body.eduCode || ''), school = String(body.schoolCode || '');
    const grade = String(body.grade || ''), from = String(body.from || '');
    const start = /^\d{8}$/.test(from) ? Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8)) : NaN;
    if (!/^[A-Z]\d{2}$/.test(edu) || !/^\d{7}$/.test(school) || !/^[1-6]$/.test(grade)
      || !(Math.abs(start - now()) < 200 * DAY_MS)) {
      throw new NeisError('invalid-argument', '학교, 학년 또는 날짜가 올바르지 않습니다. 설정을 확인해 주세요.');
    }
    const id = [edu, school, grade, from].join('|');
    const hit = cache.get(id);
    if (hit && now() - hit.at < CACHE_MS) return { entries: hit.entries };

    const service = await serviceFor(edu, school);
    const to = new Date(start + 4 * DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
    const rows = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await request(service, {
        pIndex: page, pSize: PAGE_SIZE, ATPT_OFCDC_SC_CODE: edu, SD_SCHUL_CODE: school,
        GRADE: grade, TI_FROM_YMD: from, TI_TO_YMD: to
      });
      rows.push(...result.rows);
      if (!result.rows.length || rows.length >= result.total) break;
    }
    const seen = new Set(), entries = [];
    for (const row of rows) {
      const entry = {
        date: String(row.ALL_TI_YMD || ''), classNum: String(row.CLASS_NM || '').trim(),
        period: Number(row.PERIO), subject: String(row.ITRT_CNTNT || '').replace(/\s+/g, ' ').trim()
      };
      const key = Object.values(entry).join('|');
      if (!entry.subject || !entry.classNum || !Number.isInteger(entry.period) || entry.period < 1 || seen.has(key)) continue;
      seen.add(key);
      entries.push(entry);
    }
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(id, { at: now(), entries });
    return { entries };
  };
}

module.exports = { createTimetableApi, NeisError };
