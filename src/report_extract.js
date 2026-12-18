// 학생 보고서 파일에서 글을 뽑아낸다(메인 프로세스 전용). 원본 파일은 저장하지 않는다.
// 지원: PDF(글자가 들어 있는 것), 워드(.docx), 한글(.hwpx), 텍스트(.txt/.md), 사진(OCR).
'use strict';
const fs = require('fs');
const path = require('path');

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff'];
const TEXT_EXT = ['txt', 'md', 'text'];
const MAX_BYTES = 25 * 1024 * 1024;

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

// 문단 끝 태그를 줄바꿈으로 바꾸고 나머지 태그를 걷어 낸다.
function xmlToText(xml, paragraphTag) {
  return decodeEntities(String(xml || '')
    .replace(new RegExp(`</${paragraphTag}>`, 'g'), '\n')
    .replace(/<(?:w:tab|hp:tab)\b[^>]*\/?>/g, '\t')
    .replace(/<(?:w:br|hp:lineBreak)\b[^>]*\/?>/g, '\n')
    .replace(/<[^>]+>/g, ''));
}

function tidy(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function unzip(buffer) {
  const yauzl = require('yauzl');
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      const files = {};
      zip.readEntry();
      zip.on('entry', entry => {
        if (/\/$/.test(entry.fileName) || !/\.xml$/i.test(entry.fileName)) { zip.readEntry(); return; }
        zip.openReadStream(entry, (e2, stream) => {
          if (e2) return reject(e2);
          const chunks = [];
          stream.on('data', c => chunks.push(c));
          stream.on('end', () => { files[entry.fileName] = Buffer.concat(chunks).toString('utf8'); zip.readEntry(); });
        });
      });
      zip.on('end', () => resolve(files));
      zip.on('error', reject);
    });
  });
}

async function docxText(buffer) {
  const files = await unzip(buffer);
  return xmlToText(files['word/document.xml'] || '', 'w:p');
}

async function hwpxText(buffer) {
  const files = await unzip(buffer);
  const sections = Object.keys(files).filter(n => /^Contents\/section\d+\.xml$/i.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  return sections.map(n => xmlToText(files[n], 'hp:p')).join('\n');
}

// UTF-8로 읽어 깨지면(대체 문자가 섞이면) 옛 한글 인코딩(CP949)으로 다시 읽는다.
function plainText(buffer) {
  const utf8 = buffer.toString('utf8').replace(/^﻿/, '');
  if (!utf8.includes('�')) return utf8;
  try { return require('iconv-lite').decode(buffer, 'cp949'); } catch { return utf8; }
}

// options.ocr(buffer) → Promise<string> : 사진 글자 인식(메인에서 넣어 준다)
// options.pdf(buffer) → Promise<string> : PDF 글자 추출(메인에서 넣어 준다)
async function extractReportText(filePath, options = {}) {
  const p = String(filePath || '');
  if (!p) return { error: '파일 경로가 없습니다.' };
  const name = path.basename(p).normalize('NFC');
  const ext = path.extname(p).toLowerCase().replace('.', '');
  const stat = fs.statSync(p);
  if (stat.size > MAX_BYTES) return { error: `${name}: 파일이 너무 큽니다 (25MB 이하만 가능).` };
  const buffer = fs.readFileSync(p);
  let text = '';
  let sourceType = 'file';
  if (ext === 'pdf') {
    sourceType = 'pdf';
    text = await options.pdf(buffer);
    if (!tidy(text)) return { error: `${name}: 글자를 읽을 수 없는 PDF입니다(스캔 PDF일 수 있습니다). 사진(이미지) 파일로 저장해 올리면 글자 인식으로 읽습니다.` };
  } else if (ext === 'docx') {
    sourceType = 'docx'; text = await docxText(buffer);
  } else if (ext === 'hwpx') {
    sourceType = 'hwpx'; text = await hwpxText(buffer);
  } else if (ext === 'hwp') {
    return { error: `${name}: 한글(.hwp) 파일은 바로 읽을 수 없습니다. 한글에서 PDF나 .hwpx로 저장해 올려 주세요.` };
  } else if (TEXT_EXT.includes(ext)) {
    sourceType = 'text'; text = plainText(buffer);
  } else if (IMAGE_EXT.includes(ext)) {
    sourceType = 'image'; text = await options.ocr(buffer);
  } else {
    return { error: `${name}: 지원하지 않는 형식입니다 (PDF, 워드 .docx, 한글 .hwpx, .txt, 사진만 가능).` };
  }
  text = tidy(text);
  if (!text) return { error: `${name}: 파일에서 읽을 수 있는 글이 없습니다.` };
  return { ok: true, name, ext, sourceType, text };
}

// 파일 이름에서 학생을 찾는다. "5번_김민준.pdf", "20305 김민준 보고서.hwpx", "김민준.jpg" 등.
// 이름이 맞으면 그 학생, 이름이 같은 학생이 둘 이상이면 번호로 가린다. 못 찾으면 null.
function matchStudentByFileName(fileName, students) {
  // macOS는 한글 파일 이름을 자모로 풀어(NFD) 주므로 합쳐서(NFC) 비교한다.
  const base = path.basename(String(fileName || '')).normalize('NFC').replace(/\.[^.]+$/, '');
  const compact = base.replace(/\s+/g, '');
  const list = (students || []).filter(s => s && String(s.name || '').trim());
  const byName = list.filter(s => compact.includes(String(s.name).normalize('NFC').replace(/\s+/g, '')));
  const nums = (base.match(/\d+/g) || []).map(n => parseInt(n.slice(-2), 10));
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) return byName.find(s => nums.includes(Number(s.number))) || null;
  // 이름이 없으면 "5번"처럼 번호가 분명할 때만(같은 번호 학생이 하나일 때)
  const explicit = base.match(/(\d{1,2})\s?번/);
  if (explicit) {
    const hit = list.filter(s => Number(s.number) === parseInt(explicit[1], 10));
    if (hit.length === 1) return hit[0];
  }
  return null;
}

module.exports = { extractReportText, matchStudentByFileName, xmlToText, tidy, IMAGE_EXT };
