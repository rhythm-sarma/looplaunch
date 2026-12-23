/**
 * Intelligence Store — Supabase persistent storage with in-memory caching.
 *
 * "Research Once, Answer Many Times"
 *
 * Persists all onboarding intelligence, SWOT diagnosis, market research,
 * and chat history to Supabase Postgres (sessions table).
 * Falls back gracefully to in-memory cache if Supabase is offline.
 */

import type {
  IntelligenceSession,
  PipelineStatus,
  ChatMessage,
  OnboardingInput,
  CompanyIntelligence,
  CompetitorIntelligence,
  MarketIntelligence,
  StrategicDiagnosis,
} from "./types";
import { sharedCache } from "@/lib/cache/shared-cache";
import { getSupabase } from "@/lib/db/supabase";
import { displayDomain, userQuestions, type SessionSummary } from "./summary";
import { followUpToDelete, putBack } from "./plan";

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────

const SESSIONS_TABLE = "sessions";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours in-memory TTL
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

// ──────────────────────────────────────────────
// In-Memory Cache (global singleton for fast reads & HMR survival)
// ──────────────────────────────────────────────

const globalStore = globalThis as unknown as {
  __intelligenceStore?: Map<string, IntelligenceSession>;
  __cleanupTimer?: ReturnType<typeof setInterval>;
  __sessionLoads?: Map<string, Promise<IntelligenceSession | undefined>>;
  __sessionSaves?: Map<string, { next: Save | null }>;
  __questionCounts?: Map<string, Map<string, QuestionCount>>;
};

function getMemoryStore(): Map<string, IntelligenceSession> {
  if (!globalStore.__intelligenceStore) {
    globalStore.__intelligenceStore = new Map();

    if (!globalStore.__cleanupTimer) {
      globalStore.__cleanupTimer = setInterval(() => {
        cleanupExpiredMemory();
      }, CLEANUP_INTERVAL_MS);
      // Tidying up is no reason to keep a process (a test, a shutdown) alive
      globalStore.__cleanupTimer.unref?.();
    }
  }
  return globalStore.__intelligenceStore;
}

// ──────────────────────────────────────────────
// Database Row ↔ Session Mapping
// ──────────────────────────────────────────────

/** Supabase row shape (snake_case columns) */
interface SessionRow {
  id: string;
  status: string;
  status_message: string | null;
  onboarding_input: OnboardingInput;
  company_intelligence: CompanyIntelligence | null;
  competitor_intelligence: CompetitorIntelligence[] | null;
  market_intelligence: MarketIntelligence | null;
  diagnosis: StrategicDiagnosis | null;
  messages: ChatMessage[] | null;
  conversation_summary: string | null;
  error: string | null;
  user_id?: string | null;
  created_at: string;
  updated_at: string;
}

/** Convert an IntelligenceSession to a Supabase row for insert/upsert. */
function sessionToRow(session: IntelligenceSession): SessionRow {
  return {
    id: session.id,
    status: session.status,
    status_message: session.statusMessage || null,
    onboarding_input: session.onboardingInput,
    company_intelligence: session.companyIntelligence || null,
    competitor_intelligence: session.competitorIntelligence || null,
    market_intelligence: session.marketIntelligence || null,
    diagnosis: session.diagnosis || null,
    messages: session.messages || [],
    conversation_summary: session.conversationSummary || null,
    error: session.error || null,
    // Only sent when set, so anonymous saves still work before migration 005 is run.
    ...(session.userId ? { user_id: session.userId } : {}),
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  };
}

