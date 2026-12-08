CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  condition text NOT NULL CHECK (condition IN (
    'healthy',
    'early_blight',
    'late_blight',
    'septoria',
    'leaf_miner',
    'yellow_curl'
  )),
  confidence real NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  lat real CHECK (lat IS NULL OR (lat >= 10.0 AND lat <= 13.5)),
  lng real CHECK (lng IS NULL OR (lng >= 7.0 AND lng <= 10.0)),
  demo boolean NOT NULL DEFAULT false,
  CHECK ((lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL))
);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.reports FROM anon;
GRANT SELECT, INSERT ON TABLE public.reports TO anon;

DROP POLICY IF EXISTS "Anon can insert valid reports" ON public.reports;
CREATE POLICY "Anon can insert valid reports"
  ON public.reports
  FOR INSERT
  TO anon
  WITH CHECK (true);

DROP POLICY IF EXISTS "Anon can read recent reports" ON public.reports;
CREATE POLICY "Anon can read recent reports"
  ON public.reports
  FOR SELECT
  TO anon
  USING (created_at >= now() - interval '14 days');

REVOKE UPDATE, DELETE ON TABLE public.reports FROM anon;
