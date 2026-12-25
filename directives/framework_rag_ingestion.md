# Framework RAG & Document Ingestion SOP

## Purpose
Enables Loop Launch to ground all AI-generated strategic advice in proprietary Loop Launch industry frameworks (PDF, DOCX, TXT) using Retrieval-Augmented Generation (RAG).

## Architecture (3-Layer)
- **Layer 1: Directive** (This document)
- **Layer 2: Orchestration** (Next.js `/api/intelligence/ask` route + `src/lib/ai/framework-retriever.ts`)
- **Layer 3: Execution** (`scripts/ingest-frameworks.ts` + Supabase `pgvector` table `framework_chunks`)

## Inputs
- PDF documents (`.pdf`), Word documents (`.docx`), Markdown/Text (`.md`, `.txt`) located in `data/frameworks/`
- Google Drive folder exports
- User query + company industry context

## Database Schema (Supabase)
Migration: `supabase/migrations/002_create_framework_chunks.sql`
- Table: `framework_chunks`
  - `id`: SERIAL PRIMARY KEY
  - `doc_name`: TEXT
  - `section`: TEXT
  - `chunk_index`: INT
  - `content`: TEXT
  - `embedding`: vector(768) (Cosine distance via pgvector HNSW index)
  - `metadata`: JSONB (industry, fileName, etc.)
- RPC Function: `match_framework_chunks(query_embedding, match_count, match_threshold, filter_industry)`

## Industry codes (since 2026-12-24)
Every passage has one tag in `metadata.industry`: `beauty`, `fashion` (clothing, footwear, jewellery and accessories), `fnb`, `hfw` (health, fitness, wellness), `cce` (consumer electronics), `saas` (software, AI, tech), or `general` / `neuromarketing`, which every business gets.
- Words become codes in one place, `src/lib/ai/industry-codes.ts`, used by both the search and the ingest script so they can't drift. Add new words (or a new code) there, with a test in `src/lib/ai/__tests__/industry-codes.test.ts`.
- Before 2026-12-24 the search sent the profiler's free-text industry ("Cafe & Restaurant", "Consumer Electronics") and the database compared it with the codes, so `fnb`, `hfw` and `cce` passages never reached anyone, and only fashion, beauty and "Tech & SaaS" businesses got their own documents.

## Execution Steps
1. **Migration**:
   Run `supabase/migrations/002_create_framework_chunks.sql` in the Supabase SQL Editor, then `014` (server-only) and `015` (search looks further before filtering, see below).
2. **Document Placement**:
   Put the files in `data/frameworks/` or a subfolder. The file name decides the tag: name the industry in it ("Industry Research F&B", "Beauty_25_Strategy_Records", "loop-hfw-batch2"). "loop tech" / "loop launch" in a name is ignored (it used to read as software). Names with "neuro", "psychology" or "consumer-decision" are tagged neuromarketing. A name with two industries is tagged general as a whole, and its parts are tagged by their headings (next point).
   - **The repo is public.** The founder's own documents go in `data/frameworks/new-dataset/` (or another folder added to the root `.gitignore`), never in a tracked folder. The 2026-12-24 dataset is there; the older files are still tracked (founder told, nothing removed).
3. **Section tagging**: inside one document, a line "STRATEGY RECORD 07 · JEWELLERY" or "For Food & Beverages" that names exactly one industry starts a part with that tag (`industrySections`). Text before the first such heading takes the file's tag. Neuromarketing files are never split.
4. **Dry run first** (free, no Supabase or Gemini):
   ```bash
   npx tsx scripts/ingest-frameworks.ts data/frameworks/new-dataset --dry
   ```
   It prints each file's tag and how many passages each tag gets. Check that no industry file came out `general`.
5. **Ingestion** (Gemini embeddings: about 1 second and a fraction of a cent per passage; 993 passages took about 17 minutes):
   ```bash
   npx tsx scripts/ingest-frameworks.ts <folder-or-file> [<folder-or-file> ...]
   npm run ingest:frameworks            # the whole data/frameworks folder
   ```
   Run only the new files: re-running everything re-embeds the 802 old passages for nothing. The script embeds a file's passages first and only then replaces its old ones, so a failure halfway keeps the old ones. Busy answers (429/503) retry up to 7 times with growing waits. A PDF that can't be read is skipped and listed as failed (it used to store the raw bytes). The exit code is 1 when any file failed.
6. **Query-time Retrieval**:
   At runtime in `/api/intelligence/ask`, `retrieveFrameworkContext(question, { industry, pickedIndustry, coreOffer })`:
   - `industryFilter()` turns the profiler's industry into codes (falling back to the onboarding pick, then the core offer); several codes are joined with spaces. With no code it is `general` (raw text once matched "cce" inside "Success"); null (every industry) only when nothing is known.
   - The embedded text is the question plus "Business: Industry: … Sells: …" (`frameworkQuery`). The built-in 7-day question names no industry, so without that line it matched general passages first.
   - Generates 768-dim embedding via Gemini (`gemini-embedding-001` with `outputDimensionality: 768`)
   - Calls Supabase `match_framework_chunks` RPC (4 passages, threshold 0.35, cached 6 h by query + filter)
   - Logs `[RAG] Industry "…" searches as: …` and the tags of what came back
   - Injects matching chunks into `buildConversationalAdvisorPrompt`
