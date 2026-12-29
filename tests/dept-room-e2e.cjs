// 부서실: 부장, 계원, 교감이 각자의 창에서 공지·업무·캘린더를 쓰는 과정을 확인한다.
const assert = require('node:assert/strict');
require('./school-harness.cjs')('dept room', async ({ person, admin, runTriggers }) => {
  const db = admin.firestore(), S = 'schools/M10_0000009', D = `${S}/departments`;
  const names = { rhead: '김부장', rmember: '이계원', rleader: '박교감' };
  const [head, member, leader] = await Promise.all(Object.keys(names).map(n => person(n)));
  const stop = runTriggers();
  await db.doc(S).set({ name: '한빛고등학교', status: 'active' });
  for (const [id, name] of [['research', '연구부'], ['student', '학생부']]) await db.doc(`${D}/${id}`).set({ name, kind: 'dept', archived: false });
  const put = (p, name, data) => Promise.all([db.doc(`${S}/members/${p.uid}`).set({ name, status: 'active', isManager: false, isLeader: false, depts: {}, ...data }),
    db.doc(`memberships/${p.uid}`).set({ status: 'active', schoolId: 'M10_0000009', schoolName: '한빛고등학교' }), admin.auth().updateUser(p.uid, { emailVerified: true })]);
  await Promise.all([put(head, names.rhead, { depts: { research: 'head' } }), put(member, names.rmember, { depts: { research: 'member' } }), put(leader, names.rleader, { isLeader: true })]);
  await Promise.all([head, member].map(p => p.js(`await schoolNet.refreshVerification();await open_('dept_room');await see('업무 현황');if(document.querySelector('[data-room="*all"]'))throw Error('교장·교감이 아닌데 모아보기가 보임')`)));
  // 교감은 모든 부서 모아보기로 시작한다
  await leader.js(`await schoolNet.refreshVerification();await open_('dept_room');await until(()=>document.querySelectorAll('.dr-link').length===2&&document.getElementById('dr-reload').innerText==='새로고침','모아보기');await press('.dr-link[data-room="research"]');await see('업무 현황')`);

  // 공지: 부장만 쓰고 모두 본다
  assert.equal(await member.js(`return !!document.getElementById('dr-notice')`), false);
  await head.js(`await press('#dr-notice');await fill('#dr-title','연구부 협의회');await fill('#dr-body','<img src=x onerror=window.hacked=1> 금요일 3시');await press('#dr-save');await see('금요일 3시')`);
  for (const p of [member, leader]) await p.js(`await see('연구부 협의회');await see('<img src=x');if(window.hacked)throw Error('공지 내용이 실행됨')`);

  // 계원이 부장이 놓친 일을 적는다: 부장에게는 보이고 교감에게는 표시와 남긴 말이 보이지 않는다
  await member.js(`await press('#dr-add');await fill('#dr-title','연수 신청 마감');if(document.getElementById('dr-shared'))throw Error('계원에게 공개 설정이 보임');
    if(document.getElementById('dr-note').offsetParent)throw Error('남길 말 칸이 미리 보임');await press('#dr-flag');if(!document.getElementById('dr-note').offsetParent)throw Error('남길 말 칸이 안 보임');await fill('#dr-note','부장님, 이번 주까지예요');await press('#dr-save');await see('확인 필요 1건')`);
  await head.js(`await see('부장님, 이번 주까지예요')`);
  await head.shot('9-room-head');
  await leader.js(`await see('연수 신청 마감');if(/확인 필요|이번 주까지예요/.test(document.body.innerText)||document.querySelector('.dr-chip.check'))throw Error('교감에게 확인 표시가 보임');if(document.querySelector('#dr-add,#dr-notice,button[data-day]'))throw Error('교감에게 쓰기 단추가 보임')`);
  await head.js(`await press('[data-checked]');await until(()=>!document.body.innerText.includes('확인 필요 1건'),'확인 처리')`);
  await member.js(`await until(()=>!document.body.innerText.includes('확인 필요 1건'),'계원 화면에서도 사라짐')`);

  // 업무 상태: 계원이 바꾸면 부장의 업무 현황에 바로 나온다
  await member.js(`await press('.dr-people [data-item]');await fill('#dr-status','doing');await press('#dr-save');await until(()=>!document.getElementById('dr-form'),'저장')`);
  await head.js(`await until(()=>[...document.querySelectorAll('.dr-people [data-item]')].some(b=>b.innerText.includes('진행 중')),'진행 중 표시')`);
  // 계원은 부장의 업무를 고칠 수 없고 확인 요청만 남긴다
  await head.js(`await press('#dr-add');await fill('#dr-title','학교 설명회');await press('#dr-shared');await press('#dr-save');await see('담당자 없음')`);
  await member.js(`await see('학교 설명회');[...document.querySelectorAll('.dr-people [data-item]')].find(b=>b.innerText.includes('학교 설명회')).click();await until(()=>document.getElementById('dr-note'),'확인 요청 칸');if(document.querySelector('#dr-status,#dr-delete'))throw Error('남의 업무를 고칠 수 있음');document.querySelector('.modal-close').click()`);

  // 오래전에 끝났어야 할 일도 계속 보인다
  await db.doc(`${D}/research/items/old`).set({ title: '지난 학기 보고서', memo: '', startDate: '2025-03-02', endDate: '2025-03-03', assigneeUid: member.uid, status: 'planned', shared: false, schoolYear: 2025, authorUid: head.uid, createdAt: new Date(), updatedAt: new Date() });
  await head.js(`await see('지난 학기 보고서');await see('기한 지남')`);

  // 모아보기: 부서마다 상태와 공지가 나오고, 확인 표시는 나오지 않는다. 새로 적은 일은 새로고침하면 보인다
  await db.doc(`${D}/research/checks/old`).set({ note: '교감에게 숨길 말', authorUid: member.uid, createdAt: new Date() });
  await leader.js(`await press('[data-room="*all"]');await see('지난 학기 보고서');await see('기한 지남 1');await see('진행 중 1');await see('연구부 협의회');await see('적어 둔 업무가 없습니다');if(/숨길 말|확인 필요/.test(document.body.innerText))throw Error('모아보기에 확인 표시가 보임')`);
  await leader.shot('15-overview');
  await db.doc(`${D}/student/items/new`).set({ title: '생활 규정 협의', memo: '', startDate: '2025-03-02', endDate: '2025-03-03', assigneeUid: '', status: 'planned', shared: false, schoolYear: 2025, authorUid: head.uid, createdAt: new Date(), updatedAt: new Date() });
  await leader.js(`await press('#dr-reload');await see('생활 규정 협의');await press('[data-range="month"]');await see('생활 규정 협의')`);
  await db.doc(`${D}/student/items/new`).delete();
  await db.doc(`${D}/research/checks/old`).delete();

  // 다른 부서: 공개한 일정의 제목만 보인다
  await db.doc(`${S}/members/${member.uid}`).update({ depts: { student: 'member' } });
  await member.js(`await until(()=>document.querySelector('[data-room="student"]')&&!document.querySelector('[data-room="research"]'),'부서 이동');await until(()=>!/연수 신청 마감|협의회/.test(document.body.innerText),'이전 부서 내용 사라짐');await press('[data-room="*school"]');await see('학교 설명회 · 연구부')`);
  await member.shot('10-school-calendar');
  await head.js(`await until(()=>[...document.querySelectorAll('.dr-people > div')].some(d=>d.innerText.trim()==='담당자 없음'&&d.nextElementSibling.innerText.includes('연수 신청 마감')),'떠난 계원의 업무가 담당자 없음으로')`);
  await head.js(`[...document.querySelectorAll('.dr-people [data-item]')].find(b=>b.innerText.includes('학교 설명회')).click();await press('#dr-shared');await press('#dr-save')`);
  await member.js(`await until(()=>!document.body.innerText.includes('학교 설명회'),'공개 취소')`);
  await leader.js(`await press('[data-room="student"]');await see('적어 둔 업무가 없습니다');await press('[data-room="*all"]');await see('지난 학기 보고서')`);
  // 특별실: 관리자가 '우리 학교'에서 만들고, 누구나 예약하며, 같은 칸은 두 번 잡히지 않는다
  await db.doc(`${S}/members/${head.uid}`).update({ isManager: true });
  await head.js(`await open_('my_school');await press('#ms-new-room');await fill('#ms-room-name','과학실');await fill('#ms-room-note','3층');await press('#ms-room-save');await see('특별실 1곳');await see('1교시, 2교시, 3교시, 4교시, 5교시, 6교시, 7교시, 방과후')`);
  await head.shot('16-room-admin');
  await head.js(`await open_('dept_room');await press('[data-room="*places"]');await until(()=>document.querySelector('[data-free]'),'예약판')`);
  await member.js(`await press('[data-room="*places"]');await press('[data-free$="|p2"]');await press('[name="dr-slot"][value="p3"]');await fill('#dr-purpose','<b>과학 실험</b>');await press('#dr-save');await see('내 예약 2건')`);
  await head.js(`await see('<b>과학 실험</b>');await see('이계원');if(document.querySelector('[data-free$="|p2"]'))throw Error('잡힌 칸에 예약 단추')`);
  const booked = (await db.collection(`${S}/reservations`).get()).docs[0].data();
  await head.js(`await schoolNet.reserve('M10_0000009','${booked.roomId}','${booked.date}',['p1','p2'],'겹치기').then(()=>{throw Error('중복 예약이 됨')},e=>{if(!/예약하지 못했습니다/.test(e.message))throw e})`);
  assert.equal((await db.collection(`${S}/reservations`).get()).size, 2, '겹치는 시간이 하나라도 있으면 모두 저장되지 않아야 함');
  await member.shot('17-room-booking');
  await member.js(`await fill('#dr-view','${booked.roomId}');document.getElementById('dr-view').onchange();await see('한 주 · 과학실');await see('<b>과학 실험</b>')`);
  await member.shot('18-room-week');
  await member.js(`await press('[data-cancel]');await see('내 예약 1건')`);
  // 관리자는 남의 예약도 취소할 수 있다
  await head.js(`await press('[data-booking]');await press('#dr-unbook');await until(()=>!document.body.innerText.includes('과학 실험'),'관리자 취소')`);
  await member.js(`await see('내 예약 0건');await press('[data-room="student"]')`);
  await head.js(`await press('[data-room="research"]')`);
  // 교장·교감에서 해제되면 열려 있던 모아보기가 바로 닫힌다
  await db.doc(`${S}/members/${leader.uid}`).update({ isLeader: false });
  await leader.js(`await until(()=>!document.querySelector('[data-room="*all"]')&&!document.body.innerText.includes('지난 학기 보고서'),'모아보기 닫힘')`);

  // 학생 정보로 보이면 물어보고, 취소하면 저장하지 않는다
  await head.js(`window.asked=0;window.confirm=()=>{asked++;return false;};await press('#dr-add');await fill('#dr-title','20305 김민준 상담');await press('#dr-save');await until(()=>asked===1,'경고');if(!document.getElementById('dr-form'))throw Error('그대로 저장됨');
    await fill('#dr-title','학생부 협의, 2학년 3반 행사');await press('#dr-save');await until(()=>!document.getElementById('dr-form'),'일반 업무 저장');if(asked!==1)throw Error('일반 업무에 경고');window.confirm=()=>true`);
  // 보관한 부서는 읽기만, 내보내면 바로 닫힌다
  await db.doc(`${D}/research`).update({ archived: true });
  await head.js(`await see('보관한 부서입니다');if(document.querySelector('#dr-add,#dr-notice'))throw Error('보관한 부서에 쓰기 단추')`);
  await db.doc(`${S}/members/${head.uid}`).update({ status: 'left', depts: {} });
  await db.doc(`memberships/${head.uid}`).delete();
  await head.js(`await see('학교 가입이 필요합니다');if(document.body.innerText.includes('연수 신청'))throw Error('해제 뒤 내용이 남음')`);
  stop();
});
