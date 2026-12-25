-- ══════════════════════════════════════════════════════════════
-- Loop Launch: the framework search looks further before filtering by industry
-- ══════════════════════════════════════════════════════════════
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → paste → Run).
-- Safe to run more than once.
--
-- match_framework_chunks (migration 002) uses the HNSW index, which by default hands over only
-- about the 40 nearest passages (hnsw.ef_search = 40). The industry filter and the threshold are
-- applied after that, so when most of those 40 belong to other industries the search returns few
-- passages or none ("Cafe & Restaurant" came back empty once and full the next time, 2026-12-24;
-- an AI agency got no SaaS passage and "Mobile Accessories" only 2 of 4 on 2026-12-25).
-- With ef_search at 1000, the most pgvector allows, the index hands over up to 1000 candidates,
-- which is most of the table (about 1,800 passages after the 2026-12-24 dataset), so the filter
-- has enough to choose from.
--
-- The setting is made inside the function, with set_config(…, true), so it lasts only for that
-- call's transaction. (The first version put "SET hnsw.ef_search = 1000" on the function itself,
-- and Supabase refused it: "permission denied to set parameter hnsw.ef_search", 2026-12-25.)
--
-- Same signature, result and filter as migration 002.
-- ══════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.match_framework_chunks(
  query_embedding vector(768),
  match_count     INT DEFAULT 5,
  match_threshold FLOAT DEFAULT 0.3,
  filter_industry TEXT DEFAULT NULL
)
RETURNS TABLE (
  id          INT,
  doc_name    TEXT,
  section     TEXT,
  content     TEXT,
  metadata    JSONB,
  similarity  FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('hnsw.ef_search', '1000', true);

  RETURN QUERY
  SELECT
    fc.id,
    fc.doc_name,
    fc.section,
    fc.content,
    fc.metadata,
    (1 - (fc.embedding <=> query_embedding))::FLOAT AS similarity
  FROM framework_chunks fc
  WHERE (1 - (fc.embedding <=> query_embedding)) > match_threshold
    AND (
      filter_industry IS NULL
      OR fc.metadata->>'industry' IS NULL
      OR LOWER(fc.metadata->>'industry') = LOWER(filter_industry)
      OR LOWER(filter_industry) LIKE '%' || LOWER(fc.metadata->>'industry') || '%'
      OR LOWER(fc.metadata->>'industry') LIKE '%' || LOWER(filter_industry) || '%'
      OR LOWER(fc.metadata->>'industry') = 'general'
      OR LOWER(fc.metadata->>'industry') = 'neuromarketing'
      OR LOWER(fc.metadata->>'industry') = 'all'
    )
  ORDER BY fc.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- Server only, as in migration 014 (CREATE OR REPLACE keeps the old rights; this restates them)
REVOKE EXECUTE ON FUNCTION public.match_framework_chunks(vector, INT, FLOAT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_framework_chunks(vector, INT, FLOAT, TEXT) TO service_role;