7. **Check it** (read-only): count passages per file and tag over PostgREST (`select=doc_name,tag:metadata->>industry`, paged with a Range header, 1000 rows a page), then call the RPC with fresh embeddings of the real 7-day question for one business per industry, 3 times each. Use Node `fetch`: Python's urllib fails SSL on this Mac.

## Key Edge Cases & Learnings
1. **Google Drive Private Sharing**: Direct URL scraping of Google Drive folders returns HTTP 401 / Sign-in redirects unless the folder is shared as "Anyone with the link can view". Direct download to `data/frameworks/` is the most reliable approach.
2. **Gemini Embedding Dimensions**: Gemini `gemini-embedding-001` defaults to 3072 dimensions, but accepts `outputDimensionality: 768`. Setting 768 allows efficient HNSW indexing in pgvector.
3. **Idempotent Ingestion**: Re-running `ingest:frameworks` deletes existing chunks for matching `doc_name` before re-inserting to prevent duplicate search results. Two files with the same name in different folders replace each other.
4. **Filtered search came back empty sometimes (HNSW post-filter)**: pgvector's HNSW index hands over about 40 nearest passages (`hnsw.ef_search` = 40) and the industry filter runs after, so a search could return nothing one time and 4 passages the next ("Cafe & Restaurant", 2026-12-24). Migration `015_framework_search_ef_search.sql` raises `hnsw.ef_search` to 1000 inside the function (`PERFORM set_config('hnsw.ef_search', '1000', true)`). Don't put it on the function as `SET hnsw.ef_search = 1000`: Supabase refuses that with "permission denied to set parameter" (2026-12-25). The founder runs it in the SQL editor (I can't run DDL); verify by calling the RPC with a filter a few times.
5. **Missed file**: `fnrgo-6-1542847 (1).pdf` (a neuro-insights review) was never ingested before 2026-12-24; it parses fine and is tagged general.
6. **Google's free tier: 1,000 embeddings a day** for the whole Gemini project (`EmbedContentRequestsPerDayPerUserPerProjectPerModel-FreeTier`, error 429 "You exceeded your current quota"). It resets at midnight US Pacific (about 1:30 pm India). The live app uses the same allowance, one embedding per question, so a big ingest on a working day leaves Loopy answering without frameworks until the reset (it fails quietly, `[RAG] Failed to generate embedding`). Keep an ingest under about 800 passages a day (the dry run gives the count), or ask the founder to turn on billing for the project. The script stops retrying when the error says "per day".
7. **Embeddings are kept on disk** in `looplaunch-app/.tmp/framework-embeddings/` (by passage text, git-ignored), so a file whose save fails is redone the next run without paying again. Delete the folder only if the embedding model changes.
8. **Network drops**: "TypeError: fetch failed" on the Supabase insert lost two files on 2026-12-24. Supabase calls now retry up to 6 times, and an insert retry first clears that batch's rows so nothing is doubled.
9. **Hung embedding calls**: on 2026-12-25 one call sat 25 minutes with no answer and no error (the Mac was on battery with the lid closed, so it slept and woke every 15 minutes). Each embedding call now gives up after 30 seconds and is retried. For long runs keep the Mac plugged in with the lid open: on battery with the lid closed macOS sleeps whatever `caffeinate` says.

10. **The general strategy template crowds out small industries**: `loop-strategy-template.docx` reads like every 7-day question, so on 2026-12-25 it took all four slots for an electronics brand (its best own passage came 6th, 0.674 vs 0.691) and for SaaS companies. The search now asks for 40 matches and keeps at least 3 from the business's own industry when they exist, plus the next best (`pickFrameworkMatches` in `src/lib/ai/industry-codes.ts`). "Mobile Accessories", chargers and smartwatches now count as electronics (cce), not fashion.

## Status (2026-12-25)
- Live: **1,795 passages** from 44 files (802 old + 993 new). The last two files loaded on 12-25: `Content Script - Fashion(comp.)_F&B(individual).docx` (104: fashion 61, fnb 42, general 1) and `FandB.docx` (47, fnb). Nothing left to load. Tags: fashion 551, beauty 421, fnb 358, neuromarketing 136, hfw 113, general 109, cce 104, saas 3.
- **Checked live on 12-25** with three real analyses (test copy of the app, founder's account, the built-in 7-day question): FITTR (Health & Fitness) searched as `hfw` and got 4 passages from `loop-hfw-batch1/5-pointers`; LittleBox (Fashion & Apparel) as `fashion`, 4 from the new fashion files (Clothes research x2, Fashion_25 Strategy Records, Footwear research); Boba Bhai (Food & Beverage) as `fnb`, 4 from `Food_and_Beverage_25_Strategy_Records`. Each plan used ideas from those passages (LittleBox's "Stranger Picks" is Fashion_25 record 34). Before the 12-24 fix none of these industries got their own documents.
- **25-business check on 12-25** (every dropdown option plus "F&B", "FnB", "HFW", "Cloud Kitchen", "Mobile Accessories", "AI Automation Agency" …, script in the session scratchpad `probe/every-industry.mts`): 24/25 get their own industry's passages today. Industries with no files (Home & Decor, Education & Coaching, Services, Other) get the general and neuromarketing passages, as designed.
- **Migration 015 run by the founder on 2026-12-25** (the second version, with set_config inside the function). Afterwards the 25-business check gave 25/25 twice in a row, 4 passages each, SaaS and electronics included; the public (anon) key still gets "permission denied" on the function.
- The SaaS dataset is one 3-passage file (`SaaS/Loop_Launch_SaaS_Framework.md`): software businesses have the thinnest material.
