# Intelligence Pipeline Backend

## Overview
Loop Launch's backend is a strategic marketing intelligence system that:
1. **Gathers** — crawls company/competitor websites + market research
2. **Structures** — uses Gemini to organize raw data into intelligence profiles
3. **Diagnoses** — generates SWOT, positioning, competitive analysis
4. **Answers** — responds to user questions using stored intelligence

## Architecture
```
Frontend (Onboarding) → POST /api/intelligence/gather
                            ├── Website crawler (built in, plain fetch)
                            ├── Tavily (market research)
                            └── Gemini (structure + diagnose)
                        → IntelligenceStore (in-memory, keyed by session)

Frontend (Q&A)        → POST /api/intelligence/ask
                            ├── Tavily Search (real-time web research on user question)
                            ├── Retrieve stored intelligence
                            └── Gemini (reason + answer backed by Tavily sources)
                        → Structured Answer with Evidence & Verified Source URLs
```

## API Endpoints
- `POST /api/intelligence/gather` — Start intelligence pipeline (async)
- `GET /api/intelligence/status?sessionId=xxx` — Poll pipeline progress
- `POST /api/intelligence/ask` — Ask strategic questions. Only the Strategy and Content tabs ask. A content question sent from Strategy gets a ready reply pointing to Content, with no AI call (`lib/intelligence/strategy-chat.ts`); sales and call scripts still count as strategy. A request for the next week ("give me next week plan") from either tab writes the whole week in one AI call and saves the plan on Strategy and its scripts on Content (`lib/intelligence/content-weeks.ts`); Download Excel stacks every week in one file, with no AI call

## Services
| Service | File | Status |
|---------|------|--------|
| Gemini AI | `lib/ai/gemini.ts` | ✅ Active |
| Prompt Templates | `lib/ai/prompts.ts` | ✅ Active |
| Website Crawler | `lib/crawler/website-crawler.ts` | ✅ Active (built-in fetch + cheerio, no extra service) |
| Tavily Search | `lib/research/tavily.ts` | ✅ Active (@tavily/core SDK) |
| Intelligence Store | `lib/intelligence/store.ts` | ✅ Active (MongoDB Atlas + In-memory cache) |
| Database Client | `lib/db/mongodb.ts` | ✅ Active (MongoDB Atlas singleton) |

## Environment Variables
Required in `looplaunch-app/.env.local`:
- `GEMINI_API_KEY` — Google Gemini API key ✅
- `TAVILY_API_KEY` — Tavily API key (optional for now)
- `MONGODB_URI` — MongoDB Atlas connection string ✅

## Key Principle
**"Research Once, Answer Many Times"**
Intelligence is gathered once per session and stored. The Q&A endpoint
reuses stored intelligence without re-crawling or re-researching.

## Edge Cases & Learnings
- Gemini sometimes returns markdown-fenced JSON — parser strips fences
- **Google's AI can be overloaded for hours** (seen 2026-11-25 and 2026-12-19). flash-lite refuses with 503 "high demand" and gemini-3.5-flash can take 3 minutes instead of 10 seconds. `lib/ai/model-fallback.ts` switches models, keeps trying flash-lite while the slow one thinks, and gives up after 4 minutes. To check whether it's happening, look for `[Gemini]` lines in the server log.
- Anything a page waits for must survive a slow AI: wait at most 60 s per request (Cloudflare ends requests at 100 s), answer 202 "still writing" and let the page ask again (`lib/intelligence/still-writing.ts`). Never drop a late answer, it's already paid for. Never hold finished search results back for an AI step.
- The fetch crawler can't render JavaScript-heavy sites
- In-memory store survives Next.js hot reloads via globalThis
- **Market is India (since 2026-11-07).** Every scan researches Google India: SerpApi `gl=in`, `location=India` (or the Indian city of a local business), Ads Transparency region `2356`, Tavily `country: "india"` with "in India" in the article query. The one exception is a local business (shop, salon, clinic) whose website places it in another country; it is searched in its own city. Logic lives in `lib/research/market.ts`.
  - Why not trust the website's country: the app runs on Render's default (US) region, so global sites serve their US store and prices to our crawler, and the profiler reads "United States". Before this change, any site that didn't state its country also fell back to the US.
  - Gemini writes for the market stored with each analysis (`research.market`): `marketBrief()` in `lib/ai/prompts.ts` goes into the market analysis, diagnosis, buyer-question answers and chat prompts (₹, Indian channels and rules). Old analyses keep the market they were researched in.
  - TikTok is banned in India: strategies for Indian analyses suggest Reels and Shorts, never TikToks. Scripts on the Content tab are only Reels, in every market (since 2026-12-19).
- Tavily's `country` takes a lowercase English country name ("india") and only works with `topic: "general"`. Cache keys (SerpApi and Tavily) include the market, so results cached for another country are never reused.
