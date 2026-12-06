CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) UNIQUE NULL,
  phone VARCHAR(40) NULL,
  password_hash VARCHAR(255) NULL,
  status VARCHAR(40) CHECK (status IN ('active','inactive')) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE roles (
  id SMALLSERIAL PRIMARY KEY,
  name VARCHAR(40) UNIQUE NOT NULL
);

CREATE TABLE user_roles (
  user_id BIGINT NOT NULL,
  role_id SMALLINT NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE parents (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE projects (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  description TEXT NULL,
  status VARCHAR(40) CHECK (status IN ('active','inactive')) NOT NULL DEFAULT 'active'
);

CREATE TABLE students (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  gender VARCHAR(40) CHECK (gender IN ('أولاد','بنات')) NULL,
  enrolled_at DATE NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'مشترك',
  parent_code_hash VARCHAR(255) UNIQUE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE parent_students (
  parent_id BIGINT NOT NULL,
  student_id BIGINT NOT NULL,
  relationship VARCHAR(50) DEFAULT 'ولي أمر',
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (parent_id, student_id),
  FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE student_projects (
  student_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  joined_at DATE NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'active',
  PRIMARY KEY (student_id, project_id),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE groups_table (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(80) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  project_id BIGINT NULL,
  supervisor_id BIGINT NULL,
  administrator_id BIGINT NULL,
  schedule_text VARCHAR(255) NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'active',
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (supervisor_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (administrator_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE group_students (
  group_id BIGINT NOT NULL,
  student_id BIGINT NOT NULL,
  joined_at DATE NULL,
  left_at DATE NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'active',
  PRIMARY KEY (group_id, student_id),
  FOREIGN KEY (group_id) REFERENCES groups_table(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE sessions (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL,
  session_number INT NULL,
  session_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  title VARCHAR(255) NULL,
  teacher_id BIGINT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'scheduled',
  FOREIGN KEY (group_id) REFERENCES groups_table(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE attendance (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL,
  student_id BIGINT NOT NULL,
  status VARCHAR(40) CHECK (status IN ('حاضر','متأخر','غائب')) NOT NULL,
  note TEXT NULL,
  recorded_by BIGINT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT unique_session_student UNIQUE (session_id, student_id),
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE daily_reports (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL,
  teacher_id BIGINT NULL,
  title VARCHAR(255) NULL,
  explanation TEXT NOT NULL,
  behavioral_notes TEXT NULL,
  worship_notes TEXT NULL,
  homework TEXT NULL,
  status VARCHAR(40) CHECK (status IN ('draft','approved','rejected')) NOT NULL DEFAULT 'draft',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE student_report_notes (
  id BIGSERIAL PRIMARY KEY,
  report_id BIGINT NOT NULL,
  student_id BIGINT NOT NULL,
  note TEXT NULL,
  attendance_status VARCHAR(40) CHECK (attendance_status IN ('حاضر','متأخر','غائب')) NULL,
  recommendation TEXT NULL,
  FOREIGN KEY (report_id) REFERENCES daily_reports(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE customer_feedback (
  id BIGSERIAL PRIMARY KEY,
  author_name VARCHAR(160) NOT NULL,
  project VARCHAR(160) NULL,
  content TEXT NOT NULL,
  status VARCHAR(40) CHECK (status IN ('draft','published','hidden','archived')) NOT NULL DEFAULT 'draft',
  created_by BIGINT NULL,
  published_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE student_achievements (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NULL,
  project_id BIGINT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(40) CHECK (status IN ('draft','published','hidden','archived')) NOT NULL DEFAULT 'draft',
  published_at TIMESTAMP NULL,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE TABLE parent_messages (
  id BIGSERIAL PRIMARY KEY,
  parent_id BIGINT NULL,
  student_id BIGINT NULL,
  type VARCHAR(40) CHECK (type IN ('review','complaint','suggestion')) NOT NULL,
  subject VARCHAR(255) NULL,
  message TEXT NOT NULL,
  status VARCHAR(40) CHECK (status IN ('new','in_review','replied','closed')) NOT NULL DEFAULT 'new',
  assigned_to BIGINT NULL,
  admin_reply TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at TIMESTAMP NULL,
  FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE SET NULL,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO roles (name) VALUES ('admin'), ('supervisor'), ('teacher'), ('parent'), ('student')
ON CONFLICT (name) DO NOTHING;
INSERT INTO projects (name, description) VALUES
 ('صاحبك القرآن', 'الحفظ والتلاوة والتدبر'),
 ('المربي المصاحب', 'المتابعة التربوية'),
 ('إبداع', 'تطوير الذات'),
 ('بيوت هادئة', 'الإرشاد الأسري');
