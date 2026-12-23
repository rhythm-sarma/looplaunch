/**
 * Intelligence Pipeline — Core Type Definitions
 *
 * These types define the shape of data flowing through the
 * Research → Understand → Diagnose → Answer pipeline.
 */

// ──────────────────────────────────────────────
// Onboarding Input (from frontend)
// ──────────────────────────────────────────────

export interface OnboardingInput {
  /** Q1: Website or primary page URL */
  website: string;
  /** Q2: Role in the brand */
  role: string;
  /** Q3: Industry */
  industry: string;
  /** Q4: Business stage */
  stage: string;
  /** Q5: Core offer / product description */
  coreOffer: string;
  /** Q6: Who buys from you (all that apply; up to 2 before 2026-12-23) */
  audience: string[];
  /** Q7: Where do you sell (all that apply) */
  salesChannels: string[];
  /** Q8: Biggest marketing headache */
  biggestHeadache: string;
  /** Q9: 30-day goal */
  thirtyDayGoal: string;
  /** Derived: Company name extracted from website / crawl */
  companyName?: string;
  /**
   * Optional pitch deck or company PDF the founder uploaded. Only its name and size are kept
   * on the analysis; the text is read once by the business profile (see gather/route.ts).
   */
  pitchDeck?: PitchDeckInfo;
  /**
   * The day the founder's 7 days start (YYYY-MM-DD, their own date), from "When do you want to
   * start?". Unset for analyses from before 2026-12-22: those stay Monday-first (start-date.ts).
   */
  startDate?: string;
}

/** An uploaded pitch deck, as /api/intelligence/deck reads it. */
export interface PitchDeckInfo {
  fileName: string;
  /** Pages (PDF) or slides (PowerPoint) */
  pages: number;
  kind: "pdf" | "pptx";
}

/** What the upload returns and the onboarding sends with the answers: the deck plus its text. */
export interface PitchDeckUpload extends PitchDeckInfo {
  text: string;
}

// ──────────────────────────────────────────────
// Raw Crawl Data
// ──────────────────────────────────────────────

export interface CrawledPage {
  url: string;
  title: string;
  metaDescription: string;
  headings: string[];
  mainContent: string;
  links: string[];
  crawledAt: string;
  success: boolean;
  error?: string;
}

export interface CrawlResult {
  pages: CrawledPage[];
  domain: string;
  totalPages: number;
  crawledAt: string;
}

// ──────────────────────────────────────────────
// Structured Intelligence (output from Gemini)
// ──────────────────────────────────────────────

export interface CompanyIntelligence {
  name: string;
  website: string;
  industry: string;
  subIndustry?: string;
  description: string;
  valueProposition: string;
  products: string[];
  businessModel?: string;
  targetSegments: string[];
  geography?: string;
  pricingAndPositioning?: string;
  brandTone: string;
  strengths: string[];
  weaknesses: string[];
  currentChannels: string[];
  contentThemes: string[];
  technologyStack: string[];
  rawCrawlData?: CrawlResult;
  /** Confidence score (0.0 to 1.0) for extracted attributes */
  attributeConfidence?: Record<string, number>;
  /** Exact quote evidence from the crawled website */
  evidenceSnippets?: Record<string, string>;
  /** What they sell in plain shopper words, e.g. "smartphones" or "thrift clothing" */
  category?: string;
  /** Searches real buyers type when they shop in this category */
  searchTerms?: string[];
  /** Competitors the profiler is confident about, checked against search results later */
  likelyCompetitors?: Array<{ name: string; domain?: string; type?: "direct" | "indirect" }>;
  /** True when the business sells physical goods (turns on Google Shopping research) */
  sellsPhysicalProducts?: boolean;
  /** Who they sell to geographically, from website evidence: a city's shops vs a whole country */
  marketScope?: "local" | "national" | "international" | "unknown";
  /** Country they sell in, when the website shows it ("India", "United States") */
  country?: string;
  /** City or area for local businesses ("Austin, Texas"), when the website shows it */
  city?: string;
  /** Short facts from the founder's pitch deck, when one was uploaded (their claims, not verified) */
  deckHighlights?: string[];
}

export type CompetitorCategory =
  | "direct"
  | "indirect"
  | "marketplace"
  | "publisher"
  | "irrelevant";