/** Convert a Supabase row back to an IntelligenceSession. */
function rowToSession(row: SessionRow): IntelligenceSession {
  const session: IntelligenceSession = {
    id: row.id,
    status: row.status as PipelineStatus,
    statusMessage: row.status_message || "",
    onboardingInput: row.onboarding_input,
    messages: row.messages || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (row.company_intelligence) session.companyIntelligence = row.company_intelligence;
  if (row.competitor_intelligence) session.competitorIntelligence = row.competitor_intelligence;
  if (row.market_intelligence) session.marketIntelligence = row.market_intelligence;
  if (row.diagnosis) session.diagnosis = row.diagnosis;
  if (row.conversation_summary) session.conversationSummary = row.conversation_summary;
  if (row.error) session.error = row.error;
  if (row.user_id) session.userId = row.user_id;

  return session;
}

/** Convert a partial camelCase update object to snake_case columns for Supabase. */
function partialUpdatesToRow(
  updates: Partial<Omit<IntelligenceSession, "id" | "createdAt">>
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (updates.status !== undefined) row.status = updates.status;
  if (updates.statusMessage !== undefined) row.status_message = updates.statusMessage;
  if (updates.onboardingInput !== undefined) row.onboarding_input = updates.onboardingInput;
  if (updates.companyIntelligence !== undefined) row.company_intelligence = updates.companyIntelligence;
  if (updates.competitorIntelligence !== undefined) row.competitor_intelligence = updates.competitorIntelligence;
  if (updates.marketIntelligence !== undefined) row.market_intelligence = updates.marketIntelligence;
  if (updates.diagnosis !== undefined) row.diagnosis = updates.diagnosis;
  if (updates.messages !== undefined) row.messages = updates.messages;
  if (updates.conversationSummary !== undefined) row.conversation_summary = updates.conversationSummary;
  if (updates.error !== undefined) row.error = updates.error;
  if (updates.userId !== undefined) row.user_id = updates.userId;
  // updated_at is handled by the DB trigger, but we set it here too for consistency
  if (updates.updatedAt !== undefined) row.updated_at = updates.updatedAt;
  return row;
}

// ──────────────────────────────────────────────
// Reading and saving rows
// ──────────────────────────────────────────────

/** Reads an analysis from Supabase into memory. Requests for the same one at the same moment share the read (and the object). */
function loadSession(sessionId: string): Promise<IntelligenceSession | undefined> {
  const loads = (globalStore.__sessionLoads ??= new Map());
  const already = loads.get(sessionId);
  if (already) return already;

  const load = (async () => {
    try {
      const supabase = getSupabase();
      if (!supabase) return undefined;
      const { data, error } = await supabase.from(SESSIONS_TABLE).select("*").eq("id", sessionId).single();
      if (!data || error) return undefined;
      const session = rowToSession(data as SessionRow);
      getMemoryStore().set(sessionId, session);
      console.log(`[Supabase Store] Hydrated session ${sessionId} from Supabase.`);
      return session;
    } catch (error) {
      console.warn(`[Supabase Store] Error querying session ${sessionId}:`, error);
      return undefined;
    }
  })().finally(() => loads.delete(sessionId));
  loads.set(sessionId, load);
  return load;
}

type SaveResult = { message: string } | null;
interface Save {
  row: Record<string, unknown>;
  result: Promise<SaveResult>;
  finish: (result: SaveResult) => void;
}

function newSave(): Save {
  let finish!: Save["finish"];
  const result = new Promise<SaveResult>((resolve) => (finish = resolve));
  return { row: {}, result, finish };
}

/**
 * Saves some columns of an analysis. One save per analysis is on its way at a time, and what
 * changes meanwhile goes together in the next one: ticking five days quickly is two saves, not
 * five, and an older save can't land on top of a newer one. Resolves with the error, or null.
 */
function saveFields(sessionId: string, row: Record<string, unknown>): Promise<SaveResult> {
  if (!getSupabase()) return Promise.resolve(null);
  const saves = (globalStore.__sessionSaves ??= new Map());
  const busy = saves.get(sessionId);
  const save = busy ? (busy.next ??= newSave()) : newSave();
  Object.assign(save.row, row);
  if (!busy) void runSaves(sessionId, save);
  return save.result;
}

async function runSaves(sessionId: string, first: Save): Promise<void> {
  const saves = globalStore.__sessionSaves!;
  const queue: { next: Save | null } = { next: null };
  saves.set(sessionId, queue);
  for (let save: Save | null = first; save; save = queue.next) {
    queue.next = null;
    save.finish(await sendFields(sessionId, save.row));
  }
  saves.delete(sessionId);
}

async function sendFields(sessionId: string, row: Record<string, unknown>): Promise<SaveResult> {
  const owner = getMemoryStore().get(sessionId)?.userId;
  forgetSummaries(owner);
  try {
    const { error } = await getSupabase()!.from(SESSIONS_TABLE).update(row).eq("id", sessionId);
    return error;
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) };
  } finally {
    forgetSummaries(owner);
  }
}

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Generate a unique session ID.
 */
