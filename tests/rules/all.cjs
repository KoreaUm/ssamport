// 권한 테스트와 화면 시험을 에뮬레이터 하나에서 동시에 돌린다. 서로 다른 프로젝트 이름을 써서 섞이지 않는다.
const { spawn } = require('node:child_process');
const run = command => new Promise(resolve => {
  const child = spawn(command, { shell: true, detached: true });
  // 멈춘 시험이 다른 시험까지 붙잡지 않도록 90초가 지나면 끝낸다.
  const limit = setTimeout(() => { out += '\n시간 초과로 강제 종료'; try { process.kill(-child.pid, 'SIGKILL'); } catch (_) {} }, 90000);
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  child.on('close', code => { clearTimeout(limit); if (code === null) code = 1; console.log(`\n== ${command} (${code})\n${out}`); resolve(code || 0); });
});
(async () => {
  const only = process.argv.includes('--e2e');
  const screens = ['school-e2e', 'dept-room-e2e', 'school-app-e2e'].map(name => `npx electron tests/${name}.cjs`);
  const codes = await Promise.all((only ? screens : ['node --test tests/rules/', ...screens]).map(run));
  if (!only) codes.push(await run('node tests/rules/mutants.cjs'));
  process.exit(codes.some(Boolean) ? 1 : 0);
})();
