const crypto = require('crypto');
const admin = require('firebase-admin');
const functions = require('firebase-functions');

admin.initializeApp();

const db = admin.firestore();
const SESSION_MINUTES = 15;
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

async function assertSignedIn(data, context) {
  if (context.auth && context.auth.uid) return context.auth.uid;

  const payload = data && data.data && typeof data.data === 'object' ? data.data : data;
  const idToken = String(
    (payload && payload.idToken) ||
    (payload && payload.authToken) ||
    (payload && payload.token) ||
    (data && data.idToken) ||
    ''
  ).trim();

  if (idToken) {
    try {
      const decoded = await admin.auth().verifyIdToken(idToken);
      if (decoded && decoded.uid) return decoded.uid;
    } catch (error) {
      throw new functions.https.HttpsError('unauthenticated', '로그인 인증이 만료되었습니다. 로그아웃 후 다시 로그인해 주세요.');
    }
  }

  const keys = payload && typeof payload === 'object' ? Object.keys(payload).join(',') : 'none';
  throw new functions.https.HttpsError('unauthenticated', '로그인이 필요합니다. 인증 토큰이 함수에 전달되지 않았습니다. 받은 항목: ' + keys);
}

async function getUser(uid) {
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists) {
    throw new functions.https.HttpsError('permission-denied', '사용자 정보가 없습니다.');
  }
  const user = snap.data() || {};
  if (user.active === false || user.deleted === true) {
    throw new functions.https.HttpsError('permission-denied', '사용할 수 없는 계정입니다.');
  }
  return user;
}

function isAdmin(user) {
  return String(user.role || 'user') === 'admin';
}

function canUseGrades(user) {
  return isAdmin(user) || user.gradeAccess === true;
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 210000, 32, 'sha256').toString('hex');
}

async function getSecret() {
  const ref = db.collection('appSecrets').doc('grades');
  const snap = await ref.get();
  return { ref, data: snap.exists ? snap.data() || {} : {} };
}

async function verifyPassword(password) {
  const { data } = await getSecret();
  if (!data.passwordHash || !data.passwordSalt) {
    // 기본 비밀번호를 두지 않는다. 관리자가 정하기 전에는 아무도 들어갈 수 없다.
    throw new functions.https.HttpsError('failed-precondition', '성적관리 비밀번호가 아직 설정되지 않았습니다. 관리자가 회원 관리에서 먼저 설정해 주세요.');
  }
  return hashPassword(password, data.passwordSalt) === data.passwordHash;
}

exports.verifyGradesPassword = functions.https.onCall(async (data, context) => {
  const payload = data && data.data && typeof data.data === 'object' ? data.data : data;
  const uid = await assertSignedIn(data, context);
  const user = await getUser(uid);
  if (!canUseGrades(user)) {
    throw new functions.https.HttpsError('permission-denied', '성적관리 권한이 없습니다.');
  }

  const password = String((payload && payload.password) || '').trim();
  const deviceId = String((payload && payload.deviceId) || '').trim();
  if (!password || !deviceId) {
    throw new functions.https.HttpsError('invalid-argument', '비밀번호 정보가 올바르지 않습니다.');
  }

  const ok = await verifyPassword(password);
  if (!ok) {
    throw new functions.https.HttpsError('permission-denied', '비밀번호가 맞지 않습니다.');
  }

  const expiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + SESSION_MINUTES * 60 * 1000);
  await db.collection('gradeBooks').doc('default').collection('sessions').doc(uid).set({
    active: true,
    deviceId,
    email: String(user.email || ''),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt
  }, { merge: true });

  return { ok: true, expiresAt: expiresAt.toMillis() };
});

exports.setGradesPassword = functions.https.onCall(async (data, context) => {
  const payload = data && data.data && typeof data.data === 'object' ? data.data : data;
  const uid = await assertSignedIn(data, context);
  const user = await getUser(uid);
  if (!isAdmin(user)) {
    throw new functions.https.HttpsError('permission-denied', '관리자만 변경할 수 있습니다.');
  }

  const password = String((payload && payload.password) || '').trim();
  if (password.length < 4) {
    throw new functions.https.HttpsError('invalid-argument', '비밀번호는 4자 이상이어야 합니다.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);
  const { ref } = await getSecret();
  await ref.set({
    passwordHash,
    passwordSalt: salt,
    updatedBy: String(user.email || uid),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });

  return { ok: true };
});

function readBearerToken(req, body) {
  const authHeader = String(req.get('authorization') || req.get('Authorization') || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) return authHeader.slice(7).trim();
  return String((body && body.idToken) || '').trim();
}

async function uidFromRequest(req, body) {
  const idToken = readBearerToken(req, body);
  if (!idToken) {
    throw new functions.https.HttpsError('unauthenticated', '로그인 토큰이 전달되지 않았습니다.');
  }
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    if (decoded && decoded.uid) return decoded.uid;
  } catch (error) {
    throw new functions.https.HttpsError('unauthenticated', '로그인 인증이 만료되었습니다. 다시 로그인해 주세요.');
  }
  throw new functions.https.HttpsError('unauthenticated', '로그인이 필요합니다.');
}

function sendJson(res, status, payload) {
  Object.entries(CORS_HEADERS).forEach(([key, value]) => res.set(key, value));
  res.status(status).json(payload);
}

function sendError(res, error) {
  const code = error && error.code ? String(error.code) : 'internal';
  const status = code.includes('unauthenticated') ? 401 :
    code.includes('permission-denied') ? 403 :
    code.includes('invalid-argument') || code.includes('failed-precondition') ? 400 : 500;
  sendJson(res, status, {
    ok: false,
    code,
    message: error && error.message ? error.message : '요청 처리에 실패했습니다.'
  });
}

exports.verifyGradesPasswordHttp = functions.https.onRequest(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'POST만 지원합니다.' });
  try {
    const body = req.body || {};
    const uid = await uidFromRequest(req, body);
    const user = await getUser(uid);
    if (!canUseGrades(user)) {
      throw new functions.https.HttpsError('permission-denied', '성적관리 권한이 없습니다.');
    }

    const password = String(body.password || '').trim();
    const deviceId = String(body.deviceId || '').trim();
    if (!password || !deviceId) {
      throw new functions.https.HttpsError('invalid-argument', '비밀번호 정보가 올바르지 않습니다.');
    }

    const ok = await verifyPassword(password);
    if (!ok) {
      throw new functions.https.HttpsError('permission-denied', '비밀번호가 맞지 않습니다.');
    }

    const expiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + SESSION_MINUTES * 60 * 1000);
    await db.collection('gradeBooks').doc('default').collection('sessions').doc(uid).set({
      active: true,
      deviceId,
      email: String(user.email || ''),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAt
    }, { merge: true });

    return sendJson(res, 200, { ok: true, expiresAt: expiresAt.toMillis() });
  } catch (error) {
    return sendError(res, error);
  }
});

