// 「2026학년도 학교생활기록부 기재요령(고등학교)」 기준 서술형 항목 점검 규칙.
// AI 없이 PC 안에서만 돈다. 화면(pages/record_check.js)과 테스트가 같은 규칙을 쓴다.
// 쪽수는 기재요령 PDF 쪽 번호. 규칙은 "기재 불가(error)"와 "확인 필요(warn)", "문체(info)"로 나눈다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecordRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '2026-고등학교';

  // 영역별 최대 글자수(한글 기준). 기재요령 [참고자료 8] 영역별 입력 가능 최대 글자수(208쪽).
  // NEIS는 Byte로 센다: 한글 1자 3Byte, 영문·숫자·공백 1Byte, 엔터 1Byte.
  const AREAS = [
    { key: 'subject', label: '과목별 세부능력 및 특기사항', maxChars: 500, note: '공통과목(공통국어·공통수학·공통영어·통합사회·통합과학·한국사·과학탐구실험)은 1·2 합산 500자. 전문교과 전공실무과목은 학기별 500자.' },
    { key: 'personal', label: '개인별 세부능력 및 특기사항', maxChars: 500 },
    { key: 'autonomy', label: '자율·자치활동 특기사항 (3학년은 자율활동)', maxChars: 500 },
    { key: 'club', label: '동아리활동 특기사항', maxChars: 500 },
    { key: 'career', label: '진로활동 특기사항', maxChars: 500 },
    { key: 'behavior', label: '행동특성 및 종합의견', maxChars: 300 },
    { key: 'free', label: '기타 (글자수 직접 지정)', maxChars: 500 }
  ];

  // NEIS 입력 바이트. 줄바꿈(\r\n 포함)은 1Byte.
  function neisBytes(text) {
    const value = String(text || '').replace(/\r\n?/g, '\n');
    let bytes = 0;
    for (const ch of value) bytes += ch.codePointAt(0) <= 0x7f ? 1 : 3;
    return bytes;
  }
  const charCount = text => [...String(text || '').replace(/\r\n?/g, '\n')].length;

  const W = '(?<![가-힣A-Za-z])'; // 앞이 글자가 아닐 때(낱말 시작)

  // pattern: 찾을 정규식(g 플래그 없이 적고, 안에서 붙인다)
  // areas: 이 영역에서만 검사. skip(match, text, index, area): true면 이번 일치는 건너뛴다.
  const RULES = [
    {
      id: 'language_test', severity: 'error', label: '공인어학시험',
      ref: '유의사항 3-가 (18쪽)',
      why: '공인어학시험 참여 사실과 성적·수상 실적은 어떤 항목에도 기재할 수 없습니다.',
      fix: '시험 이름과 점수는 지우고, 수업 중 관찰한 언어 사용 능력(발표·토론·글쓰기 등)으로 바꿔 쓰세요.',
      pattern: /TOEIC|TOEFL|TEPS|IELTS|OPIc|TOEIC\s?Speaking|HSK|JPT|JLPT|DELF|DALF|TestDaF|TESTDAF|DSH|DSD|TORFL|DELE|토익|토플|텝스|아이엘츠|오픽|신HSK|한자능력검정|상공회의소\s?한자|실용한자|한자급수|상무한검|한자자격검정|한자\s?\d\s?급/i
    },
    {
      id: 'contest', severity: 'error', label: '대회·수상 실적',
      ref: '유의사항 3-나 (18쪽), 세특 바-2 (123쪽)',
      why: '교내·외 대회 참여 사실과 성적·수상 실적은 수상경력 외 어떤 항목에도 쓸 수 없습니다. 대회 이름을 "행사"로 바꿔 써도 안 됩니다.',
      fix: '대회 이름과 상은 지우세요. 수업이나 활동 과정에서 보인 탐구 과정·역량만 남기고, 수상 사실은 "수상경력"에만 입력합니다.',
      pattern: /올림피아드|공모전|[가-힣A-Za-z]*\s?대회|입상|수상(?!자|기|돌|상|스키)|최우수상|우수상|장려상|금상|은상|동상|우승|준우승|[1-3]\s?위(?:를|로|에)?\s?(?:차지|입상|기록)/,
      // 학교가 주최한 체육행사(체육대회·운동회)는 창체에 쓸 수 있는 행사다.
      skip: m => /^(?:학교\s?|학급\s?|반\s?)?(?:체육\s?대회|운동회)$/.test(m.trim())
    },
    {
      id: 'outside_award', severity: 'error', label: '교외상',
      ref: '유의사항 3-다 (18쪽)',
      why: '교외 기관·단체에서 받은 상(표창장, 감사장, 공로상 포함)은 기재할 수 없습니다.',
      fix: '상 이름을 지우고, 학교교육계획에 따른 활동에서 관찰한 태도와 역할로 바꿔 쓰세요.',
      pattern: /표창장|감사장|공로상|위촉장/
    },
    {
      id: 'certification', severity: 'error', label: '인증시험·자격증',
      ref: '유의사항 3-라·파 (18~19쪽)',
      why: '인증시험 참여 사실·성적은 기재할 수 없고, 자격증 명칭·취득 사실은 "자격증 및 인증 취득상황" 외 항목에 입력할 수 없습니다.',
      fix: '자격증·시험 이름을 지우고, 수업에서 보인 관련 지식·기능의 활용 모습을 쓰세요. 자격증은 "자격증 및 인증 취득상황"에 입력합니다.',
      pattern: /자격증|인증\s?시험|검정\s?시험|기능사|산업기사|기사\s?자격|컴퓨터\s?활용\s?능력|컴활|워드\s?프로세서|ITQ|MOS|GTQ|한국사\s?능력\s?검정|한능검|급수\s?(?:취득|합격)/
    },
    {
      id: 'mock_exam', severity: 'error', label: '모의고사·학력평가 성적',
      ref: '유의사항 3-마 (18쪽)',
      why: '모의고사·전국연합학력평가 성적(원점수·석차·등급·백분위 등)과 관련 수상은 기재할 수 없습니다.',
      fix: '성적 관련 표현을 지우고, 학습 과정에서의 변화와 성장을 쓰세요.',
      pattern: /모의\s?고사|모의\s?평가|전국\s?연합|학력\s?평가|원점수|백분위|석차|등급\s?컷/
    },
    {
      id: 'grade_rank', severity: 'warn', label: '등급 표현',
      ref: '유의사항 3-마 (18쪽), 세특 라 (122쪽)',
      why: '성적 등급은 기재할 수 없습니다. 체육 교과의 학생건강체력평가(PAPS) 1등급만 예외로 쓸 수 있습니다.',
      fix: '등급 표현을 지우세요. 체육 교과의 PAPS 1등급이라면 그대로 두어도 됩니다.',
      pattern: /[1-9]\s?등급/,
      skip: (m, text, i) => /(?:PAPS|팝스|건강\s?체력)[^.\n]{0,12}$/i.test(text.slice(Math.max(0, i - 24), i))
    },
    {
      id: 'paper', severity: 'error', label: '논문·학회 발표',
      ref: '유의사항 3-바 (18쪽)',
      why: '논문을 학회지 등에 투고·등재하거나 학회에서 발표한 사실은 기재할 수 없습니다.',
      fix: '투고·발표 사실은 지우고, 수업 중 탐구 과정에서 보인 역량만 쓰세요.',
      pattern: /학회지|학술지|학술\s?대회|학회(?:에서|에)?\s?발표|논문(?:을|이)?\s?(?:투고|게재|등재)|투고/
    },
    {
      id: 'thesis', severity: 'warn', label: '소논문·연구보고서',
      ref: '세특 바-5 (123쪽), 창체 바 (81쪽)',
      why: '연구보고서(소논문)는 수학과제 탐구·사회문제 탐구·융합과학 탐구·과학과제 연구·사회과제 연구·윤리문제 탐구에서만, 제목·연구 주제·참여 인원·소요 시간 없이 특기사항만 쓸 수 있습니다. 창체는 자율탐구활동의 특기사항만 가능합니다.',
      fix: '허용 과목이 아니면 지우세요. 허용 과목이라도 제목·주제·참여 인원·소요 시간은 빼고 과정의 특성만 씁니다.',
      pattern: /소논문|연구\s?보고서|연구\s?논문|논문을?\s?(?:작성|씀|완성)/
    },
    {
      id: 'publishing', severity: 'error', label: '도서 출간',
      ref: '유의사항 3-사 (18쪽)',
      why: '도서 출간 사실은 기재할 수 없습니다.',
      fix: '출간 사실을 지우고, 글쓰기 과정에서 보인 역량을 쓰세요.',
      pattern: /출간|출판(?:함|하여|한|했|사)|책을\s?(?:펴냄|펴내|냄|출판)|저서|전자책을?\s?(?:발행|출판)|ISBN/
    },
    {
      id: 'ip', severity: 'error', label: '특허 등 지식재산권',
      ref: '유의사항 3-아 (18쪽)',
      why: '특허·실용신안·상표·디자인 등 지식재산권 출원 또는 등록 사실은 기재할 수 없습니다.',
      fix: '출원·등록 사실을 지우고, 아이디어를 구체화한 과정을 쓰세요.',
      pattern: /특허|실용\s?신안|상표\s?(?:출원|등록)|디자인\s?(?:출원|등록)|출원/
    },
    {
      id: 'overseas', severity: 'warn', label: '해외 활동',
      ref: '유의사항 3-자 (18쪽), 창체 다 (80쪽)',
      why: '어학연수·봉사활동 등 해외 활동 실적은 기재할 수 없고, 창체 특기사항은 국내 활동만 입력할 수 있습니다.',
      fix: '해외 활동은 지우세요. 국내에서 학교가 운영한 활동만 쓸 수 있습니다.',
      pattern: /어학\s?연수|해외\s?(?:봉사|연수|캠프|탐방|활동|체험|여행)|국외\s?(?:봉사|연수|활동)|유학/
    },
    {
      id: 'parents', severity: 'warn', label: '부모 사회·경제적 지위',
      ref: '유의사항 3-차 (18쪽)',
      why: '부모(친인척 포함)의 직종·직업·직장·직위를 암시하는 내용은 기재할 수 없습니다.',
      fix: '가족의 직업·직장을 드러내는 부분을 지우고, 학생 자신의 관심과 활동으로 쓰세요.',
      pattern: /(?:아버지|어머니|부모님?|아빠|엄마|부친|모친|삼촌|이모|고모|외삼촌|친척|할아버지|할머니|형|누나|언니|오빠)(?:께서|의|가|는|이)?\s?(?:[가-힣]{0,8}\s?){0,2}(?:의사|약사|변호사|판사|검사|교수|사업|사장|대표|임원|공무원|군인|경찰|직업|직장|회사|근무|운영|종사)/
    },
    {
      id: 'scholarship', severity: 'error', label: '장학금',
      ref: '유의사항 3-카 (18쪽)',
      why: '장학생·장학금 관련 내용은 기재할 수 없습니다.',
      fix: '장학 관련 내용을 지우세요.',
      pattern: /장학/
    },
    {
      id: 'university', severity: 'error', label: '특정 대학명',
      ref: '유의사항 3-타 (19쪽)',
      why: '구체적인 특정 대학명은 기재할 수 없습니다.',
      fix: '대학명을 지우고 "희망 학과"나 "관련 전공 분야"처럼 일반적으로 쓰세요.',
      pattern: /[가-힣A-Za-z]{2,}(?:대학교|대학원|과학기술원)|(?:서울|연세|고려|성균관|한양|중앙|경희|이화|서강|한국외|시립|건국|동국|홍익|부산|경북|전남|충남|카이스트|포스텍)대(?![가-힣])|KAIST|POSTECH|UNIST|GIST|DGIST|카이스트|포스텍|하버드|Harvard|MIT|스탠퍼드|스탠포드|Stanford|옥스퍼드|Oxford|케임브리지|Cambridge/,
      skip: m => /^(?:희망|지망|목표|일반|국립|사립|외국|해외|여러|원하는|전문|사이버|방송통신|교육)(?:대학교|대학원)$/.test(m)
    },
    {
      id: 'institution', severity: 'warn', label: '기관·단체·상호명',
      ref: '유의사항 3-타 (19쪽)',
      why: '구체적인 기관명(기구·단체·조직 포함)과 상호명은 기재할 수 없습니다. 교육부·교육청과 그 직속·소속기관 등 교육관련기관만 예외입니다. 학교 밖 교육기관은 "학교 밖 교육기관(대학)"처럼 유형으로만 씁니다.',
      fix: '"관련 기관", "지역 박물관", "학교 밖 교육기관(대학)"처럼 일반적으로 바꾸세요. 교육부·교육청과 그 소속기관이라면 그대로 두어도 됩니다.',
      pattern: /[가-힣A-Za-z]{2,}(?:연구소|연구원(?!들)|재단|협회|공사(?![가-힣])|박물관|미술관|과학관|도서관|병원|복지관|센터|주식회사)|㈜|\(주\)|주식회사|삼성|(?<![A-Za-z])(?:LG|SK|EBS|TED)(?![A-Za-z])|엘지|현대자동차|네이버|NAVER|카카오|Kakao|구글|Google|애플(?!리케이션)|Apple|마이크로소프트|Microsoft|테슬라|Tesla|아마존|Amazon|유튜브|YouTube|인스타그램|넷플릭스|쿠팡|스타벅스|맥도날드|챗\s?GPT|ChatGPT|제미나이|Gemini|노션|Notion/,
      // 교육관련기관(교육청·직속기관 등)과 "학교 도서관"처럼 특정 기관을 가리키지 않는 말은 건너뛴다.
      skip: m => /(?:교육청|교육지원청|교육연구원|교육과학연구원|교육연수원|교육정보원|진로진흥원|진로교육원|교육원)$/.test(m)
        || /^(?:학교|교내|학급|지역|마을|공공|동네|인근|주변|동물|요양|종합|대학|병원)(?:도서관|병원|센터|박물관|미술관|과학관|복지관)$/.test(m)
    },
    {
      id: 'lecturer', severity: 'warn', label: '강사명',
      ref: '유의사항 3-타 (19쪽)',
      why: '학생이 참여한 강의(교육활동)의 강사 이름은 기재할 수 없습니다.',
      fix: '강사 이름을 지우고 "진로 특강", "전문가 초청 강연"처럼 쓰세요.',
      pattern: /(?:강사|교수|박사|작가|연구원|선생)(?:님)?\s?[가-힣]{2,4}(?:\s?님)?(?:의|을|를|와|과|에게|께)\s?(?:강연|특강|강의|수업|멘토링)|[가-힣]{2,4}\s?(?:강사|교수|박사|작가)(?:님)?(?:의|을|를|와|과|에게|께)?\s?(?:강연|특강|강의)/
    },
    {
      id: 'school_identity', severity: 'error', label: '학교를 알 수 있는 내용',
      ref: '유의사항 4 (19쪽)',
      why: '학교명·재단명·학교 축제명·학교 별칭 등 재학 학교를 알 수 있는 내용은 기재할 수 없습니다. ("설정"의 학교 이름과 아래에 등록한 말을 찾습니다.)',
      fix: '학교 이름·축제명·별칭을 "학교 축제", "학급"처럼 일반적인 말로 바꾸세요.',
      custom: true
    },
    {
      id: 'after_school', severity: 'error', label: '방과후학교',
      ref: '세특 바-4 (123쪽), 행특 나 (158쪽)',
      why: '방과후학교 활동은 세특에 입력할 수 없고, 다른 항목에 입력할 수 없는 내용은 행동특성 및 종합의견에도 입력할 수 없습니다. (방과후 학교스포츠클럽은 동아리활동에 클럽명만)',
      fix: '방과후학교 내용을 지우세요. 정규 수업에서 관찰한 내용만 씁니다.',
      pattern: /방과\s?후\s?(?:학교|수업|강좌|교실|프로그램)?/,
      skip: (m, text, i) => /스포츠\s?클럽/.test(text.slice(i, i + m.length + 10))
    },
    {
      id: 'mooc', severity: 'error', label: 'MOOC·KOCW',
      ref: '세특 바-3 (123쪽)',
      why: 'K-MOOC, MOOC, KOCW 등 관련 사항은 세특에 입력할 수 없습니다.',
      fix: '온라인 강좌 수강 사실을 지우고, 수업에서 보인 자기주도 학습 모습을 쓰세요.',
      pattern: /K-?MOOC|MOOC|KOCW|무크|Coursera|코세라|edX|칸\s?아카데미|Khan\s?Academy/i
    },
    {
      id: 'private_ed', severity: 'warn', label: '사교육',
      ref: '유의사항 1·2 (18쪽), 창체 바 (81쪽)',
      why: '학교교육계획에 따른 활동만 기재합니다. 학원·과외·인터넷 강의 등 사교육 관련 내용은 쓰지 않습니다.',
      fix: '사교육 관련 내용을 지우고, 학교 안에서 관찰한 학습 과정을 쓰세요.',
      pattern: /학원|과외|인강|인터넷\s?강의|사교육|컨설팅/
    },
    {
      id: 'gifted_in_behavior', severity: 'warn', label: '영재교육 (행특)',
      ref: '행특 라 (158쪽)',
      why: '영재교육기관에서 수료한 영재교육 관련 내용은 행동특성 및 종합의견이 아니라 세부능력 및 특기사항에 입력합니다.',
      fix: '이 내용은 행동특성 및 종합의견에서 빼고, 해당 교과의 세부능력 및 특기사항에 입력하세요.',
      pattern: /영재/,
      areas: ['behavior']
    },
    {
      id: 'polite_ending', severity: 'info', label: '문체 (종결 표현)',
      ref: '기재 예시 문체',
      why: '학교생활기록부는 "~함.", "~임.", "~음."처럼 명사형으로 끝맺는 것이 일반적입니다. "~습니다", "~요", "~다." 종결은 다듬어 주세요.',
      fix: '"~함.", "~임.", "~음."으로 바꾸세요. (예: 설명하였습니다 → 설명함.)',
      pattern: /(?:습니다|합니다|입니다|해요|어요|아요|에요|예요|였다|했다|한다|이다)(?=[.!?]?(?:\s|$))/
    },
    {
      id: 'self_report', severity: 'info', label: '학생 자기 서술 흔적',
      ref: '유의사항 5-나 (19쪽)',
      why: '서술형 항목 내용을 학생이 써서 제출하게 하는 것은 금지되어 있습니다. 1인칭 표현이 있으면 교사 관찰 문장으로 고쳐 주세요.',
      fix: '1인칭 대신 교사가 관찰한 사실로 쓰세요. (예: 나는 실험을 설계했다 → 실험을 설계함.)',
      pattern: /(?<![가-힣])(?:나는|저는|제가|내가|나의|저의)(?![가-힣])/
    }
  ];

  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const spaced = s => [...String(s).replace(/\s+/g, '')].map(escRe).join('\\s?');

  // 학교 이름에서 찾을 말들(정식 이름, "○○고", 띄어 쓴 것).
  function schoolTerms(schoolName, extra) {
    const terms = [];
    const add = t => { t = String(t || '').trim(); if (t.length >= 2 && !terms.includes(t)) terms.push(t); };
    const name = String(schoolName || '').trim();
    if (name) {
      add(name);
      const short = name.replace(/고등학교$/, '고').replace(/중학교$/, '중').replace(/초등학교$/, '초').replace(/여자/, '여');
      if (short !== name) add(short);
      const stem = name.replace(/(?:여자)?(?:고등학교|중학교|초등학교)$/, '');
      if (stem.length >= 2 && stem !== name) { add(stem + '고'); add(stem + '여고'); }
    }
    (extra || []).forEach(add);
    return terms;
  }

  function findAll(re, text) {
    const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
    const g = new RegExp(re.source, flags);
    const out = [];
    let m;
    while ((m = g.exec(text))) {
      if (!m[0]) { g.lastIndex++; continue; }
      out.push({ index: m.index, text: m[0] });
    }
    return out;
  }

  // 점검. options: { area, schoolName, extraTerms, maxChars }
  function check(text, options = {}) {
    const value = String(text || '').replace(/\r\n?/g, '\n');
    const area = AREAS.find(a => a.key === options.area) || AREAS[0];
    const maxChars = Number(options.maxChars) > 0 ? Number(options.maxChars) : area.maxChars;
    const issues = [];
    RULES.forEach(rule => {
      if (rule.areas && !rule.areas.includes(area.key)) return;
      let hits = [];
      if (rule.custom) {
        schoolTerms(options.schoolName, options.extraTerms).forEach(t => {
          hits = hits.concat(findAll(new RegExp(spaced(t)), value));
        });
      } else {
        hits = findAll(rule.pattern, value);
      }
      hits.forEach(h => {
        if (rule.skip && rule.skip(h.text, value, h.index, area.key)) return;
        issues.push({ rule: rule.id, severity: rule.severity, label: rule.label, ref: rule.ref, why: rule.why, fix: rule.fix || '', start: h.index, end: h.index + h.text.length, match: h.text });
      });
    });
    // 같은 자리를 겹쳐 잡은 것은 더 무거운 것 하나만 남긴다.
    const weight = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => a.start - b.start || weight[a.severity] - weight[b.severity] || (b.end - b.start) - (a.end - a.start));
    const kept = [];
    issues.forEach(it => {
      if (kept.some(k => k.rule === it.rule && it.start < k.end && k.start < it.end)) return;
      kept.push(it);
    });
    const chars = charCount(value);
    const bytes = neisBytes(value);
    const maxBytes = maxChars * 3;
    const length = { chars, bytes, maxChars, maxBytes, over: bytes > maxBytes };
    return {
      area: area.key,
      length,
      issues: kept,
      counts: {
        error: kept.filter(i => i.severity === 'error').length + (length.over ? 1 : 0),
        warn: kept.filter(i => i.severity === 'warn').length,
        info: kept.filter(i => i.severity === 'info').length
      }
    };
  }

  // NEIS에 붙여 넣기 전 정리: 줄 끝 공백, 겹친 띄어쓰기, 빈 줄을 줄인다(엔터도 1Byte).
  // joinLines가 true면 줄바꿈을 모두 띄어쓰기로 바꿔 한 문단으로 만든다.
  function tidy(text, { joinLines = false } = {}) {
    let v = String(text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    v = v.split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).join('\n');
    v = joinLines ? v.replace(/\n+/g, ' ') : v.replace(/\n{2,}/g, '\n');
    return v.replace(/ {2,}/g, ' ').trim();
  }

  return { VERSION, AREAS, RULES, neisBytes, charCount, schoolTerms, check, tidy };
});
