import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 4000);

/* [إصلاح 7] لا نبدأ التشغيل بدون الأسرار الأساسية */
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET مطلوب ويجب ألا يقل عن 32 حرفًا.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL مطلوب.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 10
});

/* خلف Railway: لازم نثق بالـ proxy ليظهر عنوان المستخدم الحقيقي (للحد من المحاولات) */
app.set('trust proxy', 1);

app.use(helmet());

/* [إصلاح 5] CORS: لا نسمح لأي موقع إذا لم يُحدَّد CLIENT_ORIGIN */
const allowedOrigins = (process.env.CLIENT_ORIGIN || '').split(',').map(x => x.trim()).filter(Boolean);
if (!allowedOrigins.length) {
  console.warn('تنبيه: CLIENT_ORIGIN غير محدد، لن يُسمح لأي موقع بالاتصال بالـ API. حدده في متغيرات Railway.');
}
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); /* طلبات بدون Origin (مثل فحص الصحة) */
    cb(null, allowedOrigins.includes(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '1mb' }));

const ROLE_PRIORITY = ['admin', 'supervisor', 'teacher', 'parent', 'student'];
const PUBLISH_STATUSES = ['published', 'draft'];

/* [إصلاح 1] نضع parentId داخل الـ token */
const sign = (user) =>
  jwt.sign(
    { id: user.id, role: user.role, parentId: user.parentId || null },
    process.env.JWT_SECRET,
    { expiresIn: '8h', algorithm: 'HS256' }
  );

function auth(...roles) {
  return (req, res, next) => {
    let payload;
    try {
      const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'تسجيل الدخول مطلوب.' });
    }
    if (roles.length && !roles.includes(payload.role)) {
      return res.status(403).json({ error: 'ليس لديك صلاحية لهذه العملية.' });
    }
    req.user = payload;
    next();
  };
}

/* [إصلاح 4] حد لمحاولات الدخول (في الذاكرة): 10 محاولات / 15 دقيقة لكل (IP + بريد) */
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX = 10;
function loginLimiter(req, res, next) {
  const key = `${req.ip}|${String((req.body && req.body.email) || '').toLowerCase()}`;
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (rec && now - rec.start < LOGIN_WINDOW_MS && rec.count >= LOGIN_MAX) {
    const wait = Math.ceil((LOGIN_WINDOW_MS - (now - rec.start)) / 60000);
    return res.status(429).json({ error: `محاولات كثيرة. حاول بعد ${wait} دقيقة.` });
  }
  req.loginKey = key;
  next();
}
function recordLoginFailure(key) {
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (!rec || now - rec.start >= LOGIN_WINDOW_MS) loginAttempts.set(key, { start: now, count: 1 });
  else rec.count += 1;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of loginAttempts) if (now - v.start >= LOGIN_WINDOW_MS) loginAttempts.delete(k);
}, 10 * 60 * 1000).unref();

/* هاش وهمي لتساوي زمن الرد عند بريد غير موجود */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

