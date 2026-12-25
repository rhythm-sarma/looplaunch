/**
 * Framework Retriever (RAG Pipeline for Loop Launch Proprietary Frameworks)
 *
 * 1. Generates 768-dim embeddings for questions using Gemini
 * 2. Performs vector cosine similarity search in Supabase (pgvector)
 * 3. Returns relevant framework passages to ground AI reasoning
 */

import { GoogleGenerativeAI } from "@google/generative-ai";
import { sharedCache } from "@/lib/cache/shared-cache";
import { getSupabase } from "@/lib/db/supabase";
import { industryFilter, pickFrameworkMatches } from "./industry-codes";

export interface FrameworkChunkMatch {
  id: number;
  doc_name: string;
  section: string | null;
  content: string;
  metadata: Record<string, any>;
  similarity: number;
}

export interface FrameworkRetrievalResult {
  matches: FrameworkChunkMatch[];
  formattedContext: string;
  used: boolean;
}

// ──────────────────────────────────────────────
// Embeddings Generator (Gemini)
// ──────────────────────────────────────────────

let genAI: GoogleGenerativeAI | null = null;

function getGeminiClient(): GoogleGenerativeAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!genAI) {
    genAI = new GoogleGenerativeAI(apiKey);
  }
  return genAI;
}

/**
 * Generate a 768-dimension vector embedding for input text.
 */
export async function generateEmbedding(text: string): Promise<number[] | null> {
  const client = getGeminiClient();
  if (!client) {
    console.warn("[RAG] GEMINI_API_KEY not configured — skipping embedding generation");
    return null;
  }

  try {
    const model = client.getGenerativeModel({ model: "gemini-embedding-001" });
    const result = await model.embedContent({
      content: { role: "user", parts: [{ text: text.slice(0, 8000) }] },
      outputDimensionality: 768,
    } as any);

    if (result.embedding && result.embedding.values) {
      return result.embedding.values;
    }
    return null;
  } catch (error: any) {
    console.warn("[RAG] Failed to generate embedding:", error?.message || error);
    return null;
  }
}

/** The frameworks only change when someone runs the ingest script, so a question asked again reuses its passages. */
const retrieved = sharedCache<FrameworkRetrievalResult | null>("framework-context", { ttlMs: 6 * 60 * 60 * 1000, max: 200, keep: (result) => result !== null });

/** What the search knows about the business: the profiler's industry, the onboarding pick and what it sells. */
export interface FrameworkBusiness {
  industry?: string;
  pickedIndustry?: string;
  coreOffer?: string;
}

/**
 * The text that gets embedded: the question plus one line about the business. The built-in 7-day
 * question names no industry ("Build a prioritized 7-Day execution strategy for Acme"), so without
 * this line it lands nearest the general passages and the café's own F&B research never comes up.
 */
export function frameworkQuery(question: string, business?: FrameworkBusiness): string {
  const industry = business?.industry?.trim() || business?.pickedIndustry?.trim();
  const offer = business?.coreOffer?.trim().replace(/\s+/g, " ").slice(0, 200);
  const about = [industry && `Industry: ${industry}.`, offer && `Sells: ${offer}`].filter(Boolean).join(" ");
  return about ? `${question.trim()}\n\nBusiness: ${about}` : question.trim();
}

/**
 * Retrieve framework knowledge relevant to a question and the business asking it.
 */
export async function retrieveFrameworkContext(
  question: string,
  business?: FrameworkBusiness,
  options?: {
    matchCount?: number;
    matchThreshold?: number;
  }
): Promise<FrameworkRetrievalResult> {
  const matchCount = options?.matchCount ?? 4;
  const matchThreshold = options?.matchThreshold ?? 0.35;
  const filter = industryFilter(business ?? {});
  const query = frameworkQuery(question, business);
  const key = JSON.stringify([query, filter ?? "", matchCount, matchThreshold]);
  return (
    (await retrieved.read(key, () => {
      console.log(`[RAG] Industry "${business?.industry ?? ""}" (picked "${business?.pickedIndustry ?? ""}") searches as: ${filter ?? "general only"}`);
      return searchFrameworks(query, filter, matchCount, matchThreshold);
    })) ?? NOTHING_FOUND
  );
}

const NOTHING_FOUND: FrameworkRetrievalResult = { matches: [], formattedContext: "", used: false };

/** Null when the search itself failed, so the next question tries again. */
async function searchFrameworks(question: string, industry: string | null, matchCount: number, matchThreshold: number): Promise<FrameworkRetrievalResult | null> {
  try {
    // 1. Generate embedding for user query
    const embedding = await generateEmbedding(question);
    if (!embedding || embedding.length === 0) {
      return null;
    }

    // 2. Query Supabase pgvector RPC
    const supabase = getSupabase();
    if (!supabase) {
      return null;
    }

    // Asks for ten times what it keeps, so the business's own industry can be picked out of them
    // (pickFrameworkMatches: the general strategy template otherwise takes every slot for some; an
    // AI agency's best SaaS passage came 23rd on 2026-12-25)
    const { data, error } = await supabase.rpc("match_framework_chunks", {
      query_embedding: embedding,
      match_count: matchCount * 10,
      match_threshold: matchThreshold,
      filter_industry: industry || null,
    });

    if (error) {
      // Table or function might not be migrated yet
      console.warn("[RAG] Supabase match_framework_chunks query notice:", error.message);
      return null;
    }

    const matches = pickFrameworkMatches((data || []) as FrameworkChunkMatch[], industry, matchCount);

    if (matches.length === 0) {
      console.log(`[RAG] No framework chunks matched threshold (${matchThreshold})`);
      return NOTHING_FOUND;
    }

    console.log(`[RAG] Retrieved ${matches.length} framework chunk(s) (${matches.map((m) => m.metadata?.industry ?? "?").join(", ")}) for query: "${question.slice(0, 50)}..."`);

    // 3. Format into structured markdown context for the prompt
    const formattedContext = matches
      .map((m, i) => {
        const docTitle = m.doc_name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
        const sectionHeader = m.section ? ` > ${m.section}` : "";
        const simPercent = Math.round(m.similarity * 100);
        return `[Framework Ref ${i + 1}] (${docTitle}${sectionHeader} | Relevance: ${simPercent}%)\n${m.content.trim()}`;
      })
      .join("\n\n---\n\n");

    return {
      matches,
      formattedContext,
      used: true,
    };
  } catch (err: any) {
    console.error("[RAG] Unexpected error during framework retrieval:", err?.message || err);
    return null;
  }
}
