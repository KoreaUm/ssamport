// 보호 장치를 하나씩 뺀 규칙을 만들어, 침입 테스트가 그 구멍을 실제로 잡아내는지 확인한다.
// 실행: npm run test:rules -- --mutants
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const source = fs.readFileSync(path.resolve(__dirname, '../../firebase-firestore.rules'), 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-mutants-'));
// [이름, 원래 문구, 바꿀 문구, 잡아내야 하는 테스트]
const M = [
  ['이메일 인증 확인 제거', 'request.auth.token.email_verified == true', 'true', '이메일 미인증'],
  ['계정 중지 확인 제거', "myUserDoc().data.active == true && myUserDoc().data.get('deleted', false) == false;\n      }\n\n      function isMember", "true;\n      }\n\n      function isMember", '사용 중지된'],
  ['소속 해제 확인 제거', "accountOk() && me().status == 'active'", 'accountOk() && me().status is string', '소속 해제된'],
  ['학교 정지 확인 제거', "documents/schools/$(s)).data.status == 'active'", 'documents/schools/$(s)).data.status is string', '정지된 학교'],
  ['다른 부서 차단 제거', 'return isMember() && d in me().depts;', 'return isMember();', '다른 부서는 공개 일정만'],
  ['부장 확인 제거', "return inDept(d) && me().depts[d] == 'head';", 'return inDept(d);', '공지는 그 부서의'],
  ['교장·교감 확인 제거', 'return isMember() && me().isLeader == true;', 'return isMember();', '다른 부서는 공개 일정만'],
  ['학교 관리자 확인 제거', 'return isMember() && me().isManager == true;', 'return isMember();', '이메일은 본인'],
  ['확인 표시를 교장·교감에게 공개', 'match /checks/{itemId} {\n          allow read: if inDept(d);', 'match /checks/{itemId} {\n          allow read: if inDept(d) || isLeader();', '교장·교감은'],
  ['소속 문서 직접 쓰기 허용', 'match /members/{userId} {\n        allow read: if isMember();\n        allow write: if false;', 'match /members/{userId} {\n        allow read: if isMember();\n        allow write: if isMember();', '역할·부서'],
  ['공개 일정 직접 쓰기 허용', 'match /sharedEvents/{docId} {\n        allow read: if isMember();\n        allow write: if false;', 'match /sharedEvents/{docId} {\n        allow read: if isMember();\n        allow write: if isMember();', '역할·부서'],
  ['초대 코드 공개', 'match /invites/{docId} {\n        allow read, write: if false;', 'match /invites/{docId} {\n        allow read: if isMember();', '학교 관리자는'],
  ['2단계 인증 정보 공개', 'match /managerMfa/{userId} {\n      allow read, write: if false;', 'match /managerMfa/{userId} {\n      allow read: if isSelf(userId);', '2단계 인증 정보'],
  ['학교 코드 목록 공개', 'match /schoolCodes/{docId} {\n      allow read: if isAdmin();', 'match /schoolCodes/{docId} {\n      allow read: if signedIn();', '앱 운영자'],
  ['관리 되찾기 신청 공개', 'match /recoveryRequests/{userId} {\n        allow get: if isManager() || (isMember() && isSelf(userId));\n        allow list: if isManager();', 'match /recoveryRequests/{userId} {\n        allow read: if isMember();', '2단계 인증 정보'],
  ['운영자에게 업무 공개', "validAssignee() {", "validAssignee() {", '앱 운영자', s => s.replace(/(isMine\(\) \{[\s\S]*?allow read: if inDept\(d\) \|\| isLeader\(\))/, '$1 || isAdmin()')],
  ['보관 부서 확인 제거', 'data.archived == false', 'data.archived is bool', '보관된 부서'],
  ['새 글 작성자 확인 제거', 'return request.resource.data.authorUid == request.auth.uid &&', 'return', '작성자 위조'],
  ['작성자 변경 허용', 'return request.resource.data.authorUid == resource.data.authorUid &&', 'return', '작성자 위조'],
  ['작성 시각 변경 허용', 'request.resource.data.createdAt == resource.data.createdAt &&', '', '작성자 위조'],
  ['남의 업무 수정 허용', '(isMine() && request.resource.data.shared', '(request.resource.data.shared', '계원은 업무를'],
  ['남의 업무 삭제 허용', '(inDept(d) && isMine()));', 'inDept(d));', '계원은 업무를'],
  ['계원이 공개 상태로 작성', '(request.resource.data.shared == false || isHead(d))', 'true', '작성자 위조'],
  ['계원이 공개로 변경', '(isMine() && request.resource.data.shared == resource.data.shared)', 'isMine()', '작성자 위조'],
  ['새 업무 담당자 확인 제거', 'stampedNew() && validAssignee() &&', 'stampedNew() &&', '작성자 위조'],
  ['담당자 변경 확인 제거', '(request.resource.data.assigneeUid == resource.data.assigneeUid || validAssignee())', 'true', '작성자 위조'],
  ['삭제한 계정 되살리기 허용', 'return !exists(/databases/$(database)/documents/deletedAccounts/$(userId));', 'return true;', '삭제된 계정의'],
  ['삭제 표시 직접 지우기 허용', 'match /deletedAccounts/{userId} {\n      allow read, write: if false;', 'match /deletedAccounts/{userId} {\n      allow read, write: if isSelf(userId);', '삭제된 계정의'],
  ['없는 업무에 확인 표시', 'existsAfter(/databases/$(database)/documents/schools/$(s)/departments/$(d)/items/$(itemId))', 'true', '확인 표시는'],
  ['확인 표시 작성자 위조', 'request.resource.data.authorUid == request.auth.uid &&\n            request', 'request', '확인 표시는'],
  ['남의 확인 표시 삭제', '(inDept(d) && resource.data.authorUid == request.auth.uid));', 'inDept(d));', '확인 표시는']
];
function run([name, from, to, pattern, custom], i) {
  if (source.split(from).length !== 2) return Promise.resolve([name, '규칙에서 바꿀 문구를 찾지 못함']);
  const mutated = custom ? custom(source) : source.replace(from, () => to);
  if (mutated === source) return Promise.resolve([name, '규칙이 바뀌지 않음']);
  const file = path.join(dir, `${i}.rules`);
  fs.writeFileSync(file, mutated);
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--test', `--test-name-pattern=${pattern}`, __dirname + '/'], { env: { ...process.env, RULES_FILE: file } });
    let out = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    // 문법 오류 등으로 실패한 것은 "잡아냄"으로 치지 않는다.
    child.on('close', () => resolve([name, out.includes('Expected request to fail, but it succeeded') ? '' : '테스트가 놓침\n' + out.slice(-1500)]));
  });
}
(async () => {
  const queue = M.map((m, i) => [m, i]), results = [];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) results.push(await run(...queue.shift())); }));
  fs.rmSync(dir, { recursive: true, force: true });
  const missed = results.filter(r => r[1]);
  for (const [name, why] of missed) console.log(`놓침: ${name} — ${why}`);
  console.log(`구멍 ${results.length}개 중 ${results.length - missed.length}개를 잡아냄`);
  process.exit(missed.length ? 1 : 0);
})();