export interface CompetitorScoreBreakdown {
  productSimilarity: number; // 0 - 30
  audienceOverlap: number; // 0 - 20
  businessModel: number; // 0 - 15
  geography: number; // 0 - 10
  searchIntent: number; // 0 - 15
  pricingPosition: number; // 0 - 10
}

/**
 * One ad from the Google Ads Transparency Center (via SerpApi). The Center does not return
 * the ad's words, only a rendered preview image for many text and image ads.
 */
export interface AdvertiserAdCreative {
  /** Transparency Center creative ID (stable) */
  id: string;
  advertiser: string;
  advertiserId?: string;
  /** The competitor domain we looked up */
  targetDomain: string;
  format: "text" | "image" | "video";
  /** Rendered preview of the ad (an image URL) when Google provides one */
  image?: string;
  video?: string;
  body?: string;
  /** Older records stored Unix seconds here; new ones store ISO dates in firstShownAt / lastShownAt */
  firstShown?: string | number;
  lastShown?: string | number;
  firstShownAt?: string;
  lastShownAt?: string;
  totalDaysShown?: number;
  /** The creative's page on adstransparency.google.com */
  detailsLink?: string;
  /** Country code the lookup was limited to, or undefined for anywhere */
  region?: string;
  competitorName?: string;
  /** True when the advertiser's name matches the competitor (not a reseller or agency) */
  advertiserMatchesCompetitor?: boolean;
  /** Via SerpApi, or straight from Google's public Transparency Center site */
  source?: "serpapi_google_ads_transparency_center" | "google_ads_transparency_center";
  /** When we fetched it from the provider */
  collectedAt?: string;
}

/** Whose ad it is, relative to the business being analysed. */
export type AdRelation = "competitor" | "own" | "other";

/**
 * A sponsored result observed on a Google search. It shows the ad ran for that search;
 * it says nothing about budget, performance or the advertiser's full strategy.
 */
export interface KeywordAdResult {
  /** Stable fingerprint of advertiser domain + headline, so repeat sightings merge */
  id: string;
  position: number;
  blockPosition?: "top" | "bottom";
  title: string;
  link: string;
  displayedLink?: string;
  trackingLink?: string;
  snippet?: string;
  advertiserName?: string;
  sitelinks?: { title: string; link: string }[];
  /** First search this ad was seen on */
  query: string;
  location: string;
  collectedAt: string;
  advertiserDomain?: string;
  relation?: AdRelation;
  /** Verified competitor this ad belongs to */
  competitorDomain?: string;
  competitorName?: string;
  /** Every search this same ad was seen on */
  observations?: Array<{ query: string; position: number; blockPosition?: "top" | "bottom"; observedAt: string }>;
  source?: "serpapi_google";
}

export interface ShoppingProduct {
  position: number;
  title: string;
  price?: string;
  source?: string;
  link: string;
  rating?: number;
  reviews?: number;
  thumbnail?: string;
}

export interface SearchQuerySignal {
  query: string;
  intent: "commercial" | "brand_alternative" | "category" | "solution_pain" | "pricing";
  totalOrganicResults?: number;
  totalAds?: number;
}

/** One documented part of a competitor's match score. */
export interface ScoreFactor {
  key: "product" | "search_overlap" | "ad_overlap";
  label: string;
  points: number;
  max: number;
  /** What the points are based on */
  basis: string;
}