export function generateSessionId(): string {
  const timestamp = Date.now().toString(36);
  // Random UUID bits, not Math.random: the ID is the only thing guarding an unowned analysis.
  const random = globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return `ll_${timestamp}_${random}`;
}

/**
 * Create a new intelligence session.
 */
export async function createSession(
  input: IntelligenceSession["onboardingInput"],
  userId?: string
): Promise<IntelligenceSession> {
  const memory = getMemoryStore();
  const session: IntelligenceSession = {
    id: generateSessionId(),
    status: "idle",
    statusMessage: "Session created",
    onboardingInput: input,
    userId,
    messages: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Cache in-memory
  memory.set(session.id, session);

  // Persist to Supabase
  forgetSummaries(userId);
  try {
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase
        .from(SESSIONS_TABLE)
        .insert(sessionToRow(session));

      if (error) {
        console.warn(`[Supabase Store] Failed to persist new session ${session.id}:`, error.message);
      } else {
        console.log(`[Supabase Store] Created session ${session.id} in Supabase.`);
      }
    }
  } catch (error) {
    console.warn(`[Supabase Store] Failed to persist new session ${session.id} (in-memory preserved):`, error);
  }
  forgetSummaries(userId);

  return session;
}

function createTestSession(id: string): IntelligenceSession {
  return {
    id,
    status: "ready",
    statusMessage: "Intelligence gathering complete. Ready for questions.",
    onboardingInput: {
      companyName: "Acme SaaS",
      website: "https://acme.example.com",
      role: "Founder / Co-founder",
      industry: "Tech & SaaS",
      stage: "1 to 3 years",
      coreOffer: "B2B Software & Marketing Operations Suite",
      audience: ["Other businesses", "Young professionals"],
      salesChannels: ["Own website", "Instagram / DMs"],
      biggestHeadache: "Posting but no sales",
      thirtyDayGoal: "More sales",
    },
    companyIntelligence: {
      name: "Acme SaaS",
      website: "https://acme.example.com",
      industry: "B2B Software / E-commerce Infrastructure",
      description: "Modern cloud platform solving e-commerce and marketing operational bottlenecks.",
      valueProposition: "High-velocity modern software with transparent pricing and agile ergonomics.",
      products: ["Cloud Suite", "Analytics Engine", "Strategic Intelligence"],
      targetSegments: ["Founders", "Growth Marketers", "E-commerce Operators"],
      brandTone: "Sharp, forward-thinking, pragmatic",
      strengths: ["Fast onboarding", "Modern UX", "High agility and velocity"],
      weaknesses: ["Emerging brand recognition compared to legacy incumbents"],
      currentChannels: ["Organic Discovery", "Founder Network", "Direct Outbound"],
      contentThemes: ["Modern Tooling Teardowns", "Growth Frameworks"],
      technologyStack: ["Next.js", "TypeScript", "Cloud-native microservices"],
    },
    competitorIntelligence: [
      {
        name: "Shopify",
        website: "https://shopify.com",
        description: "Leading global commerce platform offering hosted store software.",
        valueProposition: "All-in-one commerce solution with massive app store ecosystem.",
        products: ["Shopify Basic", "Shopify Plus", "Shop Payments"],
        targetSegments: ["SMB Merchants", "Enterprise Brands"],
        strengths: ["Huge ecosystem", "High brand recognition", "App store variety"],
        weaknesses: ["Transaction fees on non-native payments", "Expensive app stack costs"],
        marketingChannels: ["Search Ads", "Brand Sponsorships", "Partner Network"],
        contentStrategy: "High-volume founder case studies and commerce guides",
        differentiators: ["Industry standard ecosystem with extensive third-party integration"],
        pricing: "Tiered subscription + app add-ons + transaction fees",
      },
    ],
    marketIntelligence: {
      industryOverview: "Dynamic digital commerce and marketing technology market undergoing rapid transformation toward specialist tools.",
      marketSize: "Multi-billion dollar global addressable market with double-digit CAGR",
      growthTrends: [
        "Shift from bloated legacy suites to specialized agile tooling",
        "Demand for real-time intelligence over static dashboards",
      ],
      keyPlayers: ["Legacy Incumbents", "Agile Challengers", "AI-native platforms"],
      emergingTrends: ["Transparent usage-based pricing", "AI-assisted marketing execution"],
      customerBehaviors: ["Independent research before buying", "High UX sensitivity"],
      regulations: ["GDPR / SOC2"],
      opportunities: ["Disrupt slow, expensive legacy competitors by highlighting TCO"],
      threats: ["Incumbent bundling of shallow copycat features"],
    },
    diagnosis: {
      swot: {
        strengths: ["Modern tech stack", "Fast iteration cycle", "Transparent pricing"],
        weaknesses: ["Smaller top-of-funnel reach than legacy players"],
        opportunities: ["Position as agile alternative to legacy complexity"],
        threats: ["Aggressive incumbent discounting"],
      },
      positioning: {
        current: "Fast-moving specialist in high-growth category",
        ideal: "The premier modern intelligence platform for growth teams",
        gap: "Transition from feature messaging to high-leverage business outcomes",
      },
      competitiveAnalysis: {
        advantages: ["10x faster time to value", "Lower total cost of ownership"],
        disadvantages: ["Smaller enterprise sales partner network"],
        differentiationOpportunities: ["Highlight agility, speed, and transparent pricing"],
      },
      keyInsights: [
        "Focus on high-intent search and comparative positioning against legacy fees.",
        "Target operators dissatisfied with expensive, monolithic apps.",
      ],
      strategicPriorities: [
        "Deploy intent-driven comparative landing pages.",
        "Accelerate outbound to dissatisfied incumbent customers.",
      ],
      channelRecommendations: [
        { channel: "Intent Search", reasoning: "Captures buyers actively looking to switch", priority: "high" },
        { channel: "Strategic Teardowns", reasoning: "Builds high-trust authority with founders", priority: "high" },
      ],
      generatedAt: new Date().toISOString(),
    },
    messages: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Get a session by ID (checks memory first, falls back to Supabase).
 */
export async function getSession(
  sessionId: string
): Promise<IntelligenceSession | undefined> {
  const memory = getMemoryStore();
  let session = memory.get(sessionId);

  // If not in memory, query Supabase
  session ??= await loadSession(sessionId);

  // Demo analyses, for trying the app without a database. Never beside real ones: anyone could
  // fill the server's memory with made-up test_ IDs.
  if (!session && !getSupabase() && (sessionId === "test" || sessionId.startsWith("test_") || sessionId === "demo")) {
    session = createTestSession(sessionId);
    memory.set(sessionId, session);
  }

  if (!session) return undefined;

  // The TTL only bounds the in-memory cache. Analyses saved in Supabase stay openable from
  // History forever; the cleanup timer just drops them from memory until the next read.
  // Without a database, memory is the only copy, so old sessions expire for real.
  if (!getSupabase()) {
    const age = Date.now() - new Date(session.createdAt).getTime();
    if (age > SESSION_TTL_MS) {
      memory.delete(sessionId);
      return undefined;
    }
  }

  return session;
}

/**
 * Add messages to the end of an analysis's conversation, saved together: a question and its
 * answer are one save (each save sends the whole conversation).
 */
export async function addMessagesToSession(sessionId: string, added: ChatMessage[]): Promise<ChatMessage[]> {
  const session = await getSession(sessionId);
  if (!session) return [];

  session.messages ??= [];
  session.messages.push(...added);
  session.updatedAt = new Date().toISOString();
  getMemoryStore().set(sessionId, session);

  const error = await saveFields(sessionId, { messages: session.messages, updated_at: session.updatedAt });
  if (error) console.warn(`[Supabase Store] Error persisting messages to session ${sessionId}:`, error.message);
  return session.messages;
}

/** Reads several analyses into memory with one query, for a job about to go through them one by one. */
export async function preloadSessions(sessionIds: string[]): Promise<void> {
  const memory = getMemoryStore();
  const missing = [...new Set(sessionIds)].filter((id) => !memory.has(id));
  const supabase = getSupabase();
  if (missing.length < 2 || !supabase) return;
  const { data, error } = await supabase.from(SESSIONS_TABLE).select("*").in("id", missing);
  if (error) return console.warn("[Supabase Store] Error preloading sessions:", error.message);
  for (const row of data as SessionRow[]) if (!memory.has(row.id)) memory.set(row.id, rowToSession(row));
}

/**
 * Change fields on one saved message (a strategy's plan, its scripts, the days ticked off).
 * Works on the session's own messages array, like addMessagesToSession, so an answer added
 * meanwhile isn't lost. Returns the updated message, or null if it isn't there.
 */
export async function updateMessage(
  sessionId: string,
  messageId: string,
  patch: Partial<Omit<ChatMessage, "id" | "role">>
): Promise<ChatMessage | null> {
  const session = await getSession(sessionId);
  const messages = session?.messages;
  const index = messages?.findIndex((m) => m.id === messageId) ?? -1;
  if (!session || !messages || index < 0) return null;

  messages[index] = { ...messages[index], ...patch };
  session.updatedAt = new Date().toISOString();
  getMemoryStore().set(sessionId, session);

  const error = await saveFields(sessionId, { messages, updated_at: session.updatedAt });
  if (error) console.warn(`[Supabase Store] Error updating a message in session ${sessionId}:`, error.message);
  return messages[index];
}

/**
 * Change several saved messages in one save, all or none: a script put into the plan changes the
 * script, its day in the plan and the answer that offered it together (script-change.ts), so a
 * reload never finds half of it. Null, with nothing changed, if any of them isn't there.
 */
export async function updateMessages(
  sessionId: string,
  patches: { id: string; patch: Partial<Omit<ChatMessage, "id" | "role">> }[]
): Promise<ChatMessage[] | null> {
  const session = await getSession(sessionId);
  const messages = session?.messages;
  if (!session || !messages) return null;
  const at = patches.map((p) => messages.findIndex((m) => m.id === p.id));
  if (at.some((i) => i < 0)) return null;
  patches.forEach((p, k) => {
    messages[at[k]] = { ...messages[at[k]], ...p.patch };
  });
  session.updatedAt = new Date().toISOString();
  getMemoryStore().set(sessionId, session);

  const error = await saveFields(sessionId, { messages, updated_at: session.updatedAt });
  if (error) console.warn(`[Supabase Store] Error updating messages in session ${sessionId}:`, error.message);
  return at.map((i) => messages[i]);
}

/**
 * Delete one follow-up from an analysis: a question with Loopy's answer to it, or an answer saved
 * without its question (plan.ts followUpToDelete says which messages). Works on the session's own
 * messages array, like addMessagesToSession, so the copy in memory never serves the old conversation
 * and an answer saved meanwhile isn't lost. "refused" for a strategy or the prompt that asked for it;
 * "failed" when the save didn't go through, and then they're back in memory too.
 */
export async function deleteFollowUp(
  sessionId: string,
  messageId: string
): Promise<{ removed: string[] } | "not-found" | "refused" | "failed"> {
  const session = await getSession(sessionId);
  const messages = session?.messages;
  if (!session || !messages?.some((m) => m.id === messageId)) return "not-found";
  const ids = followUpToDelete(messages, messageId);
  if (!ids) return "refused";

  const before = [...messages];
  const gone = new Set(ids);
  messages.splice(0, messages.length, ...messages.filter((m) => !gone.has(m.id)));
  session.updatedAt = new Date().toISOString();
  getMemoryStore().set(sessionId, session);

  const error = await saveFields(sessionId, { messages, updated_at: session.updatedAt });
  if (error) {
    console.warn(`[Supabase Store] Error deleting a question in session ${sessionId}:`, error.message);
    // The database still has them, so memory should too
    messages.splice(0, messages.length, ...putBack(messages, before, ids));
    return "failed";
  }
  return { removed: ids };
}

/**
 * Get the full conversation history for a session.
 */
export async function getSessionMessages(sessionId: string): Promise<ChatMessage[]> {
  const session = await getSession(sessionId);
  return session?.messages || [];
}

/**
 * Update rolling conversation summary for long conversations.
 */
export async function updateConversationSummary(
  sessionId: string,
  summary: string
): Promise<void> {
  const session = await getSession(sessionId);
  if (session) {
    session.conversationSummary = summary;
    session.updatedAt = new Date().toISOString();
    getMemoryStore().set(sessionId, session);

    const error = await saveFields(sessionId, { conversation_summary: summary, updated_at: session.updatedAt });
    if (error) console.warn(`[Supabase Store] Error updating summary for ${sessionId}:`, error.message);
  }
}

/**
 * Update a session's status and optional fields.
 */
export async function updateSession(
  sessionId: string,
  updates: Partial<Omit<IntelligenceSession, "id" | "createdAt">>
): Promise<IntelligenceSession | undefined> {
  const memory = getMemoryStore();
  let session = memory.get(sessionId);

  if (!session) {
    session = await getSession(sessionId);
  }
  if (!session) return undefined;

  const updated: IntelligenceSession = {
    ...session,
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  memory.set(sessionId, updated);

  // Persist update to Supabase (upsert to handle edge cases)
  const error = await saveFields(sessionId, { ...partialUpdatesToRow(updates), updated_at: updated.updatedAt });
  if (error) {
    // If update fails (row doesn't exist), try upsert with full row
    console.warn(`[Supabase Store] Update failed for ${sessionId}, attempting upsert:`, error.message);
    try {
      const { error: upsertError } = await getSupabase()!
        .from(SESSIONS_TABLE)
        .upsert(sessionToRow(memory.get(sessionId) ?? updated), { onConflict: "id" });
      if (upsertError) console.warn(`[Supabase Store] Upsert also failed for ${sessionId}:`, upsertError.message);
    } catch (e) {
      console.warn(`[Supabase Store] Error updating session ${sessionId}:`, e);
    }
  }

  return updated;
}

/**
 * Update just the pipeline status with a message.
 */
export async function updateStatus(
  sessionId: string,
  status: PipelineStatus,
  statusMessage: string
): Promise<void> {
  await updateSession(sessionId, { status, statusMessage });
}

/**
 * Delete one analysis, only if `ownerId` owns it. A single conditional delete, so ownership
 * is checked without downloading the (large) research data first.
 */
export async function deleteOwnedSession(
  sessionId: string,
  ownerId: string
): Promise<"deleted" | "not-found" | "failed"> {
  const memory = getMemoryStore();
  const supabase = getSupabase();
  if (!supabase) {
    if (memory.get(sessionId)?.userId !== ownerId) return "not-found";
    memory.delete(sessionId);
    return "deleted";
  }

  forgetSummaries(ownerId);
  const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .delete()
    .eq("id", sessionId)
    .eq("user_id", ownerId)
    .select("id");
  if (error) {
    console.warn(`[Supabase Store] Error deleting session ${sessionId}:`, error.message);
    return "failed";
  }
  if (!data?.length) return "not-found";
  memory.delete(sessionId);
  forgetSummaries(ownerId);
  return "deleted";
}

/**
 * Delete every analysis a user owns (when they delete their account).
 * Returns false if the database delete failed.
 */
export async function deleteSessionsForUser(userId: string): Promise<boolean> {
  const memory = getMemoryStore();
  for (const [id, session] of memory) {
    if (session.userId === userId) memory.delete(id);
  }
  const supabase = getSupabase();
  if (!supabase) return true;

  const { error } = await supabase.from(SESSIONS_TABLE).delete().eq("user_id", userId);
  forgetSummaries(userId);
  globalStore.__questionCounts?.delete(userId);
  if (error) {
    console.warn(`[Supabase Store] Error deleting sessions for user ${userId}:`, error.message);
    return false;
  }
  return true;
}

/**
 * List all active sessions.
 */
export async function listSessions(): Promise<IntelligenceSession[]> {
  try {
    const supabase = getSupabase();
    if (supabase) {
      const { data, error } = await supabase
        .from(SESSIONS_TABLE)
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(50);

      if (data && !error) {
        return (data as SessionRow[]).map(rowToSession);
      }

      if (error) {
        console.warn("[Supabase Store] Error listing sessions:", error.message);
      }
    }
  } catch (error) {
    console.warn("[Supabase Store] Error listing sessions:", error);
  }

  return Array.from(getMemoryStore().values());
}

/** What the lists show from an analysis's chat, and the version of the analysis it was counted from. */
interface QuestionCount {
  version: string;
  questionCount: number;
  lastQuestion?: string;
}

const countQuestions = (version: string, messages: ChatMessage[] | null | undefined): QuestionCount => {
  const questions = userQuestions(messages ?? []);
  return { version, questionCount: questions.length, lastQuestion: questions[questions.length - 1] };
};

// Every change made here clears the owner's list; the half minute covers changes made elsewhere.
const summaryLists = sharedCache<SessionSummary[] | null>("session-summaries", { ttlMs: 30_000, keep: (list) => list !== null });

function forgetSummaries(userId: string | undefined) {
  if (userId) summaryLists.drop(userId);
}

/**
 * One user's analyses, newest first, trimmed to what the dashboard and History show.
 * Only the database knows owners, so this is Supabase-only.
 */
export async function listSessionSummaries(userId: string, limit = 50): Promise<SessionSummary[]> {
  if (!getSupabase()) return [];
  const list = await summaryLists.read(userId, () => readSummaries(userId));
  return list?.slice(0, limit) ?? [];
}

/** Most analyses a list shows */
const LIST_LIMIT = 50;
const LIST_COLUMNS =
  "id, status, company_name:company_intelligence->>name, given_name:onboarding_input->>companyName, website:onboarding_input->>website, industry:onboarding_input->>industry, created_at, updated_at";

interface SummaryRow {
  id: string;
  status: string;
  company_name: string | null;
  given_name: string | null;
  website: string | null;
  industry: string | null;
  created_at: string;
  updated_at: string;
  messages?: ChatMessage[] | null;
}

/**
 * The chats are by far the biggest part of an analysis and only their question count is shown, so
 * they're read once per person; after that, only the chats that changed since are looked at again
 * (the database moves updated_at on every change).
 */
async function readSummaries(userId: string): Promise<SessionSummary[] | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  try {
    const everyone = (globalStore.__questionCounts ??= new Map());
    const known = everyone.get(userId);
    const { data, error } = await supabase
      .from(SESSIONS_TABLE)
      .select(known ? LIST_COLUMNS : `${LIST_COLUMNS}, messages`)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(LIST_LIMIT);
    if (error) {
      console.warn("[Supabase Store] Error listing sessions for user:", error.message);
      return null;
    }
    const rows = (data ?? []) as unknown as SummaryRow[];

    const counts = new Map<string, QuestionCount>();
    const changed: SummaryRow[] = [];
    for (const row of rows) {
      const before = known?.get(row.id);
      const open = getMemoryStore().get(row.id);
      if (before?.version === row.updated_at) counts.set(row.id, before);
      else if (!known) counts.set(row.id, countQuestions(row.updated_at, row.messages));
      else if (open) counts.set(row.id, countQuestions(row.updated_at, open.messages));
      else changed.push(row);
    }
    if (changed.length) {
      const { data: chats, error: chatsError } = await supabase
        .from(SESSIONS_TABLE)
        .select("id, messages")
        .in("id", changed.map((row) => row.id));
      if (chatsError) {
        console.warn("[Supabase Store] Error counting questions:", chatsError.message);
        return null;
      }
      const messagesOf = new Map((chats as { id: string; messages: ChatMessage[] | null }[]).map((c) => [c.id, c.messages]));
      for (const row of changed) counts.set(row.id, countQuestions(row.updated_at, messagesOf.get(row.id)));
    }
    everyone.delete(userId);
    everyone.set(userId, counts);
    if (everyone.size > 500) everyone.delete(everyone.keys().next().value!);

    return rows.map((row) => ({
      id: row.id,
      companyName: row.given_name || row.company_name || displayDomain(row.website ?? undefined) || "Untitled analysis",
      website: row.website || "",
      industry: row.industry || "",
      status: row.status as PipelineStatus,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      questionCount: counts.get(row.id)?.questionCount ?? 0,
      lastQuestion: counts.get(row.id)?.lastQuestion,
    }));
  } catch (error) {
    console.warn("[Supabase Store] Error listing sessions for user:", error);
    return null;
  }
}

/**
 * Give an unowned analysis to a user (used right after login).
 * Returns false if it doesn't exist or already belongs to someone else.
 */
export async function claimSession(sessionId: string, userId: string): Promise<boolean> {
  const session = await getSession(sessionId);
  if (!session) return false;
  if (session.userId === userId) return true;
  if (session.userId) return false;

  const updated = await updateSession(sessionId, { userId });
  return !!updated;
}

// ──────────────────────────────────────────────
// Internal Cleanup (in-memory)
// ──────────────────────────────────────────────

function cleanupExpiredMemory(): void {
  const memory = getMemoryStore();
  const now = Date.now();
  for (const [id, session] of memory.entries()) {
    // Counted from the last change, so an older analysis someone is working on stays in memory
    const age = now - new Date(session.updatedAt).getTime();
    if (age > SESSION_TTL_MS) {
      memory.delete(id);
    }
  }
}
