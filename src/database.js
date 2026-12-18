const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const Database = require('better-sqlite3');

const DB_PATH = path.join(app.getPath('userData'), 'teacher_app.db');
const USER_DB_DIR = path.join(app.getPath('userData'), 'user-databases');

function sanitizeUserId(userId = '') {
  return String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96) || 'default';
}

function getDbPathForUser(userId = '') {
  if (!userId) return DB_PATH;
  return path.join(USER_DB_DIR, `teacher_app_${sanitizeUserId(userId)}.db`);
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(String(value || '{}'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

class AppDatabase {
  constructor(options = {}) {
    this.userId = options.userId || '';
    this.dbPath = options.dbPath || getDbPathForUser(this.userId);
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    // WAL에서는 NORMAL로도 파일이 깨지지 않으며, 저장할 때마다 디스크 동기화를 기다리지 않아 훨씬 빠르다.
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    AppDatabase.cacheStatements(this.db);
    this._init();
  }

  // 같은 SQL을 부를 때마다 다시 해석하지 않도록 준비된 문장을 재사용한다.
  // (설정 읽기·쓰기처럼 자주 불리는 쿼리가 많아 체감 속도에 영향이 크다.)
  static cacheStatements(connection) {
    const prepare = connection.prepare.bind(connection);
    const cache = new Map();
    connection.prepare = (sql) => {
      let statement = cache.get(sql);
      if (!statement) {
        statement = prepare(sql);
        if (cache.size >= 500) cache.clear();
        cache.set(sql, statement);
      }
      return statement;
    };
    return connection;
  }

  static snapshotFile(source, destination) {
    const connection = new Database(source, { readonly: true, fileMustExist: true });
    try { connection.prepare('VACUUM INTO ?').run(destination); }
    finally { connection.close(); }
  }

  static getDefaultPath() {
    return DB_PATH;
  }

  static getPathForUser(userId = '') {
    return getDbPathForUser(userId);
  }

  static getUserDatabaseDir() {
    return USER_DB_DIR;
  }

  static clearGradeDataAtPath(dbPath) {
    if (!dbPath || !fs.existsSync(dbPath)) return { path: dbPath, changes: {} };
    const externalDb = new Database(dbPath);
    try {
      externalDb.pragma('foreign_keys = ON');
      return AppDatabase._clearGradeTables(externalDb, dbPath);
    } finally {
      try { externalDb.close(); } catch (_) {}
    }
  }

  static _clearGradeTables(sqliteDb, dbPath = '') {
    const tables = ['grade_scores', 'grade_columns', 'career_records'];
    const changes = {};
    const tableExists = sqliteDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?");
    const clearAll = sqliteDb.transaction(() => {
      for (const table of tables) {
        if (!tableExists.get(table)) {
          changes[table] = 0;
          continue;
        }
        changes[table] = sqliteDb.prepare(`DELETE FROM ${table}`).run().changes || 0;
      }
    });
    clearAll();
    try { sqliteDb.pragma('wal_checkpoint(TRUNCATE)'); } catch (_) {}
    return {
      path: dbPath,
      changes,
      total: Object.values(changes).reduce((sum, count) => sum + (Number(count) || 0), 0)
    };
  }

  _init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS google_deletions (
        kind TEXT NOT NULL,
        remote_id TEXT NOT NULL,
        PRIMARY KEY(kind, remote_id)
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        number INTEGER NOT NULL,
        name TEXT NOT NULL,
        gender TEXT DEFAULT '',
        birth_date TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        parent_phone TEXT DEFAULT '',
        address TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        period INTEGER DEFAULT 0,
        status TEXT DEFAULT '출석',
        category TEXT DEFAULT '출석',
        reason TEXT DEFAULT '',
        note TEXT DEFAULT '',
        UNIQUE(student_id, date, period),
        FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS counseling (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER,
        date TEXT NOT NULL,
        type TEXT DEFAULT '개인',
        content TEXT DEFAULT '',
        result TEXT DEFAULT '',
        follow_up TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER,
        date TEXT NOT NULL,
        subject TEXT DEFAULT '',
        content TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS lessons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        subject TEXT DEFAULT '',
        period INTEGER DEFAULT 1,
        topic TEXT DEFAULT '',
        content TEXT DEFAULT '',
        homework TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS assessments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        subject TEXT DEFAULT '',
        type TEXT DEFAULT '수행',
        date TEXT DEFAULT '',
        max_score REAL DEFAULT 100,
        weight REAL DEFAULT 1,
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS assessment_scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        assessment_id INTEGER NOT NULL,
        student_id INTEGER NOT NULL,
        score REAL DEFAULT 0,
        note TEXT DEFAULT '',
        UNIQUE(assessment_id, student_id),
        FOREIGN KEY(assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
        FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS submissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        subject TEXT DEFAULT '',
        due_date TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS submission_status (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        submission_id INTEGER NOT NULL,
        student_id INTEGER NOT NULL,
        submitted INTEGER DEFAULT 0,
        submitted_at TEXT DEFAULT '',
        note TEXT DEFAULT '',
        UNIQUE(submission_id, student_id),
        FOREIGN KEY(submission_id) REFERENCES submissions(id) ON DELETE CASCADE,
        FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS todos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        deadline TEXT DEFAULT '',
        priority TEXT DEFAULT '보통',
        category TEXT DEFAULT '기타',
        is_done INTEGER DEFAULT 0,
        is_ai_generated INTEGER DEFAULT 0,
        source_text TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ddays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        target_date TEXT NOT NULL,
        color TEXT DEFAULT '#6366f1',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS timetable (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day_of_week INTEGER NOT NULL,
        period INTEGER NOT NULL,
        subject TEXT DEFAULT '',
        teacher TEXT DEFAULT '',
        room TEXT DEFAULT '',
        is_my_class INTEGER DEFAULT 0,
        UNIQUE(day_of_week, period)
      );
      CREATE TABLE IF NOT EXISTS daily_memo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE,
        content TEXT DEFAULT '',
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS career_records (
        id TEXT PRIMARY KEY,
        record_type TEXT DEFAULT 'current',
        record_type_label TEXT DEFAULT '현학생',
        graduation_year INTEGER DEFAULT 0,
        name TEXT DEFAULT '',
        grade_level TEXT DEFAULT '',
        class_group TEXT DEFAULT '',
        school_number TEXT DEFAULT '',
        class_name TEXT DEFAULT '',
        grade_average REAL DEFAULT 0,
        attendance TEXT DEFAULT '',
        certificates TEXT DEFAULT '[]',
        desired_company TEXT DEFAULT '',
        desired_role TEXT DEFAULT '',
        employment_company TEXT DEFAULT '',
        employment_role TEXT DEFAULT '',
        region TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS grade_columns (
        id TEXT PRIMARY KEY,
        name TEXT DEFAULT '',
        max_score REAL DEFAULT 100,
        sort_order INTEGER DEFAULT 0,
        payload TEXT DEFAULT '{}',
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS grade_scores (
        id TEXT PRIMARY KEY,
        column_id TEXT NOT NULL,
        student_key TEXT NOT NULL,
        student_number INTEGER DEFAULT 0,
        student_name TEXT DEFAULT '',
        score REAL DEFAULT 0,
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(column_id, student_key)
      );
    `);
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_attendance_date     ON attendance(date);
      CREATE INDEX IF NOT EXISTS idx_attendance_student  ON attendance(student_id);
      CREATE INDEX IF NOT EXISTS idx_counseling_student  ON counseling(student_id);
      CREATE INDEX IF NOT EXISTS idx_counseling_date     ON counseling(date);
      CREATE INDEX IF NOT EXISTS idx_observations_student ON observations(student_id);
      CREATE INDEX IF NOT EXISTS idx_lessons_date        ON lessons(date);
      CREATE INDEX IF NOT EXISTS idx_todos_is_done       ON todos(is_done);
      CREATE INDEX IF NOT EXISTS idx_daily_memo_date     ON daily_memo(date);
      CREATE INDEX IF NOT EXISTS idx_grade_scores_column ON grade_scores(column_id);
    `);
    // 학생이 낸 보고서(과제·수행평가 산출물). 원본 파일은 두지 않고 뽑아낸 글만 저장한다.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS student_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        subject TEXT DEFAULT '',
        title TEXT DEFAULT '',
        date TEXT DEFAULT '',
        source_type TEXT DEFAULT 'text',
        file_name TEXT DEFAULT '',
        content TEXT DEFAULT '',
        teacher_note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_student_reports_student ON student_reports(student_id);
    `);
    // 클라우드 AI로 보낼 때 쓰는 보고서 요지(PC 안 로컬 AI가 만든 것). 본문이 바뀌면 summary_hash가 달라져 다시 만든다.
    try { this.db.exec("ALTER TABLE student_reports ADD COLUMN summary TEXT DEFAULT ''"); } catch (_) {}
    try { this.db.exec("ALTER TABLE student_reports ADD COLUMN summary_hash TEXT DEFAULT ''"); } catch (_) {}
    this._ensureTodoCalendarColumn();
    this._ensureCounselingColumns();
    this._ensureClassGroupColumns();
  }

  _ensureClassGroupColumns() {
    try { this.db.exec("ALTER TABLE students ADD COLUMN class_group TEXT DEFAULT ''"); } catch (_) {}
    try { this.db.exec("ALTER TABLE assessments ADD COLUMN class_group TEXT DEFAULT ''"); } catch (_) {}
  }

  _ensureTodoCalendarColumn() {
    try { this.db.exec('ALTER TABLE todos ADD COLUMN gcal_event_id TEXT'); } catch (_) {}
    try { this.db.exec('ALTER TABLE todos ADD COLUMN google_task_id TEXT'); } catch (_) {}
    try { this.db.exec("ALTER TABLE todos ADD COLUMN updated_at TEXT DEFAULT ''"); } catch (_) {}
    try { this.db.exec("ALTER TABLE todos ADD COLUMN google_dirty INTEGER DEFAULT 0"); } catch (_) {}
  }

  _ensureCounselingColumns() {
    const columns = {
      topic: "TEXT DEFAULT ''",
      teacher_role: "TEXT DEFAULT '담임교사'",
      domain: "TEXT DEFAULT ''",
      summary: "TEXT DEFAULT ''",
      mood: "TEXT DEFAULT ''",
      risk_level: "TEXT DEFAULT '낮음'",
      risk_flags: "TEXT DEFAULT ''",
      next_action: "TEXT DEFAULT ''",
      next_date: "TEXT DEFAULT ''",
      status: "TEXT DEFAULT '진행'",
      confidential_note: "TEXT DEFAULT ''",
      updated_at: "TEXT DEFAULT ''"
    };
    Object.keys(columns).forEach((name) => {
      try {
        this.db.exec(`ALTER TABLE counseling ADD COLUMN ${name} ${columns[name]}`);
      } catch (_) {}
    });
  }

  getPath() {
    return this.dbPath;
  }

  async backupTo(targetPath) {
    await this.db.backup(targetPath);
    return targetPath;
  }

  close() {
    this.db.close();
  }

  getSetting(key, def = '') {
    const row = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return row ? row.value : def;
  }

  setSetting(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(key, String(value));
    return true;
  }

  getAllSettings() {
    const rows = this.db.prepare('SELECT key,value FROM settings').all();
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  getStudents() {
    return this.db.prepare('SELECT * FROM students ORDER BY number').all();
  }

  getCareerRecords() {
    const rows = this.db.prepare(`
      SELECT * FROM career_records
      ORDER BY graduation_year DESC, name COLLATE NOCASE
    `).all();
    return rows.map((row) => ({
      id: row.id,
      recordType: row.record_type || 'current',
      recordTypeLabel: row.record_type_label || (row.record_type === 'graduate' ? '졸업생' : '현학생'),
      graduationYear: row.graduation_year || '',
      name: row.name || '',
      gradeLevel: row.grade_level || '',
      classGroup: row.class_group || '',
      schoolNumber: row.school_number || '',
      className: row.class_name || '',
      gradeAverage: row.grade_average || 0,
      attendance: row.attendance || '',
      certificates: parseJsonArray(row.certificates),
      desiredCompany: row.desired_company || '',
      desiredRole: row.desired_role || '',
      employmentCompany: row.employment_company || '',
      employmentRole: row.employment_role || '',
      region: row.region || '',
      note: row.note || '',
      createdAt: row.created_at || '',
      updatedAt: row.updated_at || ''
    }));
  }

  getGradeColumns() {
    return this.db.prepare('SELECT * FROM grade_columns ORDER BY sort_order, name').all().map((row) => {
      const payload = parseJsonObject(row.payload);
      return Object.assign({}, payload, {
        id: row.id,
        name: row.name || payload.name || '',
        max_score: row.max_score || payload.max_score || 100,
        sort_order: row.sort_order || payload.sort_order || 0
      });
    });
  }

  saveGradeColumns(columns = []) {
    const replaceAll = this.db.transaction((items) => {
      this.db.prepare('DELETE FROM grade_columns').run();
      const insert = this.db.prepare(
        'INSERT INTO grade_columns(id,name,max_score,sort_order,payload,updated_at) VALUES(?,?,?,?,?,datetime("now"))'
      );
      (Array.isArray(items) ? items : []).forEach((item, index) => {
        const id = String(item.id || `grade_col_${Date.now()}_${index}`);
        insert.run(
          id,
          item.name || item.title || '',
          Number(item.max_score) || 100,
          Number(item.sort_order) || index,
          JSON.stringify(Object.assign({}, item, { id }))
        );
      });
    });
    replaceAll(columns);
    return true;
  }

  getGradeScores() {
    return this.db.prepare('SELECT * FROM grade_scores ORDER BY student_number, student_name').all().map((row) => ({
      id: row.id,
      column_id: row.column_id,
      student_key: row.student_key,
      student_number: row.student_number,
      student_name: row.student_name,
      score: row.score,
      updatedAt: row.updated_at
    }));
  }

  setGradeScore(payload = {}) {
    const columnId = String(payload.column_id || '');
    const studentKey = String(payload.student_key || '');
    if (!columnId || !studentKey) throw new Error('성적 정보가 올바르지 않습니다.');
    const id = `${encodeURIComponent(studentKey)}_${encodeURIComponent(columnId)}`;
    if (payload.score === null || payload.score === undefined || payload.score === '') {
      this.db.prepare('DELETE FROM grade_scores WHERE id=?').run(id);
      return true;
    }
    const score = Number(payload.score);
    if (!Number.isFinite(score) || score < 0) throw new Error('점수는 0 이상의 숫자여야 합니다.');
    this.db.prepare(`
      INSERT INTO grade_scores(id,column_id,student_key,student_number,student_name,score,updated_at)
      VALUES(?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        student_number=excluded.student_number,
        student_name=excluded.student_name,
        score=excluded.score,
        updated_at=datetime('now')
    `).run(id, columnId, studentKey, Number(payload.student_number) || 0, payload.student_name || '', score);
    return true;
  }

  saveCareerRecord(record = {}) {
    const id = String(record.id || `career_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const recordType = record.recordType === 'graduate' ? 'graduate' : 'current';
    const certificates = Array.isArray(record.certificates) ? record.certificates.map(String).filter(Boolean) : [];
    this.db.prepare(`
      INSERT INTO career_records(
        id, record_type, record_type_label, graduation_year, name, grade_level, class_group,
        school_number, class_name, grade_average, attendance, certificates, desired_company,
        desired_role, employment_company, employment_role, region, note, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        record_type=excluded.record_type,
        record_type_label=excluded.record_type_label,
        graduation_year=excluded.graduation_year,
        name=excluded.name,
        grade_level=excluded.grade_level,
        class_group=excluded.class_group,
        school_number=excluded.school_number,
        class_name=excluded.class_name,
        grade_average=excluded.grade_average,
        attendance=excluded.attendance,
        certificates=excluded.certificates,
        desired_company=excluded.desired_company,
        desired_role=excluded.desired_role,
        employment_company=excluded.employment_company,
        employment_role=excluded.employment_role,
        region=excluded.region,
        note=excluded.note,
        updated_at=datetime('now')
    `).run(
      id,
      recordType,
      recordType === 'graduate' ? '졸업생' : '현학생',
      Number(record.graduationYear) || new Date().getFullYear(),
      record.name || '',
      record.gradeLevel || '',
      record.classGroup || '',
      record.schoolNumber || '',
      record.className || '',
      Number(record.gradeAverage) || 0,
      record.attendance || '',
      JSON.stringify(certificates),
      record.desiredCompany || '',
      record.desiredRole || '',
      record.employmentCompany || '',
      record.employmentRole || '',
      record.region || '',
      record.note || ''
    );
    return id;
  }

  deleteCareerRecord(id) {
    this.db.prepare('DELETE FROM career_records WHERE id=?').run(String(id || ''));
    return true;
  }

  clearCareerRecords() {
    this.db.prepare('DELETE FROM career_records').run();
    return true;
  }

  clearLocalGradeData() {
    return AppDatabase._clearGradeTables(this.db, this.dbPath);
  }

  addStudent(data) {
    const result = this.db.prepare(
      'INSERT INTO students(number,name,gender,birth_date,phone,parent_phone,address,note,class_group) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(
      data.number,
      data.name,
      data.gender || '',
      data.birth_date || '',
      data.phone || '',
      data.parent_phone || '',
      data.address || '',
      data.note || '',
      data.class_group || ''
    );
    return result.lastInsertRowid;
  }

  updateStudent(id, data) {
    const previous = this.db.prepare('SELECT * FROM students WHERE id=?').get(id);
    if (!previous) throw new Error('학생 정보를 찾을 수 없습니다.');
    const next = { ...previous, ...data };
    this.db.prepare(
      'UPDATE students SET number=?,name=?,gender=?,birth_date=?,phone=?,parent_phone=?,address=?,note=?,class_group=? WHERE id=?'
    ).run(next.number, next.name, next.gender || '', next.birth_date || '',
      next.phone || '', next.parent_phone || '', next.address || '', next.note || '', next.class_group || '', id);
    return true;
  }

  deleteStudent(id) {
    this.db.prepare('DELETE FROM students WHERE id=?').run(id);
    return true;
  }

  importStudentsCSV(rows) {
    // Match stable class/number identities without deleting related student records.
    return this.db.transaction((items) => {
      if (!Array.isArray(items) || !items.length) throw new Error('가져올 학생이 없습니다.');
      const seen = new Set();
      const result = { added: 0, updated: 0 };
      const find = this.db.prepare('SELECT id FROM students WHERE class_group=? AND number=?');
      for (const row of items) {
        const number = Number(row.number);
        const name = String(row.name || '').trim();
        const group = String(row.class_group || '').trim();
        if (!Number.isInteger(number) || number < 1 || !name || !group) {
          throw new Error('학급, 번호, 이름을 확인해 주세요. 변경사항은 저장되지 않았습니다.');
        }
        const key = JSON.stringify([group, number]);
        if (seen.has(key)) throw new Error(`${group} ${number}번이 CSV에 중복되어 있습니다.`);
        seen.add(key);
        const matches = find.all(group, number);
        if (matches.length > 1) throw new Error(`${group} ${number}번이 기존 명단에 중복되어 있습니다. 먼저 정리해 주세요.`);
        const data = { ...row, number, name, class_group: group };
        if (matches.length) {
          this.updateStudent(matches[0].id, data);
          result.updated += 1;
        } else {
          this.addStudent(data);
          result.added += 1;
        }
      }
      return result;
    })(rows);
  }

  getAttendance(date) {
    return this.db.prepare(
      'SELECT a.*, s.name, s.number FROM attendance a JOIN students s ON a.student_id=s.id WHERE a.date=? ORDER BY s.number'
    ).all(date);
  }

  getAttendanceRange(start, end) {
    return this.db.prepare(
      'SELECT a.*, s.name, s.number FROM attendance a JOIN students s ON a.student_id=s.id WHERE a.date>=? AND a.date<=? ORDER BY a.date, s.number'
    ).all(start, end);
  }

  setAttendance(data) {
    this.db.prepare(
      'INSERT OR REPLACE INTO attendance(student_id,date,period,status,category,reason,note) VALUES(?,?,?,?,?,?,?)'
    ).run(
      data.student_id,
      data.date,
      data.period || 0,
      data.status || '출석',
      data.category || '출석',
      data.reason || '',
      data.note || ''
    );
    return true;
  }

  getAttendanceStats(year, month) {
    const prefix = month ? `${year}-${String(month).padStart(2, '0')}` : `${year}`;
    return this.db.prepare(`
      SELECT s.id, s.number, s.name,
        SUM(CASE WHEN a.category='출석인정' AND a.period=0 THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN a.category='미인정' AND a.period=0 THEN 1 ELSE 0 END) as unapproved,
        SUM(CASE WHEN a.category='질병' AND a.period=0 THEN 1 ELSE 0 END) as disease,
        SUM(CASE WHEN INSTR(COALESCE(a.status,''),'결석')>0 AND a.period=0 THEN 1 ELSE 0 END) as absent,
        SUM(CASE WHEN INSTR(COALESCE(a.status,''),'결과')>0 AND a.period=0 THEN 1 ELSE 0 END) as result,
        SUM(CASE WHEN INSTR(COALESCE(a.status,''),'지각')>0 AND a.period=0 THEN 1 ELSE 0 END) as late,
        SUM(CASE WHEN INSTR(COALESCE(a.status,''),'조퇴')>0 AND a.period=0 THEN 1 ELSE 0 END) as early
      FROM students s
      LEFT JOIN attendance a ON s.id=a.student_id AND a.date LIKE ?
      GROUP BY s.id
      ORDER BY s.number
    `).all(`${prefix}%`);
  }

  getCounseling(filter = {}) {
    let query = 'SELECT c.*, s.name, s.number FROM counseling c LEFT JOIN students s ON c.student_id=s.id WHERE 1=1';
    const params = [];
    if (filter.student_id) {
      query += ' AND c.student_id=?';
      params.push(filter.student_id);
    }
    if (filter.date_from) {
      query += ' AND c.date>=?';
      params.push(filter.date_from);
    }
    if (filter.date_to) {
      query += ' AND c.date<=?';
      params.push(filter.date_to);
    }
    if (filter.status) {
      query += ' AND c.status=?';
      params.push(filter.status);
    }
    if (filter.teacher_role) {
      query += ' AND c.teacher_role=?';
      params.push(filter.teacher_role);
    }
    if (filter.domain) {
      query += ' AND c.domain=?';
      params.push(filter.domain);
    }
    if (filter.risk_level) {
      query += ' AND c.risk_level=?';
      params.push(filter.risk_level);
    }
    if (filter.search) {
      query += ' AND (s.name LIKE ? OR c.type LIKE ? OR c.teacher_role LIKE ? OR c.domain LIKE ? OR c.topic LIKE ? OR c.content LIKE ? OR c.summary LIKE ? OR c.follow_up LIKE ? OR c.next_action LIKE ?)';
      const keyword = `%${filter.search}%`;
      params.push(keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword);
    }
    query += " ORDER BY CASE WHEN c.status='진행' THEN 0 ELSE 1 END, CASE c.risk_level WHEN '높음' THEN 0 WHEN '중간' THEN 1 ELSE 2 END, c.date DESC, c.id DESC";
    return this.db.prepare(query).all(...params);
  }

  addCounseling(data) {
    const result = this.db.prepare(
      `INSERT INTO counseling(
        student_id,date,type,teacher_role,domain,topic,summary,content,result,follow_up,mood,risk_level,risk_flags,next_action,next_date,status,confidential_note,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`
    ).run(
      data.student_id || null,
      data.date,
      data.type || '개인',
      data.teacher_role || '담임교사',
      data.domain || '',
      data.topic || '',
      data.summary || '',
      data.content || '',
      data.result || '',
      data.follow_up || '',
      data.mood || '',
      data.risk_level || '낮음',
      data.risk_flags || '',
      data.next_action || '',
      data.next_date || '',
      data.status || '진행',
      data.confidential_note || ''
    );
    return result.lastInsertRowid;
  }

  updateCounseling(id, data) {
    this.db.prepare(
      `UPDATE counseling SET
        student_id=?,date=?,type=?,teacher_role=?,domain=?,topic=?,summary=?,content=?,result=?,follow_up=?,
        mood=?,risk_level=?,risk_flags=?,next_action=?,next_date=?,status=?,confidential_note=?,updated_at=datetime('now')
       WHERE id=?`
    ).run(
      data.student_id || null,
      data.date,
      data.type || '개인',
      data.teacher_role || '담임교사',
      data.domain || '',
      data.topic || '',
      data.summary || '',
      data.content || '',
      data.result || '',
      data.follow_up || '',
      data.mood || '',
      data.risk_level || '낮음',
      data.risk_flags || '',
      data.next_action || '',
      data.next_date || '',
      data.status || '진행',
      data.confidential_note || '',
      id
    );
    return true;
  }

  deleteCounseling(id) {
    this.db.prepare('DELETE FROM counseling WHERE id=?').run(id);
    return true;
  }

  getObservations(filter = {}) {
    let query = 'SELECT o.*, s.name, s.number FROM observations o LEFT JOIN students s ON o.student_id=s.id WHERE 1=1';
    const params = [];
    if (filter.student_id) {
      query += ' AND o.student_id=?';
      params.push(filter.student_id);
    }
    query += ' ORDER BY o.date DESC';
    return this.db.prepare(query).all(...params);
  }

  getReports(filter = {}) {
    let query = 'SELECT r.*, s.name, s.number, s.class_group FROM student_reports r JOIN students s ON r.student_id=s.id WHERE 1=1';
    const params = [];
    if (filter.student_id) { query += ' AND r.student_id=?'; params.push(filter.student_id); }
    if (filter.subject) { query += ' AND r.subject=?'; params.push(filter.subject); }
    query += ' ORDER BY r.date DESC, r.id DESC';
    return this.db.prepare(query).all(...params);
  }

  getReport(id) {
    return this.db.prepare('SELECT * FROM student_reports WHERE id=?').get(id) || null;
  }

  setReportSummary(id, summary, hash) {
    this.db.prepare('UPDATE student_reports SET summary=?, summary_hash=? WHERE id=?').run(String(summary || ''), String(hash || ''), id);
    return true;
  }

  addReport(data) {
    if (!data || !data.student_id) throw new Error('학생을 골라 주세요.');
    const result = this.db.prepare(
      'INSERT INTO student_reports(student_id,subject,title,date,source_type,file_name,content,teacher_note) VALUES(?,?,?,?,?,?,?,?)'
    ).run(data.student_id, data.subject || '', data.title || '', data.date || '', data.source_type || 'text', data.file_name || '', String(data.content || '').slice(0, 200000), data.teacher_note || '');
    return result.lastInsertRowid;
  }

  updateReport(id, data) {
    this.db.prepare(
      "UPDATE student_reports SET student_id=?,subject=?,title=?,date=?,content=?,teacher_note=?,updated_at=datetime('now') WHERE id=?"
    ).run(data.student_id, data.subject || '', data.title || '', data.date || '', String(data.content || '').slice(0, 200000), data.teacher_note || '', id);
    return true;
  }

  deleteReport(id) {
    this.db.prepare('DELETE FROM student_reports WHERE id=?').run(id);
    return true;
  }

  addObservation(data) {
    const result = this.db.prepare(
      'INSERT INTO observations(student_id,date,subject,content) VALUES(?,?,?,?)'
    ).run(data.student_id || null, data.date, data.subject || '', data.content || '');
    return result.lastInsertRowid;
  }

  updateObservation(id, data) {
    this.db.prepare(
      'UPDATE observations SET student_id=?,date=?,subject=?,content=? WHERE id=?'
    ).run(data.student_id || null, data.date, data.subject || '', data.content || '', id);
    return true;
  }

  deleteObservation(id) {
    this.db.prepare('DELETE FROM observations WHERE id=?').run(id);
    return true;
  }

  getLessons(filter = {}) {
    let query = 'SELECT * FROM lessons WHERE 1=1';
    const params = [];
    if (filter.subject) {
      query += ' AND subject=?';
      params.push(filter.subject);
    }
    if (filter.date_from) {
      query += ' AND date>=?';
      params.push(filter.date_from);
    }
    query += ' ORDER BY date DESC, period ASC';
    return this.db.prepare(query).all(...params);
  }

  addLesson(data) {
    const result = this.db.prepare(
      'INSERT INTO lessons(date,subject,period,topic,content,homework) VALUES(?,?,?,?,?,?)'
    ).run(data.date, data.subject || '', data.period || 1, data.topic || '', data.content || '', data.homework || '');
    return result.lastInsertRowid;
  }

  updateLesson(id, data) {
    this.db.prepare(
      'UPDATE lessons SET date=?,subject=?,period=?,topic=?,content=?,homework=? WHERE id=?'
    ).run(data.date, data.subject || '', data.period || 1, data.topic || '', data.content || '', data.homework || '', id);
    return true;
  }

  deleteLesson(id) {
    this.db.prepare('DELETE FROM lessons WHERE id=?').run(id);
    return true;
  }

  getAssessments() {
    return this.db.prepare('SELECT * FROM assessments ORDER BY date DESC').all();
  }

  addAssessment(data) {
    const result = this.db.prepare(
      'INSERT INTO assessments(name,subject,type,date,max_score,weight,note,class_group) VALUES(?,?,?,?,?,?,?,?)'
    ).run(data.name, data.subject || '', data.type || '수행', data.date || '', data.max_score || 100, data.weight || 1, data.note || '', data.class_group || '');
    return result.lastInsertRowid;
  }

  updateAssessment(id, data) {
    this.db.prepare(
      'UPDATE assessments SET name=?,subject=?,type=?,date=?,max_score=?,weight=?,note=?,class_group=? WHERE id=?'
    ).run(data.name, data.subject || '', data.type || '수행', data.date || '', data.max_score || 100, data.weight || 1, data.note || '', data.class_group || '', id);
    return true;
  }

  deleteAssessment(id) {
    this.db.prepare('DELETE FROM assessments WHERE id=?').run(id);
    return true;
  }

  getAssessmentScores(assessmentId) {
    return this.db.prepare(
      'SELECT sc.*, s.name, s.number FROM assessment_scores sc JOIN students s ON sc.student_id=s.id WHERE sc.assessment_id=? ORDER BY s.number'
    ).all(assessmentId);
  }

  setAssessmentScore(data) {
    const assessment = this.db.prepare('SELECT max_score, class_group FROM assessments WHERE id=?').get(data.assessment_id);
    if (!assessment) throw new Error('평가를 찾을 수 없습니다.');
    const student = this.db.prepare('SELECT class_group FROM students WHERE id=?').get(data.student_id);
    if (!student || (assessment.class_group && student.class_group !== assessment.class_group)) {
      throw new Error('이 평가의 대상 학급에 속한 학생이 아닙니다.');
    }
    if (data.score === '' || data.score === null || data.score === undefined) {
      this.db.prepare('DELETE FROM assessment_scores WHERE assessment_id=? AND student_id=?').run(data.assessment_id, data.student_id);
      return true;
    }
    const score = Number(data.score);
    if (!Number.isFinite(score) || score < 0 || score > assessment.max_score) {
      throw new Error(`점수는 0~${assessment.max_score}점 사이로 입력해 주세요.`);
    }
    this.db.prepare(
      'INSERT OR REPLACE INTO assessment_scores(assessment_id,student_id,score,note) VALUES(?,?,?,?)'
    ).run(data.assessment_id, data.student_id, score, data.note || '');
    return true;
  }

  setAssessmentScores(items) {
    return this.db.transaction(() => {
      for (const item of items) this.setAssessmentScore(item);
      return true;
    })();
  }

  getSubmissions() {
    return this.db.prepare('SELECT * FROM submissions ORDER BY due_date DESC').all();
  }

  addSubmission(data) {
    const result = this.db.prepare(
      'INSERT INTO submissions(name,subject,due_date,note) VALUES(?,?,?,?)'
    ).run(data.name, data.subject || '', data.due_date || '', data.note || '');
    return result.lastInsertRowid;
  }

  updateSubmission(id, data) {
    this.db.prepare(
      'UPDATE submissions SET name=?,subject=?,due_date=?,note=? WHERE id=?'
    ).run(data.name, data.subject || '', data.due_date || '', data.note || '', id);
    return true;
  }

  deleteSubmission(id) {
    this.db.prepare('DELETE FROM submissions WHERE id=?').run(id);
    return true;
  }

  getSubmissionStatus(submissionId) {
    return this.db.prepare(
      'SELECT ss.*, s.name, s.number FROM submission_status ss JOIN students s ON ss.student_id=s.id WHERE ss.submission_id=? ORDER BY s.number'
    ).all(submissionId);
  }

  setSubmissionStatus(data) {
    this.db.prepare(
      'INSERT OR REPLACE INTO submission_status(submission_id,student_id,submitted,submitted_at,note) VALUES(?,?,?,?,?)'
    ).run(data.submission_id, data.student_id, data.submitted ? 1 : 0, data.submitted_at || '', data.note || '');
    return true;
  }

  getTodos(includeDone = false) {
    return includeDone
      ? this.db.prepare('SELECT * FROM todos ORDER BY is_done, created_at DESC').all()
      : this.db.prepare('SELECT * FROM todos WHERE is_done=0 ORDER BY created_at DESC').all();
  }

  addTodo(data) {
    const result = this.db.prepare(
      "INSERT INTO todos(title,deadline,priority,category,is_ai_generated,source_text,updated_at,google_dirty) VALUES(?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),1)"
    ).run(data.title, data.deadline || '', data.priority || '보통', data.category || '기타', data.is_ai_generated ? 1 : 0, data.source_text || '');
    return result.lastInsertRowid;
  }

  updateTodo(id, data) {
    this.db.prepare(
      "UPDATE todos SET title=?,deadline=?,priority=?,category=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),google_dirty=1 WHERE id=?"
    ).run(data.title, data.deadline || '', data.priority || '보통', data.category || '기타', id);
    return true;
  }

  setTodoGcalId(id, gcalEventId) {
    const result = this.db.prepare('UPDATE todos SET gcal_event_id=? WHERE id=?').run(gcalEventId, id);
    if (!result.changes && gcalEventId) this.db.prepare('INSERT OR IGNORE INTO google_deletions(kind,remote_id) VALUES(?,?)').run('calendar', gcalEventId);
    return true;
  }

  getTodoGcalId(id) {
    const row = this.db.prepare('SELECT gcal_event_id FROM todos WHERE id=?').get(id);
    return row ? row.gcal_event_id : null;
  }

  setTodoGoogleTaskId(id, googleTaskId) {
    const result = this.db.prepare('UPDATE todos SET google_task_id=? WHERE id=?').run(googleTaskId, id);
    if (!result.changes && googleTaskId) this.db.prepare('INSERT OR IGNORE INTO google_deletions(kind,remote_id) VALUES(?,?)').run('task', googleTaskId);
    return true;
  }

  getTodoGoogleTaskId(id) {
    const row = this.db.prepare('SELECT google_task_id FROM todos WHERE id=?').get(id);
    return row ? row.google_task_id : null;
  }

  toggleTodo(id) {
    this.db.prepare(
      "UPDATE todos SET is_done=CASE WHEN is_done=0 THEN 1 ELSE 0 END, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),google_dirty=1 WHERE id=?"
    ).run(id);
    return true;
  }

  deleteTodo(id) {
    return this.db.transaction(() => {
      const todo = this.db.prepare('SELECT * FROM todos WHERE id=?').get(id);
      if (todo) {
        const enqueue = this.db.prepare('INSERT OR IGNORE INTO google_deletions(kind,remote_id) VALUES(?,?)');
        if (todo.google_task_id) enqueue.run('task', todo.google_task_id);
        if (todo.gcal_event_id) enqueue.run('calendar', todo.gcal_event_id);
      }
      this.db.prepare('DELETE FROM todos WHERE id=?').run(id);
      return true;
    })();
  }

  applyGoogleTask(remote) {
    return this.db.transaction(() => {
      if (!remote || !remote.id) throw new Error('Google 할일 ID가 없습니다.');
      if (this.db.prepare("SELECT 1 FROM google_deletions WHERE kind='task' AND remote_id=?").get(remote.id)) return;
      const existing = this.db.prepare('SELECT * FROM todos WHERE google_task_id=?').get(remote.id);
      const remoteTime = Date.parse(remote.updated || '');
      const localTime = existing ? Date.parse(existing.updated_at.includes('T') ? existing.updated_at : existing.updated_at.replace(' ', 'T') + 'Z') : NaN;
      if (existing && (existing.google_dirty || (Number.isFinite(localTime) && (!Number.isFinite(remoteTime) || remoteTime <= localTime)))) return;
      const title = String(remote.title || '').trim() || '(제목 없음)';
      const deadline = remote.due ? remote.due.slice(0, 10) : '';
      const updated = Number.isFinite(remoteTime) ? new Date(remoteTime).toISOString() : new Date().toISOString();
      if (existing) {
        this.db.prepare('UPDATE todos SET title=?,deadline=?,is_done=?,updated_at=?,google_dirty=0 WHERE id=?')
          .run(title, deadline, remote.status === 'completed' ? 1 : 0, updated, existing.id);
      } else {
        this.db.prepare('INSERT INTO todos(title,deadline,is_done,google_task_id,updated_at,google_dirty) VALUES(?,?,?,?,?,0)')
          .run(title, deadline, remote.status === 'completed' ? 1 : 0, remote.id, updated);
      }
    })();
  }

  markTodoGoogleSynced(id, timestamp) {
    this.db.prepare('UPDATE todos SET google_dirty=0 WHERE id=? AND updated_at=?').run(id, timestamp);
  }

  getGoogleDeletions() {
    return this.db.prepare('SELECT * FROM google_deletions').all();
  }

  acknowledgeGoogleDeletion(kind, id) {
    this.db.prepare('DELETE FROM google_deletions WHERE kind=? AND remote_id=?').run(kind, id);
  }

  replaceTodos(items = []) {
    const replaceAll = this.db.transaction((rows) => {
      this.db.prepare('DELETE FROM todos').run();
      const insert = this.db.prepare(
        'INSERT INTO todos(id,title,deadline,priority,category,is_done,is_ai_generated,source_text,created_at,gcal_event_id,google_task_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
      );
      for (const row of rows) {
        insert.run(
          row.id,
          row.title || '',
          row.deadline || '',
          row.priority || '보통',
          row.category || '기타',
          row.is_done ? 1 : 0,
          row.is_ai_generated ? 1 : 0,
          row.source_text || '',
          row.created_at || '',
          row.gcal_event_id || '',
          row.google_task_id || ''
        );
      }
    });
    replaceAll(items);
    return true;
  }

  getDdays() {
    return this.db.prepare('SELECT * FROM ddays ORDER BY target_date').all();
  }

  addDday(data) {
    const result = this.db.prepare(
      'INSERT INTO ddays(title,target_date,color) VALUES(?,?,?)'
    ).run(data.title, data.target_date, data.color || '#6366f1');
    return result.lastInsertRowid;
  }

  deleteDday(id) {
    this.db.prepare('DELETE FROM ddays WHERE id=?').run(id);
    return true;
  }

  getTimetable() {
    return this.db.prepare('SELECT * FROM timetable ORDER BY day_of_week, period').all();
  }

  setTimetableCell(data) {
    this.db.prepare(
      'INSERT OR REPLACE INTO timetable(day_of_week,period,subject,teacher,room,is_my_class) VALUES(?,?,?,?,?,?)'
    ).run(data.day_of_week, data.period, data.subject || '', data.teacher || '', data.room || '', data.is_my_class ? 1 : 0);
    return true;
  }

  clearTimetable() {
    this.db.prepare('DELETE FROM timetable').run();
    return true;
  }

  replaceTimetable(items = []) {
    const replaceAll = this.db.transaction((rows) => {
      this.db.prepare('DELETE FROM timetable').run();
      const insert = this.db.prepare(
        'INSERT INTO timetable(day_of_week,period,subject,teacher,room,is_my_class) VALUES(?,?,?,?,?,?)'
      );
      for (const row of rows) {
        insert.run(
          row.day_of_week,
          row.period,
          row.subject || '',
          row.teacher || '',
          row.room || '',
          row.is_my_class ? 1 : 0
        );
      }
    });
    replaceAll(items);
    return true;
  }

  getDailyMemo(date) {
    const row = this.db.prepare('SELECT content FROM daily_memo WHERE date=?').get(date);
    return row ? row.content : '';
  }

  setDailyMemo(date, content) {
    this.db.prepare(
      "INSERT OR REPLACE INTO daily_memo(date,content,updated_at) VALUES(?,?,datetime('now'))"
    ).run(date, content);
    return true;
  }

  getDailyMemos(year, month) {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return this.db.prepare('SELECT date, content FROM daily_memo WHERE date LIKE ? ORDER BY date').all(`${prefix}%`);
  }
}

module.exports = AppDatabase;