export interface CompetitorIntelligence {
  name: string;
  website: string;
  domain?: string;
  description: string;
  valueProposition: string;
  products: string[];
  targetSegments: string[];
  strengths: string[];
  weaknesses: string[];
  marketingChannels: string[];
  contentStrategy: string;
  differentiators: string[];
  pricing?: string;
  rawCrawlData?: CrawlResult;
  /** Category classification */
  category?: CompetitorCategory;
  /** Match score (0 to 100), a similarity score, not a probability. Missing when there isn't enough evidence. */
  score?: number;
  /** Older analyses only */
  scoreBreakdown?: CompetitorScoreBreakdown;
  /** How the score was built (new analyses) */
  scoreFactors?: ScoreFactor[];
  /** Search results that confirm this company competes */
  evidence?: Array<{ kind: "organic" | "ad" | "article" | "local"; title: string; url?: string; domain?: string; query?: string }>;
  scoringRationale?: string;
  /** Search queries that surfaced this competitor */
  discoveryQueries?: string[];
  /** Observed organic rankings */
  organicRankings?: Array<{
    query: string;
    position: number;
    title: string;
    link: string;
    snippet?: string;
  }>;
  /** Observed sponsored / ad rankings */
  sponsoredRankings?: Array<{
    query: string;
    position: number;
    title: string;
    link: string;
    snippet?: string;
  }>;
  /** Google Ads Transparency Center verification status */
  transparencyStatus?:
    | "verified_has_ads"
    | "no_ads_found"
    | "not_verified"
    | "api_error"
    | "insufficient_evidence";
  /** Transparency Center ad creatives */
  creatives?: AdvertiserAdCreative[];
  /**
   * The company that owns the brand, as it would appear on a Google ad account
   * ("Vini Cosmetics" for Fogg). From Loopy's knowledge, so it's only used to look up ad accounts.
   */
  company?: string;
  /** Google ad accounts found for this competitor, and how each was matched */
  adAccounts?: Array<{ id: string; name: string; country?: string; matchedBy: "company" | "brand" | "website" }>;
  /** How many ads Google has on record for them in this market (min = max when Google gives an exact count) */
  adsOnRecord?: { min: number; max: number };
  /** Supporting text evidence quote */
  evidenceSnippet?: string;
  /** Verification timestamp */
  verifiedAt?: string;
}

export interface MarketIntelligence {
  industryOverview: string;
  marketSize: string;
  growthTrends: string[];
  keyPlayers: string[];
  emergingTrends: string[];
  customerBehaviors: string[];
  regulations: string[];
  opportunities: string[];
  threats: string[];
  searchResults?: TavilySearchResult[];
  /** Live SerpApi Intelligence */
  googleAds?: Array<{
    title: string;
    link: string;
    snippet?: string;
    displayedLink?: string;
  }>;
  /** Questions Google showed in "People also ask". `snippet`/`title`/`link` are Google's answer and its source. */
  peopleAlsoAsk?: Array<{
    id?: string;
    question: string;
    /** The search that showed this question */
    sourceQuery?: string;
    observedAt?: string;
    snippet?: string;
    link?: string;
    title?: string;
    /** Loopy's plain-language answer, prepared during the analysis or on first click */
    answer?: string;
    /** One way the brand can use this question in its marketing */
    tip?: string;
  }>;
  organicKeywords?: Array<{
    position: number;
    title: string;
    link: string;
    snippet?: string;
  }>;
  /** Comprehensive Search & Ad Intel additions */
  keywordAds?: KeywordAdResult[];
  shoppingResults?: ShoppingProduct[];
  generatedQueries?: SearchQuerySignal[];
  messagingPatterns?: Array<{ theme: string; frequency: number; examples: string[] }>;
  strategicOpportunities?: string[];
  strategicThreats?: string[];
  collectedAt?: string;
  /** How the research run went: what was searched, cache use, failures and limits */
  research?: ResearchRunInfo;
  /** True when the AI market analysis failed (fields above are empty, not invented) */
  analysisUnavailable?: boolean;
  /** The ☰ menu's content tools: best time to post, news hooks, caption keywords */
  contentIntel?: ContentIntel;
}

// ──────────────────────────────────────────────
// Content tools (src/lib/research/content.ts)
// ──────────────────────────────────────────────

export type ContentTool = "time" | "news" | "keywords";

export interface ContentNewsItem {
  title: string;
  link: string;
  source?: string;
  publishedAt?: string;
  /** Loopy's one line on turning the story into a post for this business */
  hook?: string;
}

export interface ContentKeyword {
  phrase: string;
  /** Growing fast on Google Trends, with Google's label ("+140%") */
  rising?: string;
}

export interface ContentBestTime {
  /** The last 12 months, oldest first: average Google Trends interest (0 to 100) */
  months: Array<{ key: string; label: string; value: number }>;
  /** The two busiest months, as labels ("Oct") */
  peakMonths: string[];
  /** The last 3 months against the 3 before them */
  trend: "rising" | "falling" | "steady";
  /** Average interest by hour of day (0 to 23) over the last 7 days, in timeZone. Missing when too sparse. */
  hours?: number[];
  /** The busiest 3 hours of the day: start hour, end hour (exclusive, may pass midnight) */
  bestWindow?: { start: number; end: number };
  /** The two busiest days of the week ("Sunday") */
  bestDays?: string[];
}

