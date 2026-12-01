-- ============================================================================
-- 0UNKLORDE // STUDENT OS — WALLPAPER & THEME ARTWORK SUPABASE SETUP
-- ============================================================================
-- Run this in your Supabase SQL Editor.
-- All 19 existing academic/finance tables are left untouched; this adds ONLY
-- cross-device custom wallpaper uploads and multi-image carousel settings sync.
-- ============================================================================

-- 1. Metadata table for custom uploaded theme wallpapers
CREATE TABLE IF NOT EXISTS public.theme_artwork_files (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  theme_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  bucket_id text NOT NULL DEFAULT 'theme-artwork',
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_theme_artwork_files_user_theme
  ON public.theme_artwork_files (user_id, theme_id, created_at);

ALTER TABLE public.theme_artwork_files ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.theme_artwork_files TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'theme_artwork_files'
      AND policyname = 'theme_artwork_files_owner_all'
  ) THEN
    CREATE POLICY theme_artwork_files_owner_all
      ON public.theme_artwork_files
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 2. Per-user theme preferences, role overrides & multi-image carousel order
CREATE TABLE IF NOT EXISTS public.theme_artwork_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  active_mode text NOT NULL DEFAULT 'light',
  last_themes jsonb NOT NULL DEFAULT '{}'::jsonb,
  random_on_start boolean NOT NULL DEFAULT true,
  carousel_interval integer NOT NULL DEFAULT 5000,
  overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.theme_artwork_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.theme_artwork_settings TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'theme_artwork_settings'
      AND policyname = 'theme_artwork_settings_owner_all'
  ) THEN
    CREATE POLICY theme_artwork_settings_owner_all
      ON public.theme_artwork_settings
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 3. Private Storage bucket for wallpaper binaries (8 MB max)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'theme-artwork',
  'theme-artwork',
  false,
  8388608,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: each user can only access files inside `<auth.uid()>/...`
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'theme_artwork_select_own'
  ) THEN
    CREATE POLICY theme_artwork_select_own
      ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'theme-artwork' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'theme_artwork_insert_own'
  ) THEN
    CREATE POLICY theme_artwork_insert_own
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'theme-artwork' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'theme_artwork_update_own'
  ) THEN
    CREATE POLICY theme_artwork_update_own
      ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'theme-artwork' AND (storage.foldername(name))[1] = auth.uid()::text)
      WITH CHECK (bucket_id = 'theme-artwork' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'theme_artwork_delete_own'
  ) THEN
    CREATE POLICY theme_artwork_delete_own
      ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'theme-artwork' AND (storage.foldername(name))[1] = auth.uid()::text);
  END IF;
END $$;
