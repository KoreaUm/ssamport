const https = require('https');

// 앱 안에서는 크롬(Electron net)으로 요청해 학교 망의 보안 인증서·프록시를 따른다.
// Electron 밖(테스트 등)에서 불릴 때만 Node https를 쓴다.
let electronNet = null;
try { electronNet = require('electron').net || null; } catch (_) {}

function fetchJsonWithNode(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch(e) { resolve(null); }
      });
    }).on('error', reject);
  });
}

async function fetchJson(url) {
  if (!electronNet || typeof electronNet.fetch !== 'function') return fetchJsonWithNode(url);
  const res = await electronNet.fetch(url, { signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  try { return JSON.parse(text); } catch (_) { return null; }
}

async function getMeal(eduCode, schoolCode, date) {
  const url = `https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&pIndex=1&pSize=10&ATPT_OFCDC_SC_CODE=${eduCode}&SD_SCHUL_CODE=${schoolCode}&MLSV_YMD=${date}`;
  const json = await fetchJson(url);
  if (!json?.mealServiceDietInfo) return {};
  const rows = json.mealServiceDietInfo[1]?.row || [];
  const result = {};
  for (const row of rows) {
    const type = row.MMEAL_SC_NM;
    const menu = (row.DDISH_NM || '').split('<br/>').map(s => s.replace(/\([^)]*\)/g,'').trim()).filter(Boolean);
    result[type] = { menu, cal: row.CAL_INFO || '' };
  }
  return result;
}

async function getCalendar(eduCode, schoolCode, yearMonth) {
  const url = `https://open.neis.go.kr/hub/SchoolSchedule?Type=json&pIndex=1&pSize=100&ATPT_OFCDC_SC_CODE=${eduCode}&SD_SCHUL_CODE=${schoolCode}&AA_YMD=${yearMonth}`;
  const json = await fetchJson(url);
  if (!json?.SchoolSchedule) return [];
  const rows = json.SchoolSchedule[1]?.row || [];
  return rows.map(r => ({
    date: r.AA_YMD,
    name: r.EVENT_NM,
    is_holiday: r.ONE_GRADE_EVENT_YN === '1'
  }));
}

// 교육청 코드. 지역 이름을 앞에 붙여 검색하면(예: 대전 중앙초) 그 지역에서만 찾는다.
const OFFICES = { 서울: 'B10', 부산: 'C10', 대구: 'D10', 인천: 'E10', 광주: 'F10', 대전: 'G10', 울산: 'H10', 세종: 'I10', 경기: 'J10', 강원: 'K10', 충북: 'M10', 충남: 'N10', 전북: 'P10', 전남: 'Q10', 경북: 'R10', 경남: 'S10', 제주: 'T10' };
// 나이스에는 정식 이름만 있어 줄임말을 풀어서도 찾는다.
const SHORT = { 여고: '여자고등학교', 여중: '여자중학교', 여상: '여자상업고등학교', 공고: '공업고등학교', 상고: '상업고등학교', 농고: '농업고등학교', 과고: '과학고등학교', 외고: '외국어고등학교', 예고: '예술고등학교', 체고: '체육고등학교', 초: '초등학교', 중: '중학교', 고: '고등학교' };

async function searchSchools(keyword, fetcher = fetchJson) {
  const words = String(keyword || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const office = words.length > 1 ? OFFICES[words[0]] : '';
  const typed = (office ? words.slice(1) : words).join('');
  const names = [...Object.keys(SHORT).filter(end => typed.length > end.length && typed.endsWith(end)).map(end => typed.slice(0, -end.length) + SHORT[end]), typed];
  if (words.length > 1) names.push(words.join(' '));
  const ask = async (name, code) => {
    const json = await fetcher(`https://open.neis.go.kr/hub/schoolInfo?Type=json&pIndex=1&pSize=30&SCHUL_NM=${encodeURIComponent(name)}${code ? `&ATPT_OFCDC_SC_CODE=${code}` : ''}`);
    const rows = json?.schoolInfo?.[1]?.row || [];
    return { rows, more: Number(json?.schoolInfo?.[0]?.head?.[0]?.list_total_count) > rows.length };
  };
  const found = await Promise.all(names.map(async name => {
    const first = await ask(name, office);
    // 인증키 없이는 한 번에 다섯 곳까지만 알려 주므로, 더 있으면 교육청별로 나눠 다시 묻는다.
    if (!first.more || office) return first.rows;
    const parts = await Promise.all(Object.values(OFFICES).map(code => ask(name, code).catch(() => ({ rows: [] }))));
    return [...first.rows, ...parts.flatMap(part => part.rows)];
  }));
  // '경기 여자고등학교'처럼 학교 이름을 띄어 쓴 경우도 있어 붙인 이름으로도 찾는다.
  if (office) found.unshift((await ask(words.join(''), '').catch(() => ({ rows: [] }))).rows);
  const schools = new Map();
  for (const row of found.flat()) schools.set(`${row.ATPT_OFCDC_SC_CODE}|${row.SD_SCHUL_CODE}`, row);
  // 적은 이름과 똑같은 학교, 그 이름으로 시작하는 학교 순서로 보여 준다.
  const rank = row => (names.includes(row.SCHUL_NM) || row.SCHUL_NM === words.join('') ? 0 : names.some(name => row.SCHUL_NM.startsWith(name)) ? 1 : 2);
  return [...schools.values()].sort((a, b) => rank(a) - rank(b)).map((row) => ({
    eduCode: row.ATPT_OFCDC_SC_CODE,
    schoolCode: row.SD_SCHUL_CODE,
    schoolName: row.SCHUL_NM,
    officeName: row.ATPT_OFCDC_SC_NM,
    schoolType: row.SCHUL_KND_SC_NM || '',
    address: row.ORG_RDNMA || row.ORG_RDNDA || '',
    phone: row.ORG_TELNO || '',
  }));
}

async function getWeather(region) {
  // wttr.in API (무료, 키 불필요)
  const encoded = encodeURIComponent(region);
  const url = `https://wttr.in/${encoded}?format=j1`;
  try {
    const json = await fetchJson(url);
    if (!json?.current_condition?.[0]) return { error: '날씨 정보 없음' };
    const c = json.current_condition[0];
    const code = parseInt(c.weatherCode);
    const emoji = weatherEmoji(code);
    const result = {
      temp: c.temp_C,
      feels: c.FeelsLikeC,
      humidity: c.humidity,
      desc: c.weatherDesc?.[0]?.value || '',
      emoji
    };
    // 미세먼지: wttr.in의 위경도로 Open-Meteo 대기질 API 조회 (무료, 키 불필요)
    try {
      const area = json.nearest_area?.[0];
      const lat = area?.latitude, lon = area?.longitude;
      if (lat != null && lon != null) {
        const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm10,pm2_5`;
        const aq = await fetchJson(aqUrl);
        if (aq?.current) {
          if (aq.current.pm10 != null) result.pm10 = Math.round(aq.current.pm10);
          if (aq.current.pm2_5 != null) result.pm25 = Math.round(aq.current.pm2_5);
        }
      }
    } catch(_) { /* 대기질 실패는 무시 (온도는 그대로 표시) */ }
    return result;
  } catch(e) {
    return { error: e.message };
  }
}

function weatherEmoji(code) {
  if (code === 113) return '☀️';
  if ([116,119].includes(code)) return '⛅';
  if ([122,143].includes(code)) return '☁️';
  if ([176,185,200,227,230,248,260,263,266,281,284,293,296,299,302,305,308,311,314,317,320,323,326,329,332,335,338,350,353,356,359,362,365,368,371,374,377,386,389,392,395].includes(code)) {
    if (code >= 227 || code === 185 || code === 284) return '🌨️';
    if (code >= 386) return '⛈️';
    return '🌧️';
  }
  return '🌤️';
}

module.exports = { getMeal, getCalendar, getWeather, searchSchools };
