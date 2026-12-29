// 특별실과 예약의 권한. 로컬 에뮬레이터 전용.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApiWorld, rejects, assertFails, assertSucceeds, S } = require('./api-world.cjs');
let w, roomId;
const stamp = () => require('./world.cjs').firebase.firestore.FieldValue.serverTimestamp();
const DATE = '2027-03-02';
const booking = (uid, slot = 'p1', extra = {}) => ({ roomId, date: DATE, slot, purpose: '실험', uid, createdAt: stamp(), ...extra });
const ref = (uid, slot = 'p1', id = `${roomId}_${DATE}_${slot}`) => w.as(uid).doc(`${S}/reservations/${id}`);

before(async () => { w = await createApiWorld('places'); });
beforeEach(async () => {
  await w.reset();
  await w.open('boss');
  await w.join('kim'); await w.join('lee');
  ({ roomId } = await w.call('boss', 'saveSpecialRoom', { name: '과학실', note: '', slots: ['p2', 'p1', '없는시간'] }));
});
after(() => w.close());

test('특별실은 학교 관리자만 만들고 고치고 보관한다', async () => {
  assert.deepEqual((await w.get(`${S}/specialRooms/${roomId}`)).slots, ['p1', 'p2']);
  await rejects(w.call('kim', 'saveSpecialRoom', { name: '음악실', slots: ['p1'] }), 'permission-denied');
  await rejects(w.call('kim', 'archiveSpecialRoom', { roomId, archived: true }), 'permission-denied');
  await rejects(w.call('boss', 'saveSpecialRoom', { name: '과학실', slots: ['p1'] }), 'already-exists');
  await rejects(w.call('boss', 'saveSpecialRoom', { name: '음악실', slots: [] }), 'invalid-argument');
  await assertSucceeds(w.as('kim').doc(`${S}/specialRooms/${roomId}`).get());
  await assertFails(w.as('boss').doc(`${S}/specialRooms/${roomId}`).update({ name: '내 방' }));
});

test('같은 칸은 한 번만 예약되고 남의 예약은 고치거나 지울 수 없다', async () => {
  await assertSucceeds(ref('kim').set(booking('kim')));
  await assertFails(ref('lee').set(booking('lee')));
  await assertFails(ref('kim').update({ purpose: '바꿈' }));
  await assertFails(ref('lee').delete());
  await assertSucceeds(w.as('lee').collection(`${S}/reservations`).where('date', '>=', DATE).get());
  await assertSucceeds(ref('boss').delete());
  await assertSucceeds(ref('lee').set(booking('lee')));
  await assertSucceeds(ref('lee').delete());
});

test('이름 속이기, 없는 시간, 보관한 특별실, 학교 밖 사람의 예약은 거절한다', async () => {
  await assertFails(ref('kim').set(booking('lee')));
  await assertFails(ref('kim', 'p3').set(booking('kim', 'p3')));
  await assertFails(ref('kim', 'p1', 'anything').set(booking('kim')));
  await assertFails(ref('kim').set(booking('kim', 'p1', { purpose: '' })));
  await assertFails(ref('kim').set(booking('kim', 'p1', { extra: 1 })));
  await assertFails(ref('park').set(booking('park')));
  await assertFails(w.as('park').collection(`${S}/reservations`).get());
  await w.call('boss', 'archiveSpecialRoom', { roomId, archived: true });
  await assertFails(ref('kim').set(booking('kim')));
});

test('학교를 떠난 선생님의 예약은 누구나 비울 수 있다', async () => {
  await assertSucceeds(ref('kim').set(booking('kim')));
  await w.call('kim', 'leaveSchool');
  await assertFails(ref('kim').delete());
  await assertSucceeds(ref('lee').delete());
});