// 고정된 임시 비밀번호로 바꾸던 기능은 없앴다. 새 앱은 Firebase 재설정 메일을 보낸다.
// 이전 버전 앱이 계속 호출할 수 있으므로 주소는 남겨 두고 안내만 돌려준다.
exports.adminResetPasswordHttp = functions.https.onRequest((req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  return sendJson(res, 410, {
    ok: false,
    code: 'reset-by-email-only',
    message: '보안을 위해 이 초기화 방식은 중단되었습니다. 로그인 화면의 비밀번호 재설정 메일을 이용하거나 앱을 업데이트해 주세요.'
  });
});

exports.setGradesPasswordHttp = functions.https.onRequest(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'POST만 지원합니다.' });
  try {
    const body = req.body || {};
    const uid = await uidFromRequest(req, body);
    const user = await getUser(uid);
    if (!isAdmin(user)) {
      throw new functions.https.HttpsError('permission-denied', '관리자만 변경할 수 있습니다.');
    }

    const password = String(body.password || '').trim();
    if (password.length < 4) {
      throw new functions.https.HttpsError('invalid-argument', '비밀번호는 4자 이상이어야 합니다.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const { ref } = await getSecret();
    await ref.set({
      passwordHash,
      passwordSalt: salt,
      updatedBy: String(user.email || uid),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    return sendJson(res, 200, { ok: true });
  } catch (error) {
    return sendError(res, error);
  }
});

const { createSchoolApi, syncItem, SchoolError } = require('./school');
const handleSchool = createSchoolApi({
  db, FieldValue: admin.firestore.FieldValue, Timestamp: admin.firestore.Timestamp,
  deleteAuthUser: uid => admin.auth().deleteUser(uid).catch(error => { if (error.code !== 'auth/user-not-found') throw error; })
});

// 학교 네트워크: 데이터베이스와 같은 서울 리전에 둔다.
exports.schoolApi = functions.region('asia-northeast3').runWith({ maxInstances: 20 }).https.onRequest(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'POST만 지원합니다.' });
  try {
    const idToken = readBearerToken(req, null);
    let token;
    try {
      token = await admin.auth().verifyIdToken(idToken, true); // 중지되거나 로그아웃 처리된 계정도 거부
    } catch (_) {
      throw new SchoolError('unauthenticated', '로그인이 만료되었습니다. 다시 로그인해 주세요.', 401);
    }
    return sendJson(res, 200, { ok: true, ...(await handleSchool(token, req.body || {})) });
  } catch (error) {
    if (error instanceof SchoolError) return sendJson(res, error.status, { ok: false, code: error.code, message: error.message });
    console.error('schoolApi', String((req.body && req.body.action) || '').slice(0, 40), error);
    return sendJson(res, 500, { ok: false, code: 'internal', message: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

exports.syncSchoolItem = functions.region('asia-northeast3').runWith({ maxInstances: 20, failurePolicy: true }).firestore
  .document('schools/{schoolId}/departments/{deptId}/items/{itemId}')
  .onWrite(async (_change, { params, timestamp }) => {
    // 실패하면 자동으로 다시 실행되지만, 끝없이 되풀이하며 비용이 들지 않도록 하루가 지나면 멈춘다.
    if (Date.now() - Date.parse(timestamp) > 24 * 60 * 60 * 1000) {
      console.error('syncSchoolItem: 하루 동안 처리하지 못해 멈춤', params);
      return;
    }
    await syncItem(db, params.schoolId, params.deptId, params.itemId);
  });

const { createTimetableApi, NeisError } = require('./neis');
const getNeisTimetable = createTimetableApi({
  // 인증키는 firebase functions:secrets:set NEIS_API_KEY 로 넣는다.
  getKey: () => String(process.env.NEIS_API_KEY || '').trim(),
  fetchJson: async url => (await fetch(url, { signal: AbortSignal.timeout(15000) })).json()
});

exports.neisTimetable = functions.region('asia-northeast3').runWith({ maxInstances: 10, secrets: ['NEIS_API_KEY'] }).https.onRequest(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'POST만 지원합니다.' });
  try {
    await getUser(await uidFromRequest(req, null));
    return sendJson(res, 200, { ok: true, ...(await getNeisTimetable(req.body || {})) });
  } catch (error) {
    if (error instanceof NeisError) return sendJson(res, error.status, { ok: false, code: error.code, message: error.message });
    return sendError(res, error);
  }
});
