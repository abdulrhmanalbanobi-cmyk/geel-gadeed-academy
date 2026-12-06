import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const app = express();
const port = Number(process.env.PORT || 4000);
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(',').map(x => x.trim()) || true }));
app.use(express.json({ limit: '1mb' }));

const sign = (user) => jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '8h' });
function auth(...roles) {
  return (req, res, next) => {
    try {
      const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (roles.length && !roles.includes(payload.role)) return res.status(403).json({ error: 'ليس لديك صلاحية لهذه العملية.' });
      req.user = payload; next();
    } catch { res.status(401).json({ error: 'تسجيل الدخول مطلوب.' }); }
  };
}

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'connected' }); }
  catch { res.status(503).json({ ok: false, database: 'unavailable' }); }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'البريد وكلمة المرور مطلوبان.' });
  const [rows] = await pool.query(`SELECT u.id,u.name,u.email,u.password_hash,r.name role FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.email=? AND u.status='active' LIMIT 1`, [email]);
  const user = rows[0];
  if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
  res.json({ token: sign(user), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.get('/api/public/achievements', async (_req, res) => {
  const [feedback] = await pool.query(`SELECT id,author_name name,project,content text,published_at FROM customer_feedback WHERE status='published' ORDER BY published_at DESC, id DESC`);
  const [fruits] = await pool.query(`SELECT id,title,description text,published_at FROM student_achievements WHERE status='published' ORDER BY published_at DESC, id DESC`);
  res.json({ feedback, fruits });
});

app.post('/api/admin/achievements/feedback', auth('admin'), async (req, res) => {
  const { name, project, text, status = 'published' } = req.body || {};
  if (!name || !text) return res.status(400).json({ error: 'الاسم والنص مطلوبان.' });
  const [r] = await pool.query(`INSERT INTO customer_feedback (author_name,project,content,status,created_by,published_at) VALUES (?,?,?,?,?,IF(?='published',NOW(),NULL))`, [name, project || null, text, status, req.user.id, status]);
  res.status(201).json({ id: r.insertId });
});

app.post('/api/admin/achievements/fruits', auth('admin'), async (req, res) => {
  const { title, text, studentId = null, projectId = null, status = 'published' } = req.body || {};
  if (!title || !text) return res.status(400).json({ error: 'العنوان والوصف مطلوبان.' });
  const [r] = await pool.query(`INSERT INTO student_achievements (student_id,project_id,title,description,status,published_at) VALUES (?,?,?,?,?,IF(?='published',NOW(),NULL))`, [studentId, projectId, title, text, status, status]);
  res.status(201).json({ id: r.insertId });
});

app.get('/api/admin/parent-messages', auth('admin','supervisor'), async (_req, res) => {
  const [rows] = await pool.query(`SELECT pm.*,p.user_id,s.name student_name FROM parent_messages pm LEFT JOIN parents p ON p.id=pm.parent_id LEFT JOIN students s ON s.id=pm.student_id ORDER BY pm.created_at DESC`);
  res.json(rows);
});

app.post('/api/parent/messages', auth('parent'), async (req, res) => {
  const { studentId = null, type, subject = null, message } = req.body || {};
  if (!['review','complaint','suggestion'].includes(type) || !message) return res.status(400).json({ error: 'نوع الرسالة والنص مطلوبان.' });
  const [r] = await pool.query(`INSERT INTO parent_messages (parent_id,student_id,type,subject,message) VALUES (?,?,?,?,?)`, [req.user.parentId || null, studentId, type, subject, message]);
  res.status(201).json({ id: r.insertId });
});

app.get('/api/parent/students', auth('parent'), async (req, res) => {
  const [rows] = await pool.query(`SELECT s.id,s.name,s.gender,s.enrolled_at,s.status FROM students s JOIN parent_students ps ON ps.student_id=s.id WHERE ps.parent_id=?`, [req.user.parentId]);
  res.json(rows);
});

app.get('/api/admin/students/:id/timeline', auth('admin','supervisor','teacher'), async (req, res) => {
  const [attendance] = await pool.query(`SELECT se.session_date,se.session_number,se.title,a.status,a.note FROM attendance a JOIN sessions se ON se.id=a.session_id WHERE a.student_id=? ORDER BY se.session_date DESC`, [req.params.id]);
  const [reports] = await pool.query(`SELECT dr.id,dr.title,dr.explanation,dr.behavioral_notes,dr.worship_notes,dr.homework,dr.status,dr.created_at FROM daily_reports dr JOIN sessions se ON se.id=dr.session_id JOIN attendance a ON a.session_id=se.id WHERE a.student_id=? ORDER BY dr.created_at DESC`, [req.params.id]);
  res.json({ attendance, reports });
});

app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'حدث خطأ داخلي في الخادم.' }); });
app.listen(port, () => console.log(`Geel Gadeed API listening on http://localhost:${port}`));