export interface ContentIntel {
  /** The search term the tools looked up ("smartphones") */
  term: string;
  country: string;
  timeZone: string;
  collectedAt: string;
  bestTime?: ContentBestTime;
  // Analyses made before 2026-12-22 also saved YouTube `videos` here; the reference videos were removed and nothing reads them.
  news: ContentNewsItem[];
  keywords: ContentKeyword[];
  hashtags: string[];
  /** Example captions Loopy wrote with the keywords */
  captions: string[];
  /** What couldn't be collected, in plain words */
  limitations: string[];
}

/** A little of the content tools' saved results, for the Content tab's cards (content-preview.ts). */
export interface ContentPreview {
  term: string;
  time?: {
    window?: { start: number; end: number };
    /** Only with a window: interest by hour of day */
    hours?: number[];
    months: Array<{ label: string; value: number }>;
    peakMonths: string[];
  };
  /** The first story */
  news?: { title: string; source?: string; count: number };
  keywords: { count: number; top: string[] };
}

export type ResearchStatus = "complete" | "partial" | "empty" | "unavailable";

/** Facts about one research run, stored with the analysis and shown in Search Intel. */
export interface ResearchRunInfo {
  version: 2;
  status: ResearchStatus;
  /** When the run finished */
  completedAt: string;
  /** Oldest provider data used (older than completedAt when results came from the cache) */
  dataCollectedAt?: string;
  market: {
    scope: "local" | "national" | "international" | "unknown";
    country: string;
    /** SerpApi location the searches ran from */
    searchLocation: string;
    city?: string;
    /** True when the website doesn't confirm this country (it didn't say, or it points elsewhere) */
    assumed: boolean;
  };
  queries: Array<{
    query: string;
    purpose: "competitor_discovery" | "competitor_ads" | "ad_library" | "market_evidence";
    /** "adstransparency" = Google's public Ads Transparency Center site (free) */
    provider: "serpapi" | "tavily" | "adstransparency";
    fromCache: boolean;
    ok: boolean;
    observedAt?: string;
  }>;
  requests: Record<"serpapi" | "tavily", { network: number; cached: number; failed: number }> & {
    adstransparency?: { network: number; cached: number; failed: number };
  };
  limitations: string[];
  /** Names the AI suggested that no search result confirmed; never counted as competitors */
  unverifiedCompetitors?: Array<{ name: string; domain?: string }>;
}

/** The market an analysis researched; every AI answer about the analysis is written for it. */
export type ResearchMarket = ResearchRunInfo["market"];

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
  /** Date the source was published (ISO string or null if unavailable) */
  publishedDate: string | null;
  /** Domain/hostname of the source (e.g. "forbes.com") */
  source: string;
}

// ──────────────────────────────────────────────
// Strategic Diagnosis (Gemini reasoning layer)
// ──────────────────────────────────────────────

export interface StrategicDiagnosis {
  /** SWOT analysis */
  swot: {
    strengths: string[];
    weaknesses: string[];
    opportunities: string[];
    threats: string[];
  };

  /** Current market positioning */
  positioning: {
    current: string;
    ideal: string;
    gap: string;
  };

  /** Competitive advantages and disadvantages */
  competitiveAnalysis: {
    advantages: string[];
    disadvantages: string[];
    differentiationOpportunities: string[];
  };

  /** Key strategic insights */
  keyInsights: string[];

  /** Recommended strategic priorities (not a plan — just what to focus on) */
  strategicPriorities: string[];

  /** Marketing channel recommendations with reasoning */
  channelRecommendations: {
    channel: string;
    reasoning: string;
    priority: "high" | "medium" | "low";
  }[];

  /** Generated at timestamp */
  generatedAt: string;
}

// ──────────────────────────────────────────────
// Intelligence Store (session-keyed)
// ──────────────────────────────────────────────

export type PipelineStatus =
  | "idle"
  | "crawling_company"
  | "crawling_competitors"
  | "researching_market"
  | "analyzing_company"
  | "analyzing_competitors"
  | "analyzing_market"
  | "diagnosing"
  | "ready"
  | "error";

