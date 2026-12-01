-- ============================================================================
-- 0UNKLORDE // STUDENT OS — SUPABASE SCHEMA, RLS & STORAGE SETUP PLAN
-- ============================================================================
-- Generated from a full codebase audit of src/lib/*Remote.ts, src/lib/store.ts,
-- src/lib/finance.ts, src/lib/attachmentStorage.ts, and src/lib/artworkUpload.ts.
--
-- SAFETY GUARANTEES:
--   * Non-destructive: NO DROP TABLE, DROP COLUMN, TRUNCATE, or data resets.
--   * Idempotent: safe to run against a fresh or partially configured project.
--   * Strict security: Row Level Security (RLS) is enabled on all user tables
--     and scoped strictly to `authenticated` users (`auth.uid() = user_id`).
--     No anonymous public write policies or service_role keys are used.
--
-- IMPORTANT AUTHENTICATION DEPENDENCY:
--   Every user-owned table and the `student-attachments` Storage bucket require
--   an authenticated Supabase user session (`auth.uid() IS NOT NULL`).
--   Because the `/login` screen was removed from the client entry flow, any
--   browser without a cached Supabase Auth session runs as `anon` and will
--   fall back to local cache until an authenticated owner session is present.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper to add a policy only when it does not already exist (non-destructive).
CREATE OR REPLACE FUNCTION public._ensure_policy(
  p_schema text,
  p_table text,
  p_name text,
  p_cmd text,
  p_roles text,
  p_using text,
  p_check text
) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_sql text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = p_schema
      AND tablename = p_table
      AND policyname = p_name
  ) THEN
    v_sql := format(
      'CREATE POLICY %I ON %I.%I FOR %s TO %s',
      p_name, p_schema, p_table, p_cmd, p_roles
    );
    IF p_using IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', p_using);
    END IF;
    IF p_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', p_check);
    END IF;
    EXECUTE v_sql;
  END IF;
END;
$$;

-- ============================================================================
-- 1. SEMESTERS (src/lib/semesterRemote.ts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.semesters (
  id text PRIMARY KEY,
  year_id text NOT NULL,
  number integer NOT NULL CHECK (number IN (1, 2)),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.semesters (id, year_id, number) VALUES
  ('sem_y1s1', 'y1', 1),
  ('sem_y1s2', 'y1', 2),
  ('sem_y2s1', 'y2', 1),
  ('sem_y2s2', 'y2', 2),
  ('sem_y3s1', 'y3', 1),
  ('sem_y3s2', 'y3', 2),
  ('sem_y4s1', 'y4', 1),
  ('sem_y4s2', 'y4', 2)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.semesters TO anon, authenticated;
SELECT public._ensure_policy(
  'public', 'semesters', 'semesters_select_all',
  'SELECT', 'anon, authenticated', 'true', NULL
);

-- ============================================================================
-- 2. COURSES & GRADE COMPONENTS (src/lib/coursesRemote.ts)
--    Note: client upserts omit `user_id`, so `DEFAULT auth.uid()` is required.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.courses (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  semester_id text NOT NULL REFERENCES public.semesters(id),
  code text NOT NULL,
  name text NOT NULL,
  sks integer NOT NULL CHECK (sks >= 0),
  lecturer text,
  room text,
  schedule text,
  class_schedule jsonb DEFAULT '[]'::jsonb,
  description text,
  notes text,
  status text NOT NULL DEFAULT 'active',
  course_letter_grade text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS semester_id text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS lecturer text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS room text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS schedule text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS class_schedule jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS course_letter_grade text;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_courses_user_semester ON public.courses (user_id, semester_id);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO authenticated;
SELECT public._ensure_policy(
  'public', 'courses', 'courses_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.grade_components (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name text NOT NULL,
  weight numeric NOT NULL DEFAULT 0,
  max_score numeric NOT NULL DEFAULT 100,
  score numeric,
  scores jsonb NOT NULL DEFAULT '[]'::jsonb,
  scoring_mode text NOT NULL DEFAULT 'single',
  aggregation text NOT NULL DEFAULT 'average',
  is_bonus boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  notes text,
  scored_at timestamptz,
  academic_week integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS scores jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS scoring_mode text NOT NULL DEFAULT 'single';
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS aggregation text NOT NULL DEFAULT 'average';
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS is_bonus boolean NOT NULL DEFAULT false;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS scored_at timestamptz;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS academic_week integer;
ALTER TABLE public.grade_components ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_grade_components_course ON public.grade_components (course_id, sort_order);

ALTER TABLE public.grade_components ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grade_components TO authenticated;
SELECT public._ensure_policy(
  'public', 'grade_components', 'grade_components_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- ============================================================================
-- 3. ASSIGNMENTS, TASKS & SUBMISSIONS
--    (src/lib/assignmentsRemote.ts, tasksRemote.ts, submissionsRemote.ts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.assignments (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id text,
  title text NOT NULL,
  description text,
  due_date text,
  status text NOT NULL DEFAULT 'pending',
  priority text,
  type text,
  assessment_id text,
  score numeric,
  max_score numeric NOT NULL DEFAULT 100,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  academic_week integer
);

ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS semester_id text;
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS academic_week integer;

CREATE INDEX IF NOT EXISTS idx_assignments_course ON public.assignments (course_id);
CREATE INDEX IF NOT EXISTS idx_assignments_user_semester ON public.assignments (user_id, semester_id);

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignments TO authenticated;
SELECT public._ensure_policy(
  'public', 'assignments', 'assignments_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.tasks (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id text,
  title text NOT NULL,
  description text,
  type text,
  assessment_id text,
  assignment_id text REFERENCES public.assignments(id) ON DELETE CASCADE,
  difficulty text,
  due_date text,
  completed boolean NOT NULL DEFAULT false,
  priority text NOT NULL DEFAULT 'medium',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  academic_week integer
);

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS semester_id text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS assignment_id text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS difficulty text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS academic_week integer;

CREATE INDEX IF NOT EXISTS idx_tasks_user_semester ON public.tasks (user_id, semester_id);
CREATE INDEX IF NOT EXISTS idx_tasks_course ON public.tasks (course_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignment ON public.tasks (assignment_id);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
SELECT public._ensure_policy(
  'public', 'tasks', 'tasks_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- Submissions require UNIQUE (assignment_id) for upsert({ onConflict: 'assignment_id' })
CREATE TABLE IF NOT EXISTS public.submissions (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id text NOT NULL UNIQUE REFERENCES public.assignments(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id text,
  status text NOT NULL DEFAULT 'not_submitted',
  submitted_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS semester_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.submissions'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(assignment_id)%'
  ) THEN
    ALTER TABLE public.submissions ADD CONSTRAINT submissions_assignment_id_key UNIQUE (assignment_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_submissions_course ON public.submissions (course_id);

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.submissions TO authenticated;
SELECT public._ensure_policy(
  'public', 'submissions', 'submissions_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- ============================================================================
-- 4. MATERIALS & NOTES (src/lib/materialsRemote.ts, notesRemote.ts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.materials (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id text,
  week integer NOT NULL,
  title text,
  topic text NOT NULL,
  type text NOT NULL,
  url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  academic_week integer
);

ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS semester_id text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS academic_week integer;

CREATE INDEX IF NOT EXISTS idx_materials_course ON public.materials (course_id);

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.materials TO authenticated;
SELECT public._ensure_policy(
  'public', 'materials', 'materials_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.notes (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text,
  content text NOT NULL,
  course_id text REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id text,
  week integer,
  related_task_id text,
  related_assessment_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS semester_id text;

CREATE INDEX IF NOT EXISTS idx_notes_user_semester ON public.notes (user_id, semester_id);
CREATE INDEX IF NOT EXISTS idx_notes_course ON public.notes (course_id);

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes TO authenticated;
SELECT public._ensure_policy(
  'public', 'notes', 'notes_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- ============================================================================
-- 5. ATTACHMENTS & STORAGE BUCKET `student-attachments`
--    (src/lib/attachmentsRemote.ts, src/lib/attachmentStorage.ts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.attachments (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  bucket_id text NOT NULL DEFAULT 'student-attachments',
  storage_path text NOT NULL,
  semester_id text,
  course_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attachments_user_entity ON public.attachments (user_id, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_attachments_course ON public.attachments (course_id);

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attachments TO authenticated;
SELECT public._ensure_policy(
  'public', 'attachments', 'attachments_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- Private Storage bucket (50 MB max, matching MAX_FILE_BYTES in src/lib/attachments.ts)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('student-attachments', 'student-attachments', false, 52428800)
ON CONFLICT (id) DO NOTHING;

-- Storage object path format in code: `<auth.uid()>/<attachment_id>`
SELECT public._ensure_policy(
  'storage', 'objects', 'student_attachments_select_own',
  'SELECT', 'authenticated',
  'bucket_id = ''student-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text',
  NULL
);
SELECT public._ensure_policy(
  'storage', 'objects', 'student_attachments_insert_own',
  'INSERT', 'authenticated',
  NULL,
  'bucket_id = ''student-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text'
);
SELECT public._ensure_policy(
  'storage', 'objects', 'student_attachments_update_own',
  'UPDATE', 'authenticated',
  'bucket_id = ''student-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text',
  'bucket_id = ''student-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text'
);
SELECT public._ensure_policy(
  'storage', 'objects', 'student_attachments_delete_own',
  'DELETE', 'authenticated',
  'bucket_id = ''student-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text',
  NULL
);

-- ============================================================================
-- 6. CERTIFICATES, PORTFOLIO & CV INVENTORY
--    (src/lib/certificatesRemote.ts, src/lib/portfolioCvRemote.ts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.certificates (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  issuer text NOT NULL,
  category text,
  issue_date text,
  expiry_date text,
  certificate_number text,
  description text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  semester_id text,
  related_organization text,
  credential_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_certificates_user ON public.certificates (user_id, created_at DESC);

ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.certificates TO authenticated;
SELECT public._ensure_policy(
  'public', 'certificates', 'certificates_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.portfolio_items (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  type text NOT NULL,
  organization text,
  role text,
  description text,
  start_date text,
  end_date text,
  semester_id text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  location text,
  url text,
  skills text[] NOT NULL DEFAULT '{}',
  highlights text[] NOT NULL DEFAULT '{}',
  certificate_ids text[] NOT NULL DEFAULT '{}',
  featured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portfolio_items_user ON public.portfolio_items (user_id, updated_at DESC);

ALTER TABLE public.portfolio_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.portfolio_items TO authenticated;
SELECT public._ensure_policy(
  'public', 'portfolio_items', 'portfolio_items_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.cv_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  linkedin text NOT NULL DEFAULT '',
  github text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  institution text NOT NULL DEFAULT '',
  degree text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cv_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cv_profiles TO authenticated;
SELECT public._ensure_policy(
  'public', 'cv_profiles', 'cv_profiles_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- Composite key required by upsert(..., { onConflict: 'user_id,type,source_id' })
CREATE TABLE IF NOT EXISTS public.cv_entries (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  source_id text NOT NULL,
  visible boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_cv_entries_user_order ON public.cv_entries (user_id, sort_order);

ALTER TABLE public.cv_entries ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cv_entries TO authenticated;
SELECT public._ensure_policy(
  'public', 'cv_entries', 'cv_entries_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- Composite key required by upsert(..., { onConflict: 'user_id,skill' })
CREATE TABLE IF NOT EXISTS public.cv_skills (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  skill text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, skill)
);

CREATE INDEX IF NOT EXISTS idx_cv_skills_user_order ON public.cv_skills (user_id, sort_order);

ALTER TABLE public.cv_skills ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cv_skills TO authenticated;
SELECT public._ensure_policy(
  'public', 'cv_skills', 'cv_skills_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- ============================================================================
-- 7. FINANCE (src/lib/finance.ts)
--    * finance_accounts requires UNIQUE (user_id, name) for BCA/GoPay seed upsert.
--    * finance_budgets requires PRIMARY KEY (user_id) + DEFAULT auth.uid().
--    * finance_transactions requires a DB trigger to update account balances on
--      INSERT and DELETE because the client only inserts/deletes transactions
--      and then re-queries finance_accounts.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.finance_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL,
  balance numeric NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.finance_accounts'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(user_id, name)%'
  ) THEN
    ALTER TABLE public.finance_accounts ADD CONSTRAINT finance_accounts_user_id_name_key UNIQUE (user_id, name);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_finance_accounts_user ON public.finance_accounts (user_id, created_at);

ALTER TABLE public.finance_accounts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_accounts TO authenticated;
SELECT public._ensure_policy(
  'public', 'finance_accounts', 'finance_accounts_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.finance_budgets (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_limit numeric NOT NULL CHECK (monthly_limit >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.finance_budgets ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_budgets TO authenticated;
SELECT public._ensure_policy(
  'public', 'finance_budgets', 'finance_budgets_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

CREATE TABLE IF NOT EXISTS public.finance_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('income', 'expense', 'transfer')),
  amount numeric NOT NULL CHECK (amount > 0),
  transaction_date date NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL,
  account_id uuid NOT NULL REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
  to_account_id uuid REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_tx_user_date ON public.finance_transactions (user_id, transaction_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_finance_tx_account ON public.finance_transactions (account_id);

ALTER TABLE public.finance_transactions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_transactions TO authenticated;
SELECT public._ensure_policy(
  'public', 'finance_transactions', 'finance_transactions_owner_all',
  'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id'
);

-- Balance-sync trigger expected by src/lib/finance.ts (addTransaction / deleteTransaction)
CREATE OR REPLACE FUNCTION public.sync_finance_account_balance()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind = 'income' THEN
      UPDATE public.finance_accounts
      SET balance = balance + NEW.amount, updated_at = now()
      WHERE id = NEW.account_id AND user_id = NEW.user_id;
    ELSIF NEW.kind = 'expense' THEN
      UPDATE public.finance_accounts
      SET balance = balance - NEW.amount, updated_at = now()
      WHERE id = NEW.account_id AND user_id = NEW.user_id;
    ELSIF NEW.kind = 'transfer' THEN
      UPDATE public.finance_accounts
      SET balance = balance - NEW.amount, updated_at = now()
      WHERE id = NEW.account_id AND user_id = NEW.user_id;
      IF NEW.to_account_id IS NOT NULL THEN
        UPDATE public.finance_accounts
        SET balance = balance + NEW.amount, updated_at = now()
        WHERE id = NEW.to_account_id AND user_id = NEW.user_id;
      END IF;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.kind = 'income' THEN
      UPDATE public.finance_accounts
      SET balance = balance - OLD.amount, updated_at = now()
      WHERE id = OLD.account_id AND user_id = OLD.user_id;
    ELSIF OLD.kind = 'expense' THEN
      UPDATE public.finance_accounts
      SET balance = balance + OLD.amount, updated_at = now()
      WHERE id = OLD.account_id AND user_id = OLD.user_id;
    ELSIF OLD.kind = 'transfer' THEN
      UPDATE public.finance_accounts
      SET balance = balance + OLD.amount, updated_at = now()
      WHERE id = OLD.account_id AND user_id = OLD.user_id;
      IF OLD.to_account_id IS NOT NULL THEN
        UPDATE public.finance_accounts
        SET balance = balance - OLD.amount, updated_at = now()
        WHERE id = OLD.to_account_id AND user_id = OLD.user_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_finance_transactions_balance'
      AND tgrelid = 'public.finance_transactions'::regclass
  ) THEN
    CREATE TRIGGER trg_finance_transactions_balance
      AFTER INSERT OR DELETE ON public.finance_transactions
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_finance_account_balance();
  END IF;
END $$;

-- ============================================================================
-- 8. RETAINED PERSONAL LIFE TABLES (src/lib/personalLifeRemote.ts)
--    UI was removed from navigation, but the remote helper remains in codebase;
--    existing records and non-destructive schema definitions are preserved.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.personal_activities (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  focus text NOT NULL DEFAULT '',
  mode text NOT NULL CHECK (mode IN ('weekly', 'temporary')),
  target integer,
  start_date text NOT NULL,
  end_date text,
  notes text NOT NULL DEFAULT '',
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.personal_activity_checkins (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id text NOT NULL REFERENCES public.personal_activities(id) ON DELETE CASCADE,
  checkin_date text NOT NULL,
  PRIMARY KEY (activity_id, checkin_date)
);

CREATE TABLE IF NOT EXISTS public.personal_activity_week_notes (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id text NOT NULL REFERENCES public.personal_activities(id) ON DELETE CASCADE,
  week_start text NOT NULL,
  content text NOT NULL DEFAULT '',
  PRIMARY KEY (activity_id, week_start)
);

ALTER TABLE public.personal_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_activity_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_activity_week_notes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_activities, public.personal_activity_checkins, public.personal_activity_week_notes TO authenticated;
SELECT public._ensure_policy('public', 'personal_activities', 'personal_activities_owner_all', 'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id');
SELECT public._ensure_policy('public', 'personal_activity_checkins', 'personal_checkins_owner_all', 'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id');
SELECT public._ensure_policy('public', 'personal_activity_week_notes', 'personal_week_notes_owner_all', 'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id');

-- ============================================================================
-- 9. FUTURE-READY THEME ARTWORK SYNC (src/lib/artworkUpload.ts, src/lib/theme.ts)
--    Custom theme uploads currently run as local IndexedDB drafts until an
--    authenticated user session is restored. These tables and private bucket
--    provide the secure target schema once remote artwork sync is enabled.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.theme_artwork_files (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  theme_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.theme_artwork_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  active_mode text NOT NULL DEFAULT 'light',
  last_themes jsonb NOT NULL DEFAULT '{}'::jsonb,
  random_on_start boolean NOT NULL DEFAULT true,
  carousel_interval integer NOT NULL DEFAULT 5000,
  overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.theme_artwork_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.theme_artwork_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.theme_artwork_files, public.theme_artwork_settings TO authenticated;
SELECT public._ensure_policy('public', 'theme_artwork_files', 'theme_artwork_files_owner_all', 'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id');
SELECT public._ensure_policy('public', 'theme_artwork_settings', 'theme_artwork_settings_owner_all', 'ALL', 'authenticated', 'auth.uid() = user_id', 'auth.uid() = user_id');

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'theme-artwork',
  'theme-artwork',
  false,
  8388608,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

SELECT public._ensure_policy(
  'storage', 'objects', 'theme_artwork_select_own',
  'SELECT', 'authenticated',
  'bucket_id = ''theme-artwork'' AND (storage.foldername(name))[1] = auth.uid()::text',
  NULL
);
SELECT public._ensure_policy(
  'storage', 'objects', 'theme_artwork_insert_own',
  'INSERT', 'authenticated',
  NULL,
  'bucket_id = ''theme-artwork'' AND (storage.foldername(name))[1] = auth.uid()::text'
);
SELECT public._ensure_policy(
  'storage', 'objects', 'theme_artwork_update_own',
  'UPDATE', 'authenticated',
  'bucket_id = ''theme-artwork'' AND (storage.foldername(name))[1] = auth.uid()::text',
  'bucket_id = ''theme-artwork'' AND (storage.foldername(name))[1] = auth.uid()::text'
);
SELECT public._ensure_policy(
  'storage', 'objects', 'theme_artwork_delete_own',
  'DELETE', 'authenticated',
  'bucket_id = ''theme-artwork'' AND (storage.foldername(name))[1] = auth.uid()::text',
  NULL
);
