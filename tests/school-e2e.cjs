// 학교 개설·초대·승인·해제를 실제 화면에서 눌러 확인한다: npm run test:rules -- --e2e
const assert = require('node:assert/strict');
require('./school-harness.cjs')('school', async ({ enroll, phoneCode, person, admin, clock, realFetch, project }) => {
  const [boss, kim, operator] = await Promise.all([person('boss'), person('kim'), person('operator', 'admin')]);

  // 이메일 인증: 메일의 링크를 누르기 전에는 넘어가지 않는다
  await boss.js(`await open_('my_school');await see('이메일 인증');await press('#ms-checked');await see('아직 인증되지 않았습니다');await press('#ms-send');await see('메일을 보냈습니다')`);
  await boss.shot('1-verify');
  const { oobCodes } = await (await realFetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${project}/oobCodes`)).json();
  await realFetch(oobCodes.find(c => c.email === 'boss@example.test').oobLink);
  await boss.js(`await press('#ms-checked');await see('우리 학교 처음 열기')`);
  await boss.shot('2-start');
  await Promise.all([kim, operator].map(async p => { await admin.auth().updateUser(p.uid, { emailVerified: true }); await p.js('await schoolNet.refreshVerification()'); }));

  // 학교 개설
  await boss.js(`await fill('#ms-q','한국');await press('#ms-search-ok');await press('[data-pick="0"]');await fill('#ms-apply-name','김부장');await fill('#ms-position','교육정보부장');await press('#ms-apply-ok');await see('승인을 기다리고 있습니다')`);
  await boss.shot('3-waiting');
  await operator.js(`await open_('school_admin');await see('043-000-0000');await see('김부장')`);
  await operator.shot('4-operator');
  await operator.js(`await press('[data-ok]')`);
  await enroll(operator); // 운영자도 2단계 인증을 해야 승인할 수 있다
  await operator.js(`await until(()=>document.querySelector('[data-school="M10_0000001"]'),'열린 학교')`);
  await boss.js(`await see('관리자를 한 분 더 지정해 주세요')`); // 새로고침 없이 바뀐다

  // 부서 만들기
  for (const name of ['연구부', '학생부']) {
    await boss.js(`await press('#ms-new-dept');await fill('#ms-dept-name','${name}');await press('#ms-dept-save')`);
    if (name === '연구부') await enroll(boss, '13-mfa-setup'); // 처음 관리 작업을 할 때 한 번만 설정한다
    await boss.js(`await until(()=>!document.getElementById('ms-dept-form')&&document.getElementById('my-school').innerText.includes('${name}'),'${name}')`);
  }
  await boss.js(`await see('부서 2곳')`);

  // 초대와 승인
  await boss.js(`await press('#ms-new-code');await until(()=>document.getElementById('ms-invite'),'초대 코드')`);
  const code = await boss.js(`return document.getElementById('ms-invite').textContent`);
  await kim.js(`await open_('my_school');await fill('#ms-join-name','이교사');await fill('#ms-code','AAAAA-AAAAA');await press('#ms-join-ok');await until(()=>toasts.some(t=>t.includes('초대 코드가 맞지 않거나')),'틀린 코드 안내')`);
  await kim.js(`await fill('#ms-code','${code.toLowerCase()}');await press('#ms-join-ok');await see('학교 관리자가 승인하면')`);
  await boss.js(`await see('가입 신청 1건');await see('이교사')`);
  await boss.shot('5-manager');
  await boss.js(`const s=await until(()=>document.querySelector('[data-join-dept]'),'부서 선택');s.value=[...s.options].find(o=>o.text==='연구부').value;s.onchange();await press('[data-approve]');await see('선생님 2명')`);
  await kim.js(`await see('선생님 2명')`);
  assert.equal(await kim.js(`return !!document.querySelector('#ms-new-code,[data-remove],[data-manager]')||document.body.innerText.includes('@example.test')`), false, '일반 교사에게 관리 단추나 이메일이 보임');
  assert.equal(await kim.js(`return !!document.querySelector('[data-dept],#ms-new-dept,[data-leader]')`), false, '계원에게 부서 관리 단추가 보임');
  await kim.shot('6-member');

  // 부장으로 지정하면 바로 자기 부서만 관리할 수 있고, 부장 지정 단추는 없다
  await boss.js(`[...document.querySelectorAll('[data-dept]')].find(b=>b.closest('div.justify-between').innerText.includes('연구부')).click();await press('#ms-dept-box [data-next="head"]');await until(()=>document.querySelector('#ms-dept-box [data-next="member"]'),'부장 표시')`);
  await boss.shot('8-department');
  await boss.js(`document.querySelector('.modal-close').click()`);
  await kim.js(`await until(()=>document.querySelectorAll('[data-dept]').length===1,'부장의 관리 단추 하나');await press('[data-dept]');if(document.querySelector('#ms-dept-box [data-next="head"],#ms-dept-archive'))throw Error('부장에게 관리자 단추가 보임');await press('#ms-dept-add-ok');await until(()=>document.querySelectorAll('#ms-dept-box [data-next=""]').length===1,'계원 추가');await press('#ms-dept-box [data-next=""]');await until(()=>document.querySelector('#ms-dept-add'),'계원 제외')`);
  await boss.js(`const b=[...document.querySelectorAll('[data-leader]')].find(b=>b.closest('div.justify-between').innerText.includes('이교사'));b.click();await see('교장·교감 해제')`);
  // 부장에서 내려오면 열려 있던 부서 관리 창도 닫힌다
  await boss.js(`[...document.querySelectorAll('[data-dept]')].find(b=>b.closest('div.justify-between').innerText.includes('연구부')).click();await press('#ms-dept-box [data-next="member"]')`);
  await kim.js(`await until(()=>!document.getElementById('ms-dept-box')&&!document.querySelector('[data-dept]'),'관리 창 닫힘')`);
  await boss.js(`await press('#ms-dept-archive');await see('보관한 부서입니다');document.querySelector('.modal-close').click();await see('부서 1곳')`);

  // 오래된 로그인: 비밀번호를 다시 물어보고, 틀리면 진행하지 않는다
  const signedInAt = Date.parse(await boss.js('return firebase.auth().currentUser.metadata.lastSignInTime'));
  await new Promise(r => setTimeout(r, Math.max(0, 8000 - (clock.real() - signedInAt))));
  await admin.firestore().doc(`managerMfa/${boss.uid}`).update({ 'session.expires': 0 });
  clock.offset = 30 * 60 * 1000 - 4000;
  await boss.js(`await press('[data-manager]');await see('본인 확인');await fill('#sn-reauth-pw','wrong-password');await press('#sn-reauth-ok');await see('비밀번호가 올바르지 않습니다')`);
  await boss.shot('7-reauth');
  assert.equal((await admin.firestore().doc(`schools/M10_0000001/members/${kim.uid}`).get()).data().isManager, false);
  // 비밀번호가 맞아도 인증 앱 번호가 없으면 바뀌지 않는다
  await boss.js(`await fill('#sn-reauth-pw','test-only-boss');await press('#sn-reauth-ok');await fill('#sn-code','12345');await press('#sn-ask-ok');await see('번호가 맞지 않습니다');await fill('#sn-code','${phoneCode(boss)}');await press('#sn-ask-ok');await see('관리자 해제')`);
  clock.offset = 0;
  await kim.js(`await see('초대 코드')`);

  // 되찾기 신청은 지금 관리자에게 바로 보이고, 거절하면 사라진다
  await kim.js(`await press('#ms-recover');await see('신청했습니다. ')`);
  await operator.js(`await open_('school_admin');await see('관리 되찾기');if(!document.querySelector('[data-ok]').disabled)throw Error('사흘이 지나지 않았는데 승인할 수 있음')`);
  await boss.js(`await see('학교 관리 되찾기 신청이 있습니다')`);
  await boss.shot('14-recovery');
  await boss.js(`await press('[data-refuse]');await until(()=>!document.querySelector('[data-refuse]'),'거절');await see('이교사: 관리 되찾기를 거절했습니다')`);
  await kim.js(`await until(()=>document.getElementById('ms-recover').innerText==='되찾기 신청','신청 사라짐')`);

  // 해제: 열려 있던 화면이 바로 닫힌다
  await boss.js(`await press('[data-manager]');await see('관리자로 지정');await press('[data-remove]');await see('선생님 1명')`);
  await kim.js(`await see('우리 학교 처음 열기');if(document.body.innerText.includes('김부장'))throw Error('해제 뒤에도 이름이 남음')`);
  await boss.js(`await press('#ms-leave');await until(()=>toasts.some(t=>t.includes('마지막 관리자입니다')),'마지막 관리자 안내')`);
  // 관리할 사람이 없는 학교: 밖에 있는 선생님이 신청하고, 사흘 뒤 운영자가 승인하면 관리자가 된다
  await kim.js(`await fill('#ms-q','한국');await press('#ms-search-ok');await press('[data-pick="0"]');await fill('#ms-apply-name','이교사');await press('#ms-apply-ok');await press('#ms-recover-new');await see('승인을 기다리고 있습니다')`);
  await admin.firestore().doc(`schoolApplications/${kim.uid}`).update({ availableAt: new Date(clock.real() - 1000) });
  await operator.js(`await open_('school_admin');await press('[data-ok]')`);
  await kim.js(`await see('선생님 2명');await see('초대 코드');await see('운영자')`);
  // 계정 삭제: 비밀번호가 틀리면 그대로이고, 마지막 관리자는 막고, 맞으면 서버에서 사라진다
  const lost = await person('lost');
  await admin.firestore().doc(`users/${lost.uid}`).update({ email: 'lost@example.test' });
  await lost.js(`window.done=schoolNet.deleteAccount();await fill('#sn-delete-pw','wrong');await press('#sn-ask-ok');await see('비밀번호가 올바르지 않습니다')`);
  await lost.shot('15-delete-account');
  assert((await admin.firestore().doc(`users/${lost.uid}`).get()).data().active);
  await lost.js(`await fill('#sn-delete-pw','test-only-lost');await press('#sn-ask-ok');if(await done!==true)throw Error('삭제 결과가 다름')`);
  assert.equal((await admin.firestore().doc(`users/${lost.uid}`).get()).exists, false);
  await assert.rejects(admin.auth().getUser(lost.uid), { code: 'auth/user-not-found' });
  await lost.js(`await firebase.auth().signOut();const e=await firebase.auth().signInWithEmailAndPassword('lost@example.test','test-only-lost').catch(e=>e);if(!e.code)throw Error('삭제한 계정으로 로그인됨')`);
  const victim = await person('victim');
  await operator.js(`if(!(await schoolNet.call('deleteUser',{uid:'${victim.uid}'})))throw Error('운영자 삭제 실패')`);
  await assert.rejects(admin.auth().getUser(victim.uid), { code: 'auth/user-not-found' });
  // 학교 정지와 계정 전환
  await operator.js(`await open_('school_admin');await press('[data-school="M10_0000001"]');await see('멈춤')`);
  await boss.js(`await see('지금은 학교 자료를 볼 수 없습니다')`);
  await boss.js(`await firebase.auth().signOut();await see('로그인이 필요합니다');if(document.body.innerText.includes('한국고'))throw Error('로그아웃 뒤 학교 이름이 남음')`);
});
