/**
 * Loop Launch — Framework Document Ingestion Pipeline
 *
 * Reads PDF, DOCX, TXT, and Markdown framework files, chunks the content,
 * generates 768-dim Gemini embeddings, and stores them in Supabase (pgvector).
 *
 * Usage:
 *   npx tsx scripts/ingest-frameworks.ts [directory-or-file ...] [--dry]
 *   npm run ingest:frameworks
 *
 * Each path can be a folder (searched with its subfolders) or one file. --dry parses and tags the
 * files and prints what would be stored, without embedding or touching Supabase.
 * Re-running a file replaces its old passages (matched by file name).
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { createClient } from "@supabase/supabase-js";
import mammoth from "mammoth";
import { fileIndustryCodes, industrySections } from "../src/lib/ai/industry-codes";

// Load environment variables
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const targets = args.filter((a) => !a.startsWith("--"));

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

if (!DRY && (!SUPABASE_URL || !SUPABASE_KEY)) {
  console.error("❌ Error: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

if (!DRY && !GEMINI_KEY) {
  console.error("❌ Error: Missing GEMINI_API_KEY in .env.local");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL || "http://dry.invalid", SUPABASE_KEY || "dry");
const genAI = new GoogleGenerativeAI(GEMINI_KEY || "dry");
const embeddingModel = genAI.getGenerativeModel({ model: "gemini-embedding-001" });

// ──────────────────────────────────────────────
// Document Parsers
// ──────────────────────────────────────────────

async function parsePdf(filePath: string): Promise<string> {
  const buffer = fs.readFileSync(filePath);
  try {
    const { PDFParse } = await import("pdf-parse");
    const parser = new (PDFParse as any)({ data: buffer });
    await parser.load();
    const result = await parser.getText();
    await parser.destroy();

    if (typeof result === "string") return result;
    if (result && typeof result === "object" && "text" in result) {
      return (result as any).text;
    }
    return String(result || "");
  } catch (err: any) {
    // The raw bytes of a PDF are not text: storing them filled the search with junk, so the file is skipped
    throw new Error(`PDF could not be read (${err.message})`);
  }
}

async function parseDocx(filePath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value || "";
}

async function parseDocument(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") {
    return parsePdf(filePath);
  } else if (ext === ".docx") {
    return parseDocx(filePath);
  } else if (ext === ".txt" || ext === ".md") {
    return fs.readFileSync(filePath, "utf-8");
  } else {
    throw new Error(`Unsupported file type: ${ext}`);
  }
}

// ──────────────────────────────────────────────
// Chunking Strategy
// ──────────────────────────────────────────────

interface Chunk {
  text: string;
  section: string | null;
  chunkIndex: number;
}

function chunkText(text: string, chunkSize = 1000, overlap = 150): Chunk[] {
  // Clean whitespace
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n\n+/);
  const chunks: Chunk[] = [];
  let currentChunk = "";
  let currentSection: string | null = null;
  let chunkIndex = 0;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    // Detect if this paragraph looks like a heading
    if (
      (trimmed.length < 80 && (trimmed.startsWith("#") || /^[A-Z0-9\s:—–-]+$/.test(trimmed) || /^(Chapter|Section|Part|Module)\s+\d+/i.test(trimmed)))
    ) {
      currentSection = trimmed.replace(/^#+\s*/, "");
    }

    if (currentChunk.length + trimmed.length <= chunkSize) {
      currentChunk += (currentChunk ? "\n\n" : "") + trimmed;
    } else {
      if (currentChunk) {
        chunks.push({
          text: currentChunk,
          section: currentSection,
          chunkIndex: chunkIndex++,
        });
        // Keep overlap from end of current chunk
        const overlapText = currentChunk.slice(-overlap);
        currentChunk = overlapText + "\n\n" + trimmed;
      } else {
        // Single paragraph larger than chunkSize -> hard chunk
        let start = 0;
        while (start < trimmed.length) {
          const slice = trimmed.slice(start, start + chunkSize);
          chunks.push({
            text: slice,
            section: currentSection,
            chunkIndex: chunkIndex++,
          });
          start += chunkSize - overlap;
        }
        currentChunk = "";
      }
    }
  }

  if (currentChunk.trim()) {
    chunks.push({
      text: currentChunk.trim(),
      section: currentSection,
      chunkIndex: chunkIndex++,
    });
  }

  return chunks;
}

