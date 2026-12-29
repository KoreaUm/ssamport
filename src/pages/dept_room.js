(function () {
  'use strict';
  const net = () => window.schoolNet;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ko');
  const byDate = (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title, 'ko');
  const STATUS = { planned: ['예정', 'badge-gray'], doing: ['진행 중', 'badge-accent'], done: ['완료', 'badge-success'] };
  const KIND = { dept: 0, grade: 1, tf: 2 }, SCHOOL = '*school', ALL = '*all', PLACES = '*places', LAST = 'dept_room_last';

  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => ymd(new Date());
  const plus = (date, days) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); return ymd(d); };
  const monday = date => plus(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
  const monthStart = date => `${date.slice(0, 7)}-01`;
  const monthEnd = date => { const d = new Date(`${monthStart(date)}T12:00:00`); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); };
  const gridStart = date => { const s = monthStart(date); return plus(s, -new Date(`${s}T12:00:00`).getDay()); };
  const short = date => `${Number(date.slice(5, 7))}.${Number(date.slice(8))}.`;
  const span = i => i.startDate === i.endDate ? short(i.startDate) : `${short(i.startDate)}~${short(i.endDate)}`;
  const schoolYear = date => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 3 ? 1 : 0); // 3월에 시작

  // 학생 정보로 보이면 저장 전에 한 번 묻는다. 모두 걸러낼 수는 없으므로 막지는 않는다.
  const STUDENT = [/\d{6}\s*-\s*[1-4]\d{6}/, /01\d[-\s.]?\d{3,4}[-\s.]?\d{4}/, /(^|\D)[1-6]\d{4}\s*[가-힣]{2,4}/, /\d\s*학년\s*\d+\s*반\s*\d+\s*번/,
    /(^|[\s,(])[김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국][가-힣]{2}\s?학생/];
  const confirmStudent = (...texts) => !texts.some(t => STUDENT.some(p => p.test(t))) || window.confirm('학생 이름, 학번, 연락처로 보이는 내용이 있습니다.\n\n부서실에는 학생 개인정보를 적지 않는 것이 안전합니다. 그래도 저장할까요?');

  let stops = [], roomStops = [], itemStop = null, school, members, depts, room, from, items, notices, checks, shared, range = 'week', month, oldNotices = false;
  const root = () => document.getElementById('dept-room');
  function stopRoom() { roomStops.forEach(s => s()); roomStops = []; if (itemStop) itemStop(); itemStop = null; if (bookingStop) bookingStop(); bookingStop = null; bookings = []; bookedFrom = ''; items = []; notices = []; checks = []; shared = []; overview = {}; overviewRun++; from = ''; room = ''; }
  function stopAll() { stops.forEach(s => s()); stops = []; stopRoom(); school = null; members = null; depts = null; places = []; }
  const live = fn => value => { if (root()) fn(value); else stopAll(); };
  const uid = () => net().user().uid;
  const me = () => (members || []).find(m => m.id === uid());
  const dept = () => (depts || []).find(d => d.id === room);
  const role = () => { const m = me(); return (m && m.depts[room]) || ''; };
  const canWrite = () => !!role() && !dept().archived;
  const canEdit = i => canWrite() && (role() === 'head' || i.authorUid === uid() || i.assigneeUid === uid());
  const nameOf = id => ((members || []).find(m => m.id === id) || {}).name || '나간 선생님';
  // 부서를 떠난 사람이 맡던 일은 '담당자 없음'으로 모아 부장이 다시 정하게 한다.
  const holder = (i, d = room) => { const m = (members || []).find(x => x.id === i.assigneeUid); return m && m.depts[d] ? m.id : ''; };

  async function run(button, work, done) {
    if (button) button.disabled = true;
    try {
      const ok = await work();
      if (ok && done) window.toast(done, 'success');
      return ok;
    } catch (error) { window.toast(error.message, 'error', 5000); return false; } finally { if (button) button.disabled = false; }
  }
  const card = (title, side, body) => `<section class="card settings-card mb-4"><div class="flex items-center justify-between gap-3 flex-wrap mb-3"><div class="settings-title">${title}</div><div class="flex gap-2 flex-wrap items-center">${side}</div></div>${body}</section>`;
  function message(title, text, button) {
    root().innerHTML = card(title, '', `<div class="settings-note">${text}</div>${button ? '<div class="settings-actions"><button class="btn btn-primary" id="dr-school">우리 학교로 가기</button></div>' : ''}`);
    const b = document.getElementById('dr-school');
    if (b) b.onclick = () => window.navigateTo('my_school');
  }

  async function render(container) {
    container.innerHTML = '<div class="page-wrap"><div class="page-header"><h1 class="page-header-title">부서실</h1></div><div id="dept-room"><div class="settings-note">불러오는 중…</div></div></div>';
  }

  async function init() {
    stopAll();
    month = monthStart(today()); oldNotices = false; day = today(); weekOf = '';
    const user = net().user(), id = user && user.uid;
    stops.push(window.firebase.auth().onAuthStateChanged(live(next => { if ((next && next.uid) !== id) init(); })));
    if (!user) return message('로그인이 필요합니다', '부서실은 학교에 가입한 선생님만 쓸 수 있습니다.');
    if (!user.emailVerified) return message('학교 가입이 필요합니다', '이메일 인증과 학교 가입을 먼저 해 주세요.', true);
    stops.push(net().watchMembership(live(m => {
      if (!m || m.status !== 'active') { closeSchool(); message('학교 가입이 필요합니다', '우리 학교에 가입하고 부서에 들어가면 부서실을 쓸 수 있습니다.', true); return; }
      if (school && school.schoolId === m.schoolId) return;
      closeSchool();
      openSchool(m);
    }), live(() => { closeSchool(); message('불러오지 못했습니다', '인터넷 연결을 확인한 뒤 다시 열어 주세요.'); })));
  }

  let schoolStops = [];
  function closeSchool() { schoolStops.forEach(s => s()); schoolStops = []; stopRoom(); school = null; members = null; depts = null; places = []; }
  function openSchool(m) {
    school = m;
    const closed = live(() => { closeSchool(); message(esc(m.schoolName), '지금은 학교 자료를 볼 수 없습니다. 계속되면 학교 관리자에게 문의해 주세요.', true); });
    schoolStops = [
      net().watchSchool(m.schoolId, () => {}, closed),
      net().watchMembers(m.schoolId, live(x => { members = x.sort(byName); arrange(); }), closed),
      net().watchSpecialRooms(m.schoolId, live(x => { places = x.sort(byName); if (room === PLACES) draw(); }), () => {}),
      net().watchDepartments(m.schoolId, live(x => { depts = x.sort((a, b) => KIND[a.kind] - KIND[b.kind] || byName(a, b)); arrange(); }), closed)
    ];
    stops.push(() => schoolStops.forEach(s => s()));
  }

  // 볼 수 있는 방만 보여 준다. 보관한 부서는 뒤로 보낸다.
  function rooms() {
    const m = me();
    return m ? depts.filter(d => m.depts[d.id] || (m.isLeader && !d.archived)).sort((a, b) => a.archived - b.archived || !!m.depts[b.id] - !!m.depts[a.id]) : [];
  }
  function arrange() {
    if (!members || !depts || !me()) return;
    const list = rooms(), last = localStorage.getItem(LAST), leader = me().isLeader;
    if (room === ALL && leader) { if (openIds() !== overviewIds) loadOverview(); return draw(); }
    if (room === PLACES) return draw();
    if (room === SCHOOL || list.some(d => d.id === room)) {
      // 같은 방에 있어도 부서원 여부가 바뀌면 '확인 필요' 구독이 달라지므로 다시 연다.
      if (room !== SCHOOL && !!role() !== checksOn) return enter(room);
      return draw();
    }
    enter(last === PLACES || list.some(d => d.id === last) ? last : leader ? ALL : (list[0] || { id: SCHOOL }).id);
  }

  // ── 교장·교감 모아보기 ──
  let overview = {}, overviewIds = '', overviewAt = 0, overviewRun = 0;
  const openIds = () => depts.filter(d => !d.archived).map(d => d.id).join();
  async function loadOverview() {
    const mine = ++overviewRun, schoolId = school.schoolId, start = [monday(today()), monthStart(today())].sort()[0];
    overview = {}; overviewIds = openIds(); overviewAt = 0;
    draw();
    const queue = overviewIds.split(',').filter(Boolean);
    // 부서가 많아도 한꺼번에 몰리지 않게 여섯 곳씩 읽고, 한 부서가 실패해도 나머지는 보여 준다.
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const id = queue.shift(), result = await net().overview(schoolId, id, start).catch(() => ({ failed: true }));
        // 기다리는 동안 권한이나 화면이 바뀌었으면 받은 내용을 버린다.
        if (mine !== overviewRun || room !== ALL || !root()) return;
        overview[id] = result;
        draw();
      }
    }));
    if (mine === overviewRun && room === ALL && root()) { overviewAt = Date.now(); draw(); }
  }
  function overviewCards() {
    const now = today(), [a, b] = period(), late = i => i.status !== 'done' && i.endDate < now;
    const open = depts.filter(d => !d.archived), rank = i => (late(i) ? 0 : i.status === 'done' ? 2 : 1);
    const head = card('모든 부서', `<span class="settings-note">${short(a)}~${short(b)}</span>${rangeButtons()}<button class="btn btn-secondary btn-sm" id="dr-reload"${overviewAt ? '' : ' disabled'}>${overviewAt ? '새로고침' : '읽는 중…'}</button>`,
      `<div class="settings-note">${overviewAt ? `${new Date(overviewAt).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}에 읽은 내용입니다. ` : ''}부서 이름을 누르면 그 부서실로 갑니다.</div>`);
    return head + `<div class="dr-all">${open.map(d => {
      const got = overview[d.id], title = `<button class="dr-link" data-room="${esc(d.id)}">${esc(d.name)}</button>`;
      const heads = members.filter(m => m.depts[d.id] === 'head').map(m => esc(m.name)).join(', ') || '미지정';
      if (!got || got.failed) return card(title, '', `<div class="settings-note">${got ? '불러오지 못했습니다. 새로고침해 주세요.' : '불러오는 중…'}</div>`);
      const list = got.items.filter(i => (i.startDate <= b && i.endDate >= a) || late(i)).sort((x, y) => rank(x) - rank(y) || byDate(x, y)), show = list.length > 6 ? list.slice(0, 5) : list;
      const count = (label, style, n) => (n ? `<span class="badge ${style}">${label} ${n}</span>` : '');
      const on = k => list.filter(i => !late(i) && i.status === k).length, notice = got.notices.find(n => !n.endDate || n.endDate >= now);
      return card(title, count('기한 지남', 'badge-danger', list.filter(late).length) + Object.keys(STATUS).map(k => count(STATUS[k][0], STATUS[k][1], on(k))).join(''),
        `<div class="settings-note mb-3">부장 ${heads}</div>${notice ? `<div class="mb-3"><span class="badge badge-gray">공지</span> ${esc(notice.title)}</div>` : ''}`
        + (show.map(i => `<div class="dr-line"><span class="badge ${late(i) ? 'badge-danger' : STATUS[i.status][1]}">${late(i) ? '기한 지남' : STATUS[i.status][0]}</span><span class="dr-name" title="${esc(i.title)}">${esc(i.title)}</span><span class="settings-note">${holder(i, d.id) ? esc(nameOf(i.assigneeUid)) : '담당자 없음'} · ${span(i)}</span></div>`).join('') || '<div class="settings-note">적어 둔 업무가 없습니다.</div>')
        + (list.length > show.length ? `<div class="settings-note" style="padding-top:6px">외 ${list.length - show.length}건</div>` : ''));
    }).join('') || '<div class="settings-note">아직 만들어진 부서가 없습니다.</div>'}</div>`;
  }

  // ── 특별실 예약 ──
  let places = [], bookings = [], day = '', weekOf = '', bookedFrom = '', bookingStop = null;
  const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
  const weekday = d => WEEKDAY[new Date(`${d}T12:00:00`).getDay()];
  const slotName = k => net().slots[k] || k;
  const slotOrder = k => Object.keys(net().slots).indexOf(k);
  const placeName = id => (places.find(p => p.id === id) || {}).name || '없어진 특별실';
  const isGone = id => !(members || []).some(m => m.id === id);
  const canCancel = b => b.uid === uid() || !!me().isManager || isGone(b.uid);
  // 오늘 이후의 예약은 늘 받고, 지난 주를 볼 때만 그만큼 더 받는다.
  function loadBookings(error) {
    const need = [monday(day), today()].sort()[0];
    if (bookedFrom && bookedFrom <= need) return;
    bookedFrom = need;
    const old = bookingStop;
    bookingStop = net().watchReservations(school.schoolId, need, live(x => { if (room === PLACES) { bookings = x; draw(); } }), error || (() => {}));
    if (old) old();
  }

  function cell(p, date, slot) {
    const b = bookings.find(x => x.roomId === p.id && x.date === date && x.slot === slot);
    if (b) return `<button class="dr-book${b.uid === uid() ? ' mine' : ''}" data-booking="${esc(b.id)}" title="${esc(`${nameOf(b.uid)} · ${b.purpose}`)}"><b>${esc(nameOf(b.uid))}</b><span>${esc(b.purpose)}</span></button>`;
    if (!p.slots.includes(slot) || date < today()) return '<span class="dr-none">–</span>';
    return `<button class="dr-book free" data-free="${esc(`${p.id}|${date}|${slot}`)}" aria-label="${esc(`${p.name} ${short(date)} ${slotName(slot)} 예약`)}">예약</button>`;
  }
  // 하루 보기는 가로가 특별실, 한 주 보기는 가로가 요일이다.
  function bookingCards() {
    const open = places.filter(p => !p.archived);
    if (!open.length) return card('특별실 예약', '', `<div class="settings-note">${me().isManager ? '아직 특별실이 없습니다. ‘우리 학교’에서 특별실을 만들어 주세요.' : '아직 특별실이 없습니다. 학교 관리자에게 만들어 달라고 해 주세요.'}</div>${me().isManager ? '<div class="settings-actions"><button class="btn btn-primary" id="dr-places">특별실 만들러 가기</button></div>' : ''}`);
    const one = open.find(p => p.id === weekOf);
    const start = monday(day), week = [0, 1, 2, 3, 4, 5, 6].map(n => plus(start, n)).filter((d, n) => n < 5 || d === day || bookings.some(b => b.date === d && one && b.roomId === one.id));
    const cols = one ? week.map(d => ({ p: one, date: d, head: `${weekday(d)} ${short(d)}` })) : open.map(p => ({ p, date: day, head: esc(p.name), note: p.note }));
    // 시간 설정에서 뺀 칸이라도 이미 잡힌 예약은 보여 줘야 취소할 수 있다.
    const slots = [...new Set(cols.flatMap(c => [...c.p.slots, ...bookings.filter(b => b.roomId === c.p.id && b.date === c.date).map(b => b.slot)]))].sort((a, b) => slotOrder(a) - slotOrder(b));
    const table = `<div style="overflow-x:auto"><table class="dr-board"><thead><tr><th scope="col">시간</th>${cols.map(c => `<th scope="col">${c.head}${c.note ? `<div class="settings-note">${esc(c.note)}</div>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${slots.map(s => `<tr><th scope="row">${slotName(s)}</th>${cols.map(c => `<td>${cell(c.p, c.date, s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const step = one ? 7 : 1;
    const board = card('특별실 예약', `<select class="input" id="dr-view" aria-label="보기" style="width:auto;min-height:34px"><option value="">하루 · 모든 특별실</option>${open.map(p => `<option value="${esc(p.id)}"${one && p.id === one.id ? ' selected' : ''}>한 주 · ${esc(p.name)}</option>`).join('')}</select>
      <button class="btn btn-secondary btn-sm" data-shift="${-step}" aria-label="${one ? '이전 주' : '이전 날'}">‹</button><input class="input" type="date" id="dr-date" value="${day}" aria-label="날짜" style="width:auto;min-height:34px"><button class="btn btn-secondary btn-sm" data-shift="${step}" aria-label="${one ? '다음 주' : '다음 날'}">›</button><button class="btn btn-secondary btn-sm" id="dr-today">오늘</button>`,
      `<div class="settings-note mb-3">${one ? `${short(week[0])}~${short(week[week.length - 1])}${one.note ? ` · ${esc(one.note)}` : ''}` : `${short(day)} (${weekday(day)})`} · 빈 칸의 ‘예약’을 누르세요. 예약한 칸을 누르면 내용을 보고 취소할 수 있습니다.</div>${table}`);
    const mine = bookings.filter(b => b.uid === uid() && b.date >= today()).sort((a, b) => a.date.localeCompare(b.date) || slotOrder(a.slot) - slotOrder(b.slot));
    return board + card(`내 예약 ${mine.length}건`, '', mine.map(b => `<div class="dr-row flex items-center justify-between gap-3 flex-wrap"><div><b>${esc(placeName(b.roomId))}</b> ${short(b.date)} (${weekday(b.date)}) ${slotName(b.slot)}<div class="settings-note">${esc(b.purpose)}</div></div><button class="btn btn-secondary btn-sm" data-cancel="${esc(b.id)}">예약 취소</button></div>`).join('') || '<div class="settings-note">앞으로 잡아 둔 예약이 없습니다.</div>');
  }

  async function cancelBooking(id, button) {
    const b = bookings.find(x => x.id === id);
    if (!b || !window.confirm(`${placeName(b.roomId)} ${short(b.date)} ${slotName(b.slot)} 예약을 취소할까요?${b.uid === uid() ? '' : `\n\n${nameOf(b.uid)} 선생님의 예약입니다.`}`)) return false;
    return run(button, () => net().cancelReservation(school.schoolId, id), '예약을 취소했습니다.');
  }

  function reserveForm(key) {
    const [roomId, date, slot] = key.split('|'), p = places.find(x => x.id === roomId), schoolId = school.schoolId;
    const taken = new Set(bookings.filter(b => b.roomId === roomId && b.date === date).map(b => b.slot));
    const free = Object.keys(net().slots).filter(k => p.slots.includes(k) && !taken.has(k));
    const modal = window.showModal(modalHtml(`${esc(p.name)} 예약`, `<div class="mb-3"><b>${short(date)} (${weekday(date)})</b>${p.note ? `<div class="settings-note">${esc(p.note)}</div>` : ''}</div>
      <fieldset style="border:0;padding:0;margin:0 0 12px"><legend style="margin-bottom:6px">시간 (여러 개 고를 수 있습니다)</legend><div class="flex flex-wrap gap-3">${free.map(k => `<label class="flex items-center gap-2"><input type="checkbox" name="dr-slot" value="${k}"${k === slot ? ' checked' : ''}> ${slotName(k)}</label>`).join('')}</div></fieldset>`
      + field('dr-purpose', '사용 목적 (같은 학교 선생님에게 보임)', '<input class="input" id="dr-purpose" maxlength="100" placeholder="예: 2학년 3반 과학 실험">'),
    '<button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="dr-save">예약하기</button>'));
    document.getElementById('dr-form').onsubmit = async e => {
      e.preventDefault();
      const slots = [...document.querySelectorAll('[name="dr-slot"]:checked')].map(x => x.value), purpose = val('dr-purpose');
      if (!slots.length) { window.toast('시간을 골라 주세요.', 'error'); return; }
      if (!purpose) { window.toast('사용 목적을 적어 주세요.', 'error'); return; }
      if (confirmStudent(purpose) && await run(document.getElementById('dr-save'), () => net().reserve(schoolId, roomId, date, slots, purpose), '예약했습니다.')) modal.close();
    };
  }

  function bookingView(id) {
    const b = bookings.find(x => x.id === id);
    if (!b) return;
    const modal = window.showModal(modalHtml(esc(placeName(b.roomId)), `<div class="mb-3"><b>${short(b.date)} (${weekday(b.date)}) ${slotName(b.slot)}</b></div><div class="settings-note mb-3">예약한 사람 ${esc(nameOf(b.uid))}</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(b.purpose)}</div>`,
      `<button type="button" class="btn btn-secondary" data-close>닫기</button>${canCancel(b) ? '<button type="button" class="btn btn-danger" id="dr-unbook">예약 취소</button>' : ''}`));
    const un = document.getElementById('dr-unbook');
    if (un) un.onclick = async () => { if (await cancelBooking(id, un)) modal.close(); };
  }

  let checksOn = false;
  function enter(id) {
    stopRoom();
    room = id;
    checksOn = false;
    localStorage.setItem(LAST, id);
    const gone = live(() => { if (room === id) { stopRoom(); room = ''; setTimeout(() => { if (root() && members && !room) arrange(); }, 800); } });
    if (id === ALL) { loadOverview(); return; }
    if (id === PLACES) { loadBookings(gone); draw(); return; }
    if (id !== SCHOOL) {
      roomStops.push(net().watchNotices(school.schoolId, id, live(x => { notices = x; draw(); }), gone));
      if (role()) { checksOn = true; roomStops.push(net().watchChecks(school.schoolId, id, live(x => { checks = x; draw(); }), gone)); }
    }
    loadItems(gone);
    draw();
  }
  function loadItems(error) {
    if (room === ALL) return;
    const need = [gridStart(month), monday(today()), monthStart(today())].sort()[0];
    if (from && from <= need) return;
    from = need;
    const old = itemStop, id = room;
    const take = key => live(x => { if (room === id) { if (key) items = x; else shared = x; draw(); } });
    itemStop = id === SCHOOL ? net().watchShared(school.schoolId, need, take(false), error || (() => {})) : net().watchItems(school.schoolId, id, need, take(true), error || (() => {}));
    if (old) old();
  }

  function draw() {
    if (!root() || !members || !depts || !room) return;
    const list = rooms(), d = dept();
    const tabs = `<div class="dr-tabs" role="tablist">${me() && me().isLeader ? `<button role="tab" aria-selected="${room === ALL}" class="btn btn-sm ${room === ALL ? 'btn-primary' : 'btn-secondary'}" data-room="${ALL}">모든 부서</button>` : ''}${list.map(x => `<button role="tab" aria-selected="${x.id === room}" class="btn btn-sm ${x.id === room ? 'btn-primary' : 'btn-secondary'}" data-room="${esc(x.id)}">${esc(x.name)}${x.archived ? ' (보관)' : ''}</button>`).join('')}<button role="tab" aria-selected="${room === SCHOOL}" class="btn btn-sm ${room === SCHOOL ? 'btn-primary' : 'btn-secondary'}" data-room="${SCHOOL}">학교 전체 일정</button><button role="tab" aria-selected="${room === PLACES}" class="btn btn-sm ${room === PLACES ? 'btn-primary' : 'btn-secondary'}" data-room="${PLACES}">특별실 예약</button></div>`;
    if (room === ALL) root().innerHTML = tabs + overviewCards();
    else if (room === PLACES) root().innerHTML = tabs + bookingCards();
    else if (room === SCHOOL) {
      root().innerHTML = tabs + (list.length ? '' : '<div class="settings-note mb-3">아직 들어간 부서가 없습니다. 학교 관리자나 부장 선생님께 부서에 넣어 달라고 해 주세요.</div>') + calendar();
    } else {
      const note = d.archived ? '보관한 부서입니다. 지난 기록만 볼 수 있습니다.' : role() ? '' : '교장·교감 선생님은 보기만 할 수 있습니다.';
      root().innerHTML = tabs + (note ? `<div class="settings-note mb-3">${note}</div>` : '') + noticeCard() + checkCard() + workCard() + calendar();
    }
    bind();
  }

  function noticeCard() {
    const now = today(), time = n => (n.createdAt ? n.createdAt.toMillis() : Infinity);
    const active = notices.filter(n => !n.endDate || n.endDate >= now), old = notices.filter(n => n.endDate && n.endDate < now);
    const view = (oldNotices ? old : active).sort((a, b) => time(b) - time(a)), head = role() === 'head' && canWrite();
    return card('부서 공지', (old.length || oldNotices ? `<button class="btn btn-secondary btn-sm" id="dr-old">${oldNotices ? '지금 공지 보기' : `지난 공지 ${old.length}건`}</button>` : '') + (head ? '<button class="btn btn-primary btn-sm" id="dr-notice">공지 쓰기</button>' : ''),
      view.map(n => `<div class="dr-row"><div class="flex justify-between gap-3"><b>${esc(n.title)}</b>${head ? `<button class="btn btn-secondary btn-xs" data-notice="${esc(n.id)}">고치기</button>` : ''}</div>
        ${n.body ? `<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px">${esc(n.body)}</div>` : ''}<div class="settings-note" style="margin-top:4px">${esc(nameOf(n.authorUid))}${n.createdAt ? ` · ${short(ymd(n.createdAt.toDate()))}` : ''}${n.endDate ? ` · ${short(n.endDate)}까지 게시` : ''}</div></div>`).join('') || `<div class="settings-note">${oldNotices ? '지난 공지가 없습니다.' : '올라온 공지가 없습니다.'}</div>`);
  }

  function checkCard() {
    const list = checks.map(c => ({ ...c, item: items.find(i => i.id === c.id) })).filter(c => c.item);
    if (!list.length) return '';
    return card(`확인 필요 ${list.length}건`, '<span class="settings-note">부서원에게만 보입니다</span>', list.map(c => `<div class="dr-row flex items-center justify-between gap-3 flex-wrap"><div style="min-width:0"><button class="dr-task" data-item="${esc(c.id)}" style="padding:2px 0"><b>${esc(c.item.title)}</b> <span class="settings-note">${span(c.item)}</span></button>
      <div style="overflow-wrap:anywhere">${esc(c.note)}</div><div class="settings-note">${esc(nameOf(c.authorUid))}</div></div>${canWrite() && (role() === 'head' || c.authorUid === uid()) ? `<button class="btn btn-primary btn-sm" data-checked="${esc(c.id)}">${role() === 'head' ? '확인했습니다' : '표시 지우기'}</button>` : ''}</div>`).join(''));
  }

  function period() {
    const now = today(), a = range === 'week' ? monday(now) : monthStart(now);
    return [a, range === 'week' ? plus(a, 6) : monthEnd(now)];
  }
  const rangeButtons = () => `<div class="seg"><button data-range="week" class="${range === 'week' ? 'active' : ''}">이번 주</button><button data-range="month" class="${range === 'month' ? 'active' : ''}">이번 달</button></div>`;
  function workCard() {
    const now = today(), [a, b] = period();
    const late = i => i.status !== 'done' && i.endDate < now;
    // 기간이 지났어도 끝나지 않은 일은 놓치지 않도록 계속 보여 준다.
    const list = items.filter(i => (i.startDate <= b && i.endDate >= a) || late(i)).sort(byDate);
    const people = [...members.filter(m => m.depts[room]).sort((x, y) => (y.depts[room] === 'head') - (x.depts[room] === 'head') || byName(x, y)), ...(list.some(i => !holder(i)) ? [{ id: '', name: '담당자 없음', depts: {} }] : [])];
    const row = i => `<button class="dr-task" data-item="${esc(i.id)}"><span class="badge ${late(i) ? 'badge-danger' : STATUS[i.status][1]}">${late(i) ? '기한 지남' : STATUS[i.status][0]}</span><span class="dr-name">${esc(i.title)}</span><span class="settings-note">${span(i)}</span></button>`;
    return card('업무 현황', `<span class="settings-note">${short(a)}~${short(b)}</span>${rangeButtons()}`,
      `<div class="dr-people">${people.map(p => { const own = list.filter(i => holder(i) === p.id); return `<div><b>${esc(p.name)}</b>${p.depts[room] === 'head' ? '<div class="settings-note">부장</div>' : ''}</div><div>${own.map(row).join('') || '<span class="settings-note" style="padding:5px 8px">적어 둔 업무가 없습니다.</span>'}</div>`; }).join('')}</div>`);
  }

  function calendar() {
    const all = room === SCHOOL, start = gridStart(month), end = monthEnd(month), source = (all ? shared : items).slice().sort(byDate);
    const deptName = id => (depts.find(d => d.id === id) || {}).name || '';
    const flagged = new Set(checks.map(c => c.id)), write = !all && canWrite();
    let cells = ['일', '월', '화', '수', '목', '금', '토'].map(x => `<div class="dr-dow">${x}</div>`).join('');
    for (let day = start, n = 0; n < 42 && (n % 7 || day <= end); n++, day = plus(day, 1)) {
      const on = source.filter(i => i.startDate <= day && i.endDate >= day), show = on.length > 4 ? on.slice(0, 3) : on;
      cells += `<div class="dr-day${day.slice(0, 7) === month.slice(0, 7) ? '' : ' out'}${day === today() ? ' today' : ''}">${write ? `<button class="dr-num" data-day="${day}" title="이 날에 일정 추가" aria-label="${short(day)}에 일정 추가">${Number(day.slice(8))}</button>` : `<span class="dr-num" style="display:inline-block;text-align:center;line-height:26px">${Number(day.slice(8))}</span>`}
        ${show.map(i => all ? `<div class="dr-chip" title="${esc(`${deptName(i.deptId)}: ${i.title}`)}">${esc(i.title)} · ${esc(deptName(i.deptId))}</div>` : `<button class="dr-chip${flagged.has(i.id) ? ' check' : i.status === 'done' ? ' done' : ''}" data-item="${esc(i.id)}" title="${esc(i.title)}">${esc(i.title)}</button>`).join('')}
        ${on.length > show.length ? `<button class="dr-chip" data-more="${day}" style="background:none">+${on.length - show.length}개 더</button>` : ''}</div>`;
    }
    return card(all ? '학교 전체 일정' : '부서 캘린더', `<button class="btn btn-secondary btn-sm" data-move="-1" aria-label="이전 달">‹</button><b>${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월</b><button class="btn btn-secondary btn-sm" data-move="1" aria-label="다음 달">›</button>${write ? '<button class="btn btn-primary btn-sm" id="dr-add">일정·업무 적기</button>' : ''}`,
      `<div class="settings-note mb-3">${all ? '각 부서의 부장이 학교 전체에 공개한 일정입니다.' : write ? '부서원 누구나 적을 수 있습니다. 개인 일정은 여기에 나오지 않습니다.' : '부서가 함께 쓰는 일정입니다.'}</div><div class="dr-cal">${cells}</div>`);
  }

  function bind() {
    const on = (attr, fn) => root().querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b.dataset[attr], b); });
    on('room', id => { if (id !== room) { oldNotices = false; enter(id); } });
    on('range', r => { range = r; draw(); });
    on('move', n => { const d = new Date(`${month}T12:00:00`); d.setMonth(d.getMonth() + Number(n)); month = ymd(d); loadItems(); draw(); });
    on('day', day => itemForm(null, day));
    on('item', id => itemView(items.find(i => i.id === id)));
    on('more', moreView);
    on('notice', id => noticeForm(notices.find(n => n.id === id)));
    on('checked', (id, b) => run(b, () => net().remove(school.schoolId, room, 'checks', id), '확인 표시를 지웠습니다.'));
    on('free', reserveForm);
    on('booking', bookingView);
    on('cancel', cancelBooking);
    const show = next => { if (next) { day = next; loadBookings(); } draw(); };
    on('shift', n => show(plus(day, Number(n))));
    const date = document.getElementById('dr-date'), view = document.getElementById('dr-view');
    if (date) date.onchange = () => show(date.value);
    if (view) view.onchange = () => { weekOf = view.value; draw(); };
    const click = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    click('dr-today', () => show(today()));
    click('dr-places', () => window.navigateTo('my_school'));
    click('dr-reload', loadOverview);
    click('dr-old', () => { oldNotices = !oldNotices; draw(); });
    click('dr-notice', () => noticeForm(null));
    click('dr-add', () => itemForm(null, month.slice(0, 7) === today().slice(0, 7) ? today() : month));
  }

  const modalHtml = (title, body, foot) => `<div class="modal-header"><div class="modal-title">${title}</div><button class="modal-close" data-close aria-label="닫기">×</button></div><form id="dr-form"><div class="modal-body" style="max-height:62vh;overflow:auto">${body}</div><div class="modal-footer">${foot}</div></form>`;
  const field = (id, label, input) => `<div class="form-row"><label for="${id}">${label}</label>${input}</div>`;
  const val = id => document.getElementById(id).value.trim();
  // 창을 열어 둔 사이 다른 방으로 바뀌어도 원래 방에 저장한다.
  const place = () => [school.schoolId, room];

  function noticeForm(n) {
    const at = place();
    const modal = window.showModal(modalHtml(n ? '공지 고치기' : '공지 쓰기', field('dr-title', '제목', `<input class="input" id="dr-title" maxlength="100" value="${esc(n ? n.title : '')}">`)
      + field('dr-body', '내용', `<textarea class="input" id="dr-body" maxlength="5000" style="min-height:140px;resize:vertical">${esc(n ? n.body : '')}</textarea>`)
      + field('dr-until', '게시 마지막 날 (비워 두면 계속)', `<input class="input" id="dr-until" type="date" value="${esc(n ? n.endDate : '')}">`),
      `${n ? '<button type="button" class="btn btn-danger" id="dr-delete">지우기</button>' : ''}<button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="dr-save">${n ? '저장' : '올리기'}</button>`));
    document.getElementById('dr-form').onsubmit = async e => {
      e.preventDefault();
      const data = { title: val('dr-title'), body: val('dr-body'), endDate: val('dr-until') };
      if (!data.title) { window.toast('제목을 적어 주세요.', 'error'); return; }
      if (confirmStudent(data.title, data.body) && await run(document.getElementById('dr-save'), () => net().saveNotice(...at, n && n.id, data), n ? '저장했습니다.' : '공지를 올렸습니다.')) modal.close();
    };
    const del = document.getElementById('dr-delete');
    if (del) del.onclick = async () => { if (window.confirm('이 공지를 지울까요? 되돌릴 수 없습니다.') && await run(del, () => net().remove(...at, 'notices', n.id), '지웠습니다.')) modal.close(); };
  }

  function moreView(day) {
    const modal = window.showModal(`<div class="modal-header"><div class="modal-title">${short(day)} 일정</div><button class="modal-close" data-close aria-label="닫기">×</button></div><div class="modal-body" style="max-height:60vh;overflow:auto">${(room === SCHOOL ? shared : items).filter(i => i.startDate <= day && i.endDate >= day).sort(byDate).map(i => room === SCHOOL
      ? `<div class="dr-row">${esc(i.title)} <span class="settings-note">${esc((depts.find(d => d.id === i.deptId) || {}).name)}</span></div>` : `<button class="dr-task" data-pick="${esc(i.id)}"><span class="badge ${STATUS[i.status][1]}">${STATUS[i.status][0]}</span><span class="dr-name">${esc(i.title)}</span></button>`).join('')}</div>`);
    modal.el.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => { modal.close(); itemView(items.find(i => i.id === b.dataset.pick)); }; });
  }

  function itemView(i) {
    if (!i) return;
    if (canEdit(i)) { itemForm(i); return; }
    const at = place(), flagged = checks.some(c => c.id === i.id);
    const modal = window.showModal(modalHtml(esc(i.title), `<div class="mb-3"><span class="badge ${STATUS[i.status][1]}">${STATUS[i.status][0]}</span> ${span(i)}</div><div class="settings-note mb-3">담당 ${holder(i) ? esc(nameOf(i.assigneeUid)) : '없음'} · 적은 사람 ${esc(nameOf(i.authorUid))}</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(i.memo)}</div>`
      + (canWrite() && !flagged ? field('dr-note', '부장님께 확인 요청', '<input class="input" id="dr-note" maxlength="500" placeholder="예: 신청 마감이 다음 주입니다">') : ''),
      `<button type="button" class="btn btn-secondary" data-close>닫기</button>${canWrite() && !flagged ? '<button class="btn btn-primary" id="dr-save">확인 필요 달기</button>' : ''}`));
    document.getElementById('dr-form').onsubmit = async e => {
      e.preventDefault();
      if (!document.getElementById('dr-note')) return;
      const note = val('dr-note');
      if (confirmStudent(note) && await run(document.getElementById('dr-save'), () => net().addCheck(...at, i.id, note), '부장님께 보이도록 표시했습니다.')) modal.close();
    };
  }

  function itemForm(i, day) {
    const at = place(), head = role() === 'head', flagged = i && checks.some(c => c.id === i.id), people = members.filter(m => m.depts[room]);
    const known = i ? holder(i) : (head ? '' : uid());
    const modal = window.showModal(modalHtml(i ? '일정·업무 고치기' : '일정·업무 적기',
      field('dr-title', '무슨 일인가요', `<input class="input" id="dr-title" maxlength="100" value="${esc(i ? i.title : '')}" placeholder="예: 교내 연수 계획서 제출">`)
      + `<div class="form-row row-2"><div><label for="dr-start">시작</label><input class="input" id="dr-start" type="date" value="${esc(i ? i.startDate : day)}"></div><div><label for="dr-end">끝 (마감)</label><input class="input" id="dr-end" type="date" value="${esc(i ? i.endDate : day)}"></div></div>`
      + `<div class="form-row row-2"><div><label for="dr-who">담당</label><select class="input" id="dr-who"><option value="">담당자 없음 (부서 일정)</option>${people.map(m => `<option value="${esc(m.id)}"${m.id === known ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
        <div><label for="dr-status">상태</label><select class="input" id="dr-status">${Object.keys(STATUS).map(k => `<option value="${k}"${i && i.status === k ? ' selected' : ''}>${STATUS[k][0]}</option>`).join('')}</select></div></div>`
      + field('dr-memo', '메모 (부서원과 교장·교감에게 보임)', `<textarea class="input" id="dr-memo" maxlength="2000" style="min-height:80px;resize:vertical">${esc(i ? i.memo : '')}</textarea>`)
      + (head ? `<label class="flex items-center gap-2 mb-3"><input type="checkbox" id="dr-shared"${i && i.shared ? ' checked' : ''}> 학교 전체 일정에 공개 (제목과 날짜만)</label>` : '')
      + (!head && !flagged ? `<label class="flex items-center gap-2 mb-3"><input type="checkbox" id="dr-flag"> 부장님께 확인 필요 표시</label><input class="input" id="dr-note" maxlength="500" placeholder="부장님께 남길 말 (부서원에게만 보임)" aria-label="부장님께 남길 말" hidden>` : '')
      + (i ? `<div class="settings-note">적은 사람 ${esc(nameOf(i.authorUid))}</div>` : ''),
      `${i ? '<button type="button" class="btn btn-danger" id="dr-delete">지우기</button>' : ''}<button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" id="dr-save">저장</button>`));
    const flag = document.getElementById('dr-flag'), start = document.getElementById('dr-start'), end = document.getElementById('dr-end');
    if (flag) flag.onchange = () => { document.getElementById('dr-note').hidden = !flag.checked; };
    start.onchange = () => { if (start.value && end.value < start.value) end.value = start.value; };
    document.getElementById('dr-form').onsubmit = async e => {
      e.preventDefault();
      const data = { title: val('dr-title'), memo: val('dr-memo'), startDate: start.value, endDate: end.value, assigneeUid: val('dr-who'), status: val('dr-status') };
      if (!data.title) { window.toast('무슨 일인지 적어 주세요.', 'error'); return; }
      if (!data.startDate || !data.endDate || data.startDate > data.endDate) { window.toast('시작 날짜와 끝 날짜를 확인해 주세요.', 'error'); return; }
      data.schoolYear = schoolYear(data.startDate);
      if (head) data.shared = document.getElementById('dr-shared').checked; else if (!i) data.shared = false;
      const note = flag && flag.checked ? val('dr-note') : undefined;
      if (confirmStudent(data.title, data.memo, note || '') && await run(document.getElementById('dr-save'), () => net().saveItem(...at, i && i.id, data, note), '저장했습니다.')) modal.close();
    };
    const del = document.getElementById('dr-delete');
    if (del) del.onclick = async () => { if (window.confirm('이 일정을 지울까요? 되돌릴 수 없습니다.') && await run(del, () => net().remove(...at, 'items', i.id), '지웠습니다.')) modal.close(); };
  }

  window.registerPage('dept_room', { render, init });
})();
