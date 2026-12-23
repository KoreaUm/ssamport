// 생기부 문장을 엑셀(.xlsx)로. 학급마다 시트를 하나씩 만든다. 파일은 이 PC에만 저장된다.
'use strict';

const XLSX = require('xlsx');

const COLUMNS = [
  { key: 'class_group', title: '학급', width: 13 },
  { key: 'number', title: '번호', width: 6 },
  { key: 'name', title: '이름', width: 10 },
  { key: 'subject', title: '과목', width: 12 },
  { key: 'text', title: '세부능력 및 특기사항', width: 90 },
  { key: 'bytes', title: 'Byte', width: 8 },
  { key: 'chars', title: '글자수', width: 8 },
  { key: 'state', title: '교사 확인', width: 12 },
  { key: 'check', title: '기재요령 점검', width: 30 },
  { key: 'savedAt', title: '저장 시각', width: 13 }
];
const NUMERIC = new Set(['number', 'bytes', 'chars']);

function cellValue(key, value) {
  if (value == null || value === '') return '';
  if (NUMERIC.has(key) && Number.isFinite(Number(value))) return Number(value);
  // 엑셀 한 칸 한도(32,767자)와 XML에 넣을 수 없는 제어 문자
  return String(value).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, 32767);
}

// 시트 이름: 31자 이하, []:*?/\ 금지, 앞뒤 작은따옴표 금지, 대소문자 무시하고 겹치면 안 된다.
function sheetName(name, used) {
  const base = String(name || '').replace(/[\[\]:*?/\\\x00-\x1f]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || '학급 미지정';
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 31 - ` (${i})`.length)} (${i})`;
  used.add(out.toLowerCase());
  return out;
}

// 줄바꿈된 문장이 다 보이게 어림잡은 행 높이(엑셀 최대 409pt).
function rowHeight(row) {
  const lines = COLUMNS.reduce((max, c) => {
    const n = String(row[c.key] == null ? '' : row[c.key]).split('\n')
      .reduce((sum, line) => sum + Math.max(1, Math.ceil([...line].reduce((w, ch) => w + (ch.codePointAt(0) > 0x7f ? 2 : 1), 0) / (c.width - 1))), 0);
    return Math.max(max, n);
  }, 1);
  return Math.min(409, lines * 17 + 5);
}

// 무료판 xlsx는 서식을 쓰지 못하므로 만들어진 파일에 줄바꿈·제목 굵게·틀 고정을 직접 넣는다.
function addStyles(buffer) {
  const zip = XLSX.CFB.read(buffer, { type: 'buffer' });
  const edit = (entry, fn) => { entry.content = Buffer.from(fn(Buffer.from(entry.content).toString('utf8')), 'utf8'); entry.size = entry.content.length; };
  edit(XLSX.CFB.find(zip, '/xl/styles.xml'), xml => xml
    .replace(/<fonts count="1">([\s\S]*?)<\/fonts>/, '<fonts count="2">$1<font><b/><sz val="12"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>')
    .replace(/<cellXfs count="1">([\s\S]*?)<\/cellXfs>/, '<cellXfs count="3">$1'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
      + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>'));
  zip.FullPaths.forEach((p, i) => {
    if (!/\/xl\/worksheets\/sheet\d+\.xml$/.test(p)) return;
    edit(zip.FileIndex[i], xml => xml
      .replace(/<c r="([A-Z]+)(\d+)"/g, (_, col, row) => `<c r="${col}${row}" s="${row === '1' ? 2 : 1}"`)
      .replace(/<sheetView workbookViewId="0"\/>/, '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'));
  });
  return Buffer.from(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip', compression: true }));
}

// rows: [{class_group, number, name, subject, text, bytes, chars, state, check, savedAt}]
// titles: 영역에 맞춘 제목(예: { subject: '동아리', text: '동아리활동 특기사항' })
function buildWorkbook(rows, titles = {}) {
  const groups = new Map();
  (rows || []).forEach(r => {
    const g = String(r.class_group || '').trim();
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  });
  if (!groups.size) throw new Error('내보낼 학생이 없습니다.');
  const wb = XLSX.utils.book_new();
  const used = new Set();
  [...groups.keys()].sort((a, b) => (!a - !b) || a.localeCompare(b, 'ko', { numeric: true })).forEach(g => {
    const list = groups.get(g);
    const ws = XLSX.utils.aoa_to_sheet([COLUMNS.map(c => String(titles[c.key] || c.title)), ...list.map(r => COLUMNS.map(c => cellValue(c.key, r[c.key])))]);
    ws['!cols'] = COLUMNS.map(c => ({ wch: c.width }));
    ws['!rows'] = [{ hpt: 22 }, ...list.map(r => ({ hpt: rowHeight(r) }))];
    ws['!autofilter'] = { ref: ws['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws, sheetName(g, used));
  });
  return addStyles(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', bookSST: true }));
}

function fileName(parts) {
  const s = (parts || []).map(p => String(p || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join('_');
  return (s.slice(0, 100).replace(/[. ]+$/, '') || '생기부') + '.xlsx';
}

module.exports = { COLUMNS, buildWorkbook, fileName, sheetName };