// ──────────────────────────────────────────────
// Industry & Metadata Detection
// ──────────────────────────────────────────────

function inferIndustry(filePath: string): string {
  const lower = filePath.toLowerCase();

  // Consumer-psychology research fits every business
  if (lower.includes("neuro") || lower.includes("psychology") || lower.includes("consumer-decision")) {
    return "neuromarketing";
  }

  // The same words the search uses (industry-codes.ts). A file named for two industries
  // ("Content Script - Fashion(comp.)_F&B(individual)") is general as a whole, and its parts are
  // tagged by their own headings in ingest()
  const named = fileIndustryCodes(path.basename(filePath));
  if (named.length === 1) return named[0];
  if (named.length > 1) return "general";

  // Older names and folders
  if (lower.includes("beauty") || lower.includes("skincare") || lower.includes("cosmetic")) {
    return "beauty";
  }
  if (lower.includes("fashion") || lower.includes("apparel") || lower.includes("clothing")) {
    return "fashion";
  }
  if (lower.includes("cce") || lower.includes("electronics") || lower.includes("gadget")) {
    return "cce";
  }
  if (lower.includes("fnb") || lower.includes("food") || lower.includes("beverage")) {
    return "fnb";
  }
  if (lower.includes("hfw") || lower.includes("fitness") || lower.includes("wellness") || lower.includes("health")) {
    return "hfw";
  }
  if (lower.includes("saas") || lower.includes("software") || lower.includes("cloud")) {
    return "saas";
  }
  if (lower.includes("fintech") || lower.includes("finance") || lower.includes("banking")) {
    return "fintech";
  }
  if (lower.includes("ecommerce") || lower.includes("e-commerce") || lower.includes("d2c") || lower.includes("retail")) {
    return "ecommerce";
  }

  return "general";
}

/**
 * The file's passages, each with its own industry: a document that covers several industries is
 * split at its industry headings (industrySections), and each part keeps its own code. Parts with
 * no heading of their own take the file's code. chunkIndex counts on across parts, so it stays
 * unique within the file.
 */
function taggedChunks(text: string, fileIndustry: string): (Chunk & { industry: string })[] {
  // Neuromarketing research is for everyone, whatever industry its examples mention
  const parts = fileIndustry === "neuromarketing" ? [{ code: null, text }] : industrySections(text);
  const out: (Chunk & { industry: string })[] = [];
  for (const part of parts) {
    for (const c of chunkText(part.text, 1000, 150)) {
      out.push({ ...c, chunkIndex: out.length, industry: part.code ?? fileIndustry });
    }
  }
  return out;
}

// ──────────────────────────────────────────────
// Embedding Generator
// ──────────────────────────────────────────────

