// 인증 앱(Google Authenticator 등)의 6자리 번호를 확인한다. RFC 6238, SHA-1, 30초, 6자리.
const crypto = require('crypto');
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30 * 1000;

function base32(bytes) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}
function fromBase32(text) {
  const out = [];
  let bits = 0, value = 0;
  for (const c of text) {
    value = (value << 5) | ALPHABET.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const newSecret = () => base32(crypto.randomBytes(20));

function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, '0');
}
// 맞으면 그 번호의 순번을 돌려준다. 휴대폰 시계가 조금 어긋나도 되게 앞뒤 30초를 허용하고,
// 한 번 쓴 번호(lastStep 이하)는 다시 받지 않는다.
function matchStep(secret, code, time, lastStep = 0) {
  const current = Math.floor(time / STEP_MS);
  for (const step of [current, current - 1, current + 1]) {
    if (step > lastStep && crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) return step;
  }
  return 0;
}
module.exports = { newSecret, codeAt, matchStep, base32, STEP_MS };