function cleanText(v, max) {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  return t ? t.slice(0, max) : null;
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    console.error(err);
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'البريد وكلمة المرور مطلوبان.' });
    }
    /* [إصلاح 8] نجمع كل أدوار المستخدم ونختار الأعلى صلاحية بدل LIMIT 1 العشوائي */
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.email, u.password_hash, ARRAY_AGG(r.name) AS roles
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       WHERE LOWER(u.email) = LOWER($1) AND u.status = 'active'
       GROUP BY u.id, u.name, u.email, u.password_hash`,
      [email.trim()]
    );
    const user = rows[0];
    const ok = await bcrypt.compare(password, (user && user.password_hash) || DUMMY_HASH);
    if (!user || !user.password_hash || !ok) {
      recordLoginFailure(req.loginKey);
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }
    const role = ROLE_PRIORITY.find(r => user.roles.includes(r)) || user.roles[0];
    let parentId = null;
    if (role === 'parent') {
      const p = await pool.query('SELECT id FROM parents WHERE user_id = $1 LIMIT 1', [user.id]);
      parentId = p.rows[0] ? p.rows[0].id : null;
    }
    loginAttempts.delete(req.loginKey);
    res.json({
      token: sign({ id: user.id, role, parentId }),
      user: { id: user.id, name: user.name, email: user.email, role }
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/public/achievements', async (_req, res, next) => {
  try {
    const { rows: feedback } = await pool.query(
      `SELECT id, author_name AS name, project, content AS text, published_at
       FROM customer_feedback
       WHERE status = 'published'
       ORDER BY published_at DESC, id DESC`
    );
    const { rows: fruits } = await pool.query(
      `SELECT id, title, description AS text, published_at
       FROM student_achievements
       WHERE status = 'published'
       ORDER BY published_at DESC, id DESC`
    );
    res.json({ feedback, fruits });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/achievements/feedback', auth('admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = cleanText(body.name, 120);
    const text = cleanText(body.text, 2000);
    const project = cleanText(body.project, 120);
    const status = body.status === undefined ? 'published' : body.status;
    if (!name || !text) return res.status(400).json({ error: 'الاسم والنص مطلوبان.' });
    /* [إصلاح 6] التحقق من قيمة الحالة */
    if (!PUBLISH_STATUSES.includes(status)) {
      return res.status(400).json({ error: `الحالة يجب أن تكون: ${PUBLISH_STATUSES.join(' أو ')}.` });
    }
    const { rows } = await pool.query(
      `INSERT INTO customer_feedback (author_name, project, content, status, created_by, published_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'published' THEN NOW() ELSE NULL END)
       RETURNING id`,
      [name, project, text, status, req.user.id]
    );
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/achievements/fruits', auth('admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const title = cleanText(body.title, 200);
    const text = cleanText(body.text, 2000);
    const studentId = body.studentId === undefined || body.studentId === '' ? null : body.studentId;
    const projectId = body.projectId === undefined || body.projectId === '' ? null : body.projectId;
    const status = body.status === undefined ? 'published' : body.status;
    if (!title || !text) return res.status(400).json({ error: 'العنوان والوصف مطلوبان.' });
    if (!PUBLISH_STATUSES.includes(status)) {
      return res.status(400).json({ error: `الحالة يجب أن تكون: ${PUBLISH_STATUSES.join(' أو ')}.` });
    }
    const { rows } = await pool.query(
      `INSERT INTO student_achievements (student_id, project_id, title, description, status, published_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'published' THEN NOW() ELSE NULL END)
       RETURNING id`,
      [studentId, projectId, title, text, status]
    );
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    /* 22P02 = نوع معرّف غير صالح، 23503 = معرّف غير موجود */
    if (err.code === '22P02' || err.code === '23503') {
      return res.status(400).json({ error: 'معرّف الطالب أو المشروع غير صحيح.' });
    }
    next(err);
  }
});

app.get('/api/admin/parent-messages', auth('admin', 'supervisor'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT pm.*, p.user_id, u.name AS parent_name, s.name AS student_name
       FROM parent_messages pm
       LEFT JOIN parents p ON p.id = pm.parent_id
       LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN students s ON s.id = pm.student_id
       ORDER BY pm.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

app.post('/api/parent/messages', auth('parent'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const type = body.type;
    const subject = cleanText(body.subject, 150);
    const message = cleanText(body.message, 3000);
    const studentId = body.studentId === undefined || body.studentId === '' ? null : body.studentId;
    if (!['review', 'complaint', 'suggestion'].includes(type) || !message) {
      return res.status(400).json({ error: 'نوع الرسالة والنص مطلوبان.' });
    }
    if (!req.user.parentId) {
      return res.status(403).json({ error: 'حسابك غير مرتبط ببيانات ولي أمر. تواصل مع الإدارة.' });
    }
    /* [إصلاح 2] التأكد أن الطالب فعلًا ابن ولي الأمر صاحب الحساب */
    if (studentId !== null) {
      const own = await pool.query(
        'SELECT 1 FROM parent_students WHERE parent_id = $1 AND student_id = $2 LIMIT 1',
        [req.user.parentId, studentId]
      );
      if (!own.rows.length) {
        return res.status(403).json({ error: 'هذا الطالب غير مرتبط بحسابك.' });
      }
    }
    const { rows } = await pool.query(
      `INSERT INTO parent_messages (parent_id, student_id, type, subject, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [req.user.parentId, studentId, type, subject, message]
    );
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    if (err.code === '22P02') return res.status(400).json({ error: 'معرّف الطالب غير صحيح.' });
    next(err);
  }
});

app.get('/api/parent/students', auth('parent'), async (req, res, next) => {
  try {
    if (!req.user.parentId) return res.json([]);
    const { rows } = await pool.query(
      `SELECT s.id, s.name, s.gender, s.enrolled_at, s.status
       FROM students s
       JOIN parent_students ps ON ps.student_id = s.id
       WHERE ps.parent_id = $1`,
      [req.user.parentId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/* [إصلاح 3] سجل الطالب: للإدارة والمشرف فقط حاليًا.
   المربي مُستبعد إلى أن يوجد جدول يربط المربي بمجموعاته للتحقق من ملكية الطالب. */
app.get('/api/admin/students/:id/timeline', auth('admin', 'supervisor'), async (req, res, next) => {
  try {
    const { rows: attendance } = await pool.query(
      `SELECT se.session_date, se.session_number, se.title, a.status, a.note
       FROM attendance a
       JOIN sessions se ON se.id = a.session_id
       WHERE a.student_id = $1
       ORDER BY se.session_date DESC`,
      [req.params.id]
    );
    const { rows: reports } = await pool.query(
      `SELECT DISTINCT dr.id, dr.title, dr.explanation, dr.behavioral_notes, dr.worship_notes, dr.homework, dr.status, dr.created_at
       FROM daily_reports dr
       JOIN attendance a ON a.session_id = dr.session_id
       WHERE a.student_id = $1
       ORDER BY dr.created_at DESC`,
      [req.params.id]
    );
    res.json({ attendance, reports });
  } catch (err) {
    if (err.code === '22P02') return res.status(400).json({ error: 'معرّف الطالب غير صحيح.' });
    next(err);
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: 'المسار غير موجود.' });
});

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'صيغة البيانات المرسلة غير صحيحة.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'حجم البيانات المرسلة كبير جدًا.' });
  }
  console.error(err);
  res.status(500).json({ error: 'حدث خطأ داخلي في الخادم.' });
});

app.listen(port, () => console.log(`Geel Gadeed API listening on http://localhost:${port}`));