async function getEmbeddingWithRetry(text: string, retries = 7): Promise<number[]> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      // A call can hang with no answer at all (2026-12-25: stuck 25 minutes on one passage), so
      // give up after 30 seconds and let the retry below try again
      const res = await embeddingModel.embedContent(
        {
          content: { role: "user", parts: [{ text: text.slice(0, 8000) }] },
          outputDimensionality: 768,
        } as any,
        { timeout: 30_000 },
      );
      return res.embedding.values;
    } catch (err: any) {
      // The daily allowance is used up: waiting minutes won't help, it resets at midnight Pacific
      if (attempt === retries || /per day|PerDay/i.test(`${err?.message} ${JSON.stringify(err?.errorDetails ?? "")}`)) throw err;
      // Busy (429/503) answers clear in seconds to a minute: wait 2, 4, 8 … up to 60 seconds
      const waitMs = Math.min(60_000, 2000 * 2 ** (attempt - 1));
      console.warn(`[RETRY] Embedding call failed (attempt ${attempt}/${retries}): ${err.message}. Retrying in ${waitMs / 1000}s...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw new Error("Failed to get embedding after retries");
}

/**
 * A Supabase call, tried again when the network drops ("TypeError: fetch failed" cost two files
 * on 2026-12-24 after their embeddings were already paid for). Errors Supabase itself returns
 * are not retried.
 */
async function withDbRetry(label: string, call: () => PromiseLike<{ error: { message: string } | null }>, retries = 6): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    let message: string;
    try {
      const { error } = await call();
      if (!error) return;
      if (!/fetch failed|network|ECONNRESET|ETIMEDOUT|socket/i.test(error.message)) throw new Error(`${label}: ${error.message}`);
      message = error.message;
    } catch (err: unknown) {
      message = err instanceof Error ? err.message : String(err);
      if (!/fetch failed|network|ECONNRESET|ETIMEDOUT|socket/i.test(message) || message.startsWith(label)) throw err;
    }
    if (attempt >= retries) throw new Error(`${label}: ${message}`);
    const waitMs = Math.min(30_000, 2000 * 2 ** (attempt - 1));
    console.warn(`   [RETRY] ${label} (${message}), attempt ${attempt}/${retries}. Retrying in ${waitMs / 1000}s...`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

/**
 * Embeddings already paid for, kept on disk by passage text (.tmp/ is git-ignored). Google's free
 * tier allows 1,000 embeddings a day for the whole project, the live app's questions included;
 * on 2026-12-24 two files lost theirs to a failed save and couldn't be redone that day.
 */
const EMBED_CACHE = path.resolve(process.cwd(), ".tmp/framework-embeddings");

async function cachedEmbedding(text: string): Promise<number[]> {
  const file = path.join(EMBED_CACHE, `${crypto.createHash("sha256").update(text.slice(0, 8000)).digest("hex")}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const embedding = await getEmbeddingWithRetry(text);
  fs.mkdirSync(EMBED_CACHE, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(embedding));
  // Small delay to prevent API rate limit bursts
  await new Promise((r) => setTimeout(r, 120));
  return embedding;
}

// ──────────────────────────────────────────────
// Main Ingestion Flow
// ──────────────────────────────────────────────

function findFrameworkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files = files.concat(findFrameworkFiles(fullPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (
        [".pdf", ".docx", ".txt", ".md"].includes(ext) &&
        !entry.name.startsWith(".") &&
        !entry.name.toLowerCase().startsWith("readme")
      ) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

async function ingest() {
  console.log("══════════════════════════════════════════════════════════════════");
  console.log("🚀 LOOP LAUNCH FRAMEWORK INGESTION PIPELINE (RAG)");
  console.log("══════════════════════════════════════════════════════════════════\n");

  const targetPaths = (targets.length ? targets : ["data/frameworks"]).map((t) => path.resolve(t));
  const files: string[] = [];
  for (const target of targetPaths) {
    console.log(`📂 Scanning: ${target}`);
    if (!fs.existsSync(target)) {
      console.error(`❌ Not found: ${target}`);
      process.exitCode = 1;
      continue;
    }
    if (fs.statSync(target).isFile()) files.push(target);
    else files.push(...findFrameworkFiles(target));
  }

  if (files.length === 0) {
    console.log(`⚠️ No PDF, DOCX, TXT, or MD files found in ${targetPaths.join(", ")}`);
    console.log(`💡 Copy your Loop Launch framework documents into: ${path.resolve("data/frameworks")}`);
    console.log(`   and run: npm run ingest:frameworks\n`);
    return;
  }

  console.log(`📑 Found ${files.length} document(s) to process:\n`);
  files.forEach((f, i) => console.log(`   ${i + 1}. ${path.relative(process.cwd(), f)}`));
  console.log("");

  let totalChunksIngested = 0;
  const failed: string[] = [];

  for (const file of files) {
    const docName = path.basename(file);
    const industry = inferIndustry(file);
    console.log(`\n──────────────────────────────────────────────────────────────`);
    console.log(`📄 Processing: ${docName}`);
    console.log(`🏷️ Inferred Industry: ${industry.toUpperCase()}`);

    try {
      const text = await parseDocument(file);
      console.log(`   Length: ${text.length} characters extracted`);

      if (text.length < 50) {
        console.warn(`   ⚠️ File seems empty or could not be parsed. Skipping.`);
        failed.push(docName);
        continue;
      }

      const chunks = taggedChunks(text, industry);
      const tagCounts = chunks.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c.industry]: (acc[c.industry] ?? 0) + 1 }), {});
      console.log(`   Generated ${chunks.length} semantic chunks (${Object.entries(tagCounts).map(([t, n]) => `${t} ${n}`).join(", ")})`);

      if (DRY) {
        totalChunksIngested += chunks.length;
        continue;
      }

      // 1. Embed every chunk first, so a failure halfway leaves the file's old passages in place
      console.log(`   Generating 768-dim vector embeddings via Gemini...`);
      const rows: any[] = [];

      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        process.stdout.write(`   Embedding chunk ${i + 1}/${chunks.length}...\r`);
        const embedding = await cachedEmbedding(c.text);

        rows.push({
          doc_name: docName,
          section: c.section,
          chunk_index: c.chunkIndex,
          content: c.text,
          embedding: embedding,
          metadata: {
            industry: c.industry,
            fileName: docName,
            chunkTotal: chunks.length,
          },
        });
      }
      console.log(`\n   ✅ Embeddings generated for all ${chunks.length} chunks.`);

      // 2. Delete previous chunks for this document (idempotent re-run)
      await withDbRetry("Could not clear the old chunks", () => supabase.from("framework_chunks").delete().eq("doc_name", docName));

      // 3. Insert into Supabase in batches of 25
      console.log(`   Saving chunks to Supabase framework_chunks table...`);
      const batchSize = 25;
      for (let b = 0; b < rows.length; b += batchSize) {
        const batch = rows.slice(b, b + batchSize);
        // A dropped reply may hide an insert that did land, so a retry clears this batch's rows first
        const indexes = batch.map((r) => r.chunk_index as number);
        let tries = 0;
        await withDbRetry("Supabase insert failed", async () => {
          if (tries++ > 0) {
            const { error } = await supabase.from("framework_chunks").delete().eq("doc_name", docName).in("chunk_index", indexes);
            if (error) return { error };
          }
          return supabase.from("framework_chunks").insert(batch);
        });
      }

      console.log(`   🎉 Successfully ingested ${chunks.length} chunks from ${docName}!`);
      totalChunksIngested += chunks.length;
    } catch (err: any) {
      console.error(`   ❌ Error processing ${docName}:`, err.message);
      failed.push(docName);
    }
  }

  console.log(`\n══════════════════════════════════════════════════════════════════`);
  console.log(DRY ? `✅ DRY RUN COMPLETE (nothing stored)` : `✅ INGESTION COMPLETE!`);
  console.log(`   Total chunks ${DRY ? "that would be stored" : "indexed in Supabase"}: ${totalChunksIngested}`);
  if (failed.length) {
    console.log(`   ❌ Failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
  console.log(`   The AI will now retrieve from these framework documents before answering.`);
  console.log(`══════════════════════════════════════════════════════════════════\n`);
}

ingest().catch((err) => {
  console.error("Fatal ingestion error:", err);
  process.exit(1);
});