/** The tabs of an analysis. "post" is "More for your posts": the content tools and the Instagram score (since 2026-12-23). */
export type AnalysisSection = "strategy" | "content" | "mindmap" | "post" | "research";

/** The two tabs where people can ask Loopy questions (since 2026-12-19; the other tabs only show things). */
export type AskSection = Extract<AnalysisSection, "strategy" | "content">;

/** One day of a plan, laid out for the Strategy tab. */
export interface PlanDay {
  /** "MON" … "SUN", in the order the week runs (from the start date's weekday when there is one) */
  day: string;
  /** The day's line from the strategy's "7 DAYS" section, word for word (the daily emails send the same line) */
  task: string;
  /** Two to five words for the week strip */
  title: string;
  /** About how long the day takes */
  minutes?: number;
  /** How to do it, in order */
  steps: string[];
  /** Why the day matters for this business */
  why?: string;
  /** Its real date (YYYY-MM-DD), added when the plan is read for a strategy with a start date; never saved */
  date?: string;
}

/** A strategy laid out for the Strategy and Mind map tabs (src/lib/intelligence/plan.ts). */
export interface StrategyPlan {
  bigIdea?: { line: string; detail?: string };
  /** The one number to grow */
  northStar?: { metric: string; how?: string };
  /** The result that says it's time to change course */
  killSignal?: { signal: string; action?: string };
  days: PlanDay[];
  stop: string[];
  start: string[];
  /** Positioning, audience, channels and the like */
  sections: { title: string; body: string }[];
  /** "ai": written by Loopy from the strategy; "parsed": read straight from the strategy's text */
  source: "ai" | "parsed";
}

/** The caption to post with a script (src/lib/intelligence/plan.ts cleanCaption checks it). */
export interface ScriptCaption {
  /** What shows before Instagram's "... more" cut: 125 characters at most */
  firstLine: string;
  /** Short paragraphs, a blank line between each; where the search phrases go */
  body: string;
  /** The one thing to do: comment a word, save it, or DM */
  ask: string;
  /** Up to five, each starting with # */
  hashtags: string[];
  /** The phrases people search that the caption uses as words */
  searchTerms: string[];
}

/** Another way to open a script, from the hook lab. */
export interface HookOption {
  /** Its kind, one of HOOK_TYPES in instagram.ts ("Question", "Bold claim"…). Missing on options saved before 23 Dec 2026. */
  type?: string;
  /** The hook formula it follows, e.g. "Stop doing X. Do Y instead." */
  formula: string;
  /** The first words said */
  hook: string;
  /** The words on screen in the first second */
  onScreenText: string;
  /** Why it suits this business */
  why: string;
}

/** One of the 12 parts of an Instagram profile, scored. */
export interface ProfileScorePart {
  id: string;
  name: string;
  max: number;
  /** null when the screenshot or text didn't show this part */
  score: number | null;
  note: string;
}

/** An Instagram profile scored out of 100, with rewrites for the parts that lose points. */
export interface ProfileScore {
  /** Out of 100, from the parts that could be checked */
  total: number;
  /** The points the checked parts are worth (100 when every part could be seen) */
  checkedMax: number;
  parts: ProfileScorePart[];
  /** The three changes worth the most points */
  fixes: string[];
  rewrites: { nameField?: string; bio?: string; highlights?: string[]; pinned?: string[] };
  scoredAt: string;
  /** Whose profile it is, shown at the top of the score (scores from before 22 Dec 2026 don't have it) */
  profile?: ScoredProfile;
}

/** The profile a score is for: read from Instagram, or the handle Loopy read off the screenshot or text. */
export interface ScoredProfile {
  /** Without the @; missing when none could be read */
  username?: string;
  fullName?: string;
  /** A small data: URL (Instagram's own picture links expire) */
  picture?: string;
  from: "instagram" | "screenshot" | "text";
}

/** Where a script is on the Content tab's checklist: to film, editing, ready to post, posted. */
export type ScriptStatus = "todo" | "editing" | "ready" | "posted";

