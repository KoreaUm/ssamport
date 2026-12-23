// 권한 규칙 침입 테스트. 로컬 에뮬레이터만 쓰며 실제 서버에는 접속하지 않는다(demo- 프로젝트).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
// 문법 오류가 있으면 Electron이 오류 창을 띄우고 멈추므로 먼저 확인한다.
if (process.argv.some(a => a === '--e2e' || a === '--all')) {
  for (const file of ['school-harness', 'school-e2e', 'dept-room-e2e', 'school-app-e2e']) {
    const syntax = spawnSync(process.execPath, ['--check', path.resolve(__dirname, `../${file}.cjs`)], { stdio: 'inherit' });
    if (syntax.status) process.exit(syntax.status);
  }
}
const env = { ...process.env };
const brewJava = '/opt/homebrew/opt/openjdk@21/bin';
if (fs.existsSync(brewJava)) env.PATH = brewJava + path.delimiter + env.PATH;
const e2e = process.argv.includes('--e2e');
const all = process.argv.includes('--all');
const inner = all ? 'node tests/rules/all.cjs' : e2e ? 'node tests/rules/all.cjs --e2e' : process.argv.includes('--mutants') ? 'node tests/rules/mutants.cjs' : 'node --test tests/rules/';
const result = spawnSync('firebase', ['emulators:exec', '--only', e2e || all ? 'firestore,auth' : 'firestore', '--project', 'demo-ssamport', JSON.stringify(inner)], {
  cwd: path.resolve(__dirname, '../..'), stdio: 'inherit', env, shell: true
});
if (result.error) console.error(result.error);
process.exit(result.status ?? 1);