/** A ready-to-film short video for the Content tab. */
export interface VideoScript {
  id: string;
  /** "About 25 seconds" */
  length: string;
  title: string;
  /** The first words, said or shown in the first 3 seconds */
  hook: string;
  /** What's on screen in those 3 seconds */
  openingShot: string;
  say: string;
  film: string;
  onScreenText: string;
  cta: string;
  /** The plan day it belongs to (1 = the plan's first day), when it belongs to one */
  day?: number;
  /** The caption to post it with */
  caption?: ScriptCaption;
  /** Other openings from the hook lab, once asked for */
  hookOptions?: HookOption[];
  /** The founder's progress on it (the Content checklist); unset means "todo", to film */
  status?: ScriptStatus;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  evidence?: StrategicEvidence[];
  sources?: ResearchSource[];
  confidence?: "high" | "medium" | "low";
  followUpQuestions?: string[];
  queryIntent?: string;
  researchStatus?: "success" | "no_results" | "failed" | "unconfigured";
  /** The tab a follow-up was asked from. Where it's listed now: plan.ts sectionOf. */
  section?: AnalysisSection;
  /** On a strategy answer: the strategy laid out for the tabs */
  plan?: StrategyPlan;
  /** On a strategy answer: its scripts, once the founder has asked for them. On a Content answer with a `week`: that week's scripts */
  scripts?: VideoScript[];
  /** On an answer that holds another week (content-weeks.ts): which one (2 comes after the plan's own), of which strategy, and its days when it has the plan */
  week?: { n: number; strategyId: string; days?: PlanDay[] };
  /** On a strategy answer: the days ticked off (0 = the plan's first day, Monday for older plans) */
  doneDays?: number[];
  /** On a strategy answer: the date its day 1 falls on (YYYY-MM-DD), when the founder chose when to start */
  startDate?: string;
  /** On a strategy answer: the founder's Instagram profile, scored */
  profileScore?: ProfileScore;
  /** On a Content answer to "Change Tuesday's script": the new scripts offered, and the one put into the plan (script-change.ts) */
  scriptChange?: ScriptChange;
}

/** One new script offered for a day, with that day's entry in "Your 7 days" rewritten to match it. */
export interface ScriptOption {
  /** The script, keeping the id and day of the one it replaces */
  script: VideoScript;
  /** The day's new entry; none when the week has no days of its own to change */
  day?: Pick<PlanDay, "title" | "task" | "steps" | "why">;
}

/** "Change Tuesday's script": which script it replaces, the options written so far, and the one approved. */
export interface ScriptChange {
  strategyId: string;
  /** The answer that holds the script: the strategy for week 1, a later week's answer after that */
  holderId: string;
  scriptId: string;
  /** 1 = the plan's own week */
  week: number;
  /** The script's day (1 = its week's first day) */
  day: number;
  /** "Tuesday 22 Dec", the day as the page names it */
  dayLabel: string;
  options: ScriptOption[];
  /** The option put into the plan (0 = the first), once approved */
  approved?: number;
}

export interface IntelligenceSession {
  id: string;
  status: PipelineStatus;
  statusMessage: string;
  onboardingInput: OnboardingInput;
  companyIntelligence?: CompanyIntelligence;
  competitorIntelligence?: CompetitorIntelligence[];
  marketIntelligence?: MarketIntelligence;
  diagnosis?: StrategicDiagnosis;
  /** Persistent chronological conversation history */
  messages?: ChatMessage[];
  /** Rolling executive summary of older messages when conversation becomes long */
  conversationSummary?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
  /** Logged-in owner. Undefined for analyses made before login, or anonymous ones. */
  userId?: string;
}

// ──────────────────────────────────────────────
// Strategic Q&A
// ──────────────────────────────────────────────

export interface StrategicQuestion {
  sessionId: string;
  question: string;
  history?: { role: "user" | "assistant"; content: string }[];
  /** The tab the question was asked from (default: strategy) */
  section?: AskSection;
}

export interface StrategicEvidence {
  source: string;
  insight: string;
  url?: string;
}

export interface ResearchSource {
  title: string;
  url: string;
  source: string;
  score?: number;
  publishedDate?: string | null;
}

export interface StrategicAnswer {
  question: string;
  answer: string;
  /** Evidence items supporting the answer with insights and URLs (only when factually relevant) */
  evidence?: StrategicEvidence[];
  /** Normalized web research sources from Tavily (only when web research was performed) */
  sources?: ResearchSource[];
  /** Confidence level */
  confidence?: "high" | "medium" | "low";
  /** Optional contextual follow-up questions */
  followUpQuestions?: string[];
  generatedAt: string;
  /** Status of web research performed for this answer */
  researchStatus?: "success" | "no_results" | "failed" | "unconfigured";
  /** Internal classification of query intent */
  queryIntent?: string;
}

// ──────────────────────────────────────────────
// API Response Types
// ──────────────────────────────────────────────

export interface GatherResponse {
  sessionId: string;
  status: PipelineStatus;
  message: string;
}

export interface StatusResponse {
  sessionId: string;
  status: PipelineStatus;
  statusMessage: string;
  hasCompanyIntelligence: boolean;
  hasCompetitorIntelligence: boolean;
  hasMarketIntelligence: boolean;
  hasDiagnosis: boolean;
  companyName?: string;
  /** The website the analysis is for (shown on the PDF) */
  website?: string;
  messages?: ChatMessage[];
  /** Search Intel for the sidebar, once the analysis is ready */
  searchIntel?: SearchIntelView;
  /** What the Content tab's cards show, when the content tools have run already */
  contentPreview?: ContentPreview;
  /** Signed out: the results exist but aren't sent until the visitor logs in */
  locked?: boolean;
  /** The first strategy is being written right now */
  strategyPending?: boolean;
  /** The Download menu can make a Google Sheet (lib/google-sheets.ts); without it that choice says "Coming soon" */
  googleSheets?: boolean;
  error?: string;
}

/** The numbers on the search intel sidebar's three tabs; each equals the length of the list it names. */
export interface SearchIntelCounts {
  questions: number;
  /** Competitor search ads + Ad Library records (the default Ads view) */
  ads: number;
  competitors: number;
}

/** One Ads Transparency Center record, ready to show. */
export interface AdLibraryEntry {
  id: string;
  competitorName: string;
  competitorDomain: string;
  advertiser: string;
  advertiserMatchesCompetitor?: boolean;
  format: "text" | "image" | "video";
  /** Real rendered preview from Google, when available */
  previewImageUrl?: string;
  /** The record on adstransparency.google.com */
  detailsUrl?: string;
  firstShownAt?: string;
  lastShownAt?: string;
  totalDaysShown?: number;
  region?: string;
}

/**
 * Everything the Search Intel sidebar shows, in one validated shape. Built on the server
 * from stored research (src/lib/intelligence/search-intel.ts); never triggers new searches.
 */
export interface SearchIntelView {
  /** "legacy" = made before research runs were recorded */
  status: ResearchStatus | "legacy";
  /** Signed-out visitors: lists are empty, counts are kept */
  locked: boolean;
  completedAt?: string;
  /** Oldest provider data used, when results were reused from the cache */
  dataCollectedAt?: string;
  cachedSearches: number;
  totalSearches: number;
  market?: ResearchRunInfo["market"];
  questions: Array<{
    id: string;
    question: string;
    sourceQuery?: string;
    observedAt?: string;
    /** Google's own answer text and its source */
    googleAnswer?: { text: string; sourceTitle?: string; sourceUrl?: string };
    /** Loopy's AI-written answer (not Google data) */
    aiAnswer?: { text: string; tip?: string };
  }>;
  ads: { competitor: KeywordAdResult[]; other: KeywordAdResult[]; own: KeywordAdResult[] };
  adLibrary: AdLibraryEntry[];
  /** Every competitor whose Ad Library record was checked, with what Google has on record (empty for older analyses) */
  adLibraryChecked: Array<{
    name: string;
    domain?: string;
    status: NonNullable<CompetitorIntelligence["transparencyStatus"]>;
    adsOnRecord?: { min: number; max: number };
    /** Ad account names, when they differ from the brand name ("Vini Cosmetics Pvt Ltd") */
    accounts: string[];
  }>;
  competitors: CompetitorIntelligence[];
  searches: Array<{ query: string; purpose: string; fromCache: boolean; ok: boolean }>;
  organic: Array<{ position: number; title: string; link: string; domain: string }>;
  shopping: ShoppingProduct[];
  counts: SearchIntelCounts;
  limitations: string[];
}

export interface AskResponse {
  answer: StrategicAnswer;
  messages?: ChatMessage[];
}
