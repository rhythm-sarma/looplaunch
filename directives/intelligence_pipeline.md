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
- `GET /api/intelligence/sheet?session=xxx&strategy=yyy` — "Google Sheets" in the Download menu: Google's consent page, then `/oauth/callback` makes the Excel workbook into a Google Sheet in the person's own Drive (`lib/google-sheets.ts`). Nothing is stored and there's no AI call. Says "Coming soon" until `GOOGLE_SHEETS_LAUNCH=on`; needs the Google Drive API turned on in the Google Cloud project

## Services
| Service | File | Status |
|---------|------|--------|
| Gemini AI | `lib/ai/gemini.ts` | ✅ Active |
| Prompt Templates | `lib/ai/prompts.ts` | ✅ Active |
| Website Crawler | `lib/crawler/website-crawler.ts` | ✅ Active (built-in fetch + cheerio, no extra service) |
| Tavily Search | `lib/research/tavily.ts` | ✅ Active (@tavily/core SDK) |
| Intelligence Store | `lib/intelligence/store.ts` | ✅ Active (Supabase + In-memory cache) |
| Database Client | `lib/db/supabase.ts` | ✅ Active (Supabase singleton) |

## Environment Variables
Required in `looplaunch-app/.env.local`:
- `GEMINI_API_KEY` — Google Gemini API key ✅
- `TAVILY_API_KEY` — Tavily API key (optional for now)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — Supabase project address and server key ✅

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
- **Start date (since 2026-12-22).** `/new` asks "When do you want to start?" (today, or a date up to 60 days ahead, from the browser's local date). It's saved as `startDate` (YYYY-MM-DD) with the analysis; the strategy prompt names the exact 7 days (e.g. TUE 22 Dec to MON 28 Dec), "next week" continues from startDate + 7, and every screen, download and daily email dates its days from it (`lib/intelligence/start-date.ts`). Analyses without a startDate stay Monday-first with no dates. If Gemini writes the days out of order, only the labels move, never the tasks' words.
- **Content tools: 5 SerpApi searches per analysis, not 6 (since 2026-12-22).** The YouTube "Reference videos" search was removed with the tool (the founder found the videos useless); the brief's CONTENT SIGNALS lost its video-titles line. Old saved video data is ignored, not deleted.
- **Instagram profile lookup by username (since 2026-12-22, `lib/intelligence/instagram-lookup.ts`).** Instagram's JSON endpoint (`web_profile_info`) answers 404 and GraphQL needs a login, so it reads the public profile page's meta tags (name, bio, counts, picture; no link, highlights, grid or private flag), then falls back to one SerpApi Google search if Instagram refuses. A missing account and a refused request look the same. Data-centre IPs (Render) are refused more often than home ones; check the `[Instagram]` log lines after deploy. Never pose as Googlebot to get more.
- **Instagram profile score is screenshot-only (since 2026-12-23).** A tiny Gemini read takes the @username from the screenshot (`profile/read`). The lookup above then fetches the profile, and an "Is this you?" card comes before scoring. The score now lives on the "More for your posts" tab (`?tab=post`).
- **Change a day's script (since 2026-12-23, `lib/intelligence/script-change.ts`, route `script-change`).** On the Content tab the chips are only "Change <day>'s script".
  - Each option is ONE Gemini call (~₹0.25-0.35) that writes the Reel script, its caption and the day's 7 DAYS entry. Approving is free.
  - Approving rewrites only that day's entry in the strategy markdown (a test guards every other word), the day's steps and why, and the stored plan-email copy.
  - Limits: 30 options/hour, 6 per card.
- **Never show provider names to users (since 2026-12-23).**
  - AI-busy text is `AI_BUSY` = "Loopy is busy right now…".
  - Old saved research notes with "Gemini"/"Tavily" are reworded at display time in `search-intel.ts`.
  - "Google" stays only where it means Google Search data. The privacy page keeps listing processors.
- **"Notify me" on the wait screen (2026-12-23, `lib/intelligence/notify-ready.ts`).**
  - A page cannot see macOS's own switch. If System Settings → Notifications → Google Chrome is off, macOS drops the notification silently (its log says `authorizationStatus: Denied`). Check that first when a founder says no notification came. Test from DevTools with `new Notification("test")`.
  - Chrome slows a hidden tab's timers to once a minute after 5 minutes, so the background check runs from a tiny Blob worker every 5 s, falling back to setInterval.
  - The choice is kept in sessionStorage per analysis, with one tag per analysis.
- **Ad Library by company name, brand name and website (since 2026-12-23, `lib/research/ad-library.ts`).** The founder saw "0 Ads" for Wild Stone's big-brand competitors. Looking up by website alone misses most ads: wildstone.in has 35 ads on record, but its company account "MCNROE CONSUMER PRODUCTS PVT LTD" has about 200. Big brands' ads often point to Amazon, YouTube or a shop, not their own site.
  - **Company names:** `identifyCompetitors` also returns `company`, the brand owner's legal name from Gemini's own knowledge. It's only a lookup key, so a wrong guess just finds nothing.
  - **Free source first:** `lib/research/transparency.ts` asks Google's public Transparency Center site directly. The search box suggestions turn a name into ad accounts (IDs, country, rounded ad count); a creatives search fetches ads by website or by account. SerpApi's engine can't search by name (`text` = website only; a company name returned nothing on 2026-12-23), but takes `advertiser_id`.
  - **Matching rules** (`advertiser-match.ts`): an exact company or brand name counts. A name that only starts the same way ("Snitch Apparels", "Park Avenue hotel") counts only if some of that account's ads point to the competitor's site. Accounts whose ads point to the business's own site never count, because a sister brand (Secret Temptation is McNroe's too) would otherwise show the business's own ads.
  - **Google rate-limits that site hard.** About 100 requests in 20 minutes from one IP (browser typing fires a request per key) got the whole site refused (429) for over an hour. The client spaces requests 300 ms apart and pauses 30 minutes after a refusal, doubling up to 6 h. Meanwhile ads come from paid SerpApi lookups within `MAX_AD_LIBRARY_LOOKUPS` (4), and name lookups are skipped. Account names are cached for 30 days, ads for 72 h. Check `[AdLibrary]` log lines after deploy. If Render is refused all the time, the Ad Library is back to website-only.
  - **Never test the free site with Playwright typing** in its search box; use single scripted requests.
  - **Defaults:** 5 competitors checked (direct, then indirect: `MAX_AD_LIBRARY_COMPETITORS`). The 10 ad slots are shared in turns, so one advertiser can fill them all.
  - **The Search intel panel** lists every competitor checked with "About 200 ads" or "None on record" (in the Ad Library view).
  - **No ads at all → no Ads tab (founder's call, 2026-12-24, after Morningside AI showed "0 Ads").** When the competitor, Ad Library, other-advertiser and own lists are all empty, the panel shows only Questions and Competitors, and the signed-out page drops its ads figure. Each ad list gets a chip only when it has ads, and there are no chips when only one does. The Ads number is every ad in the tab; `counts.ads` itself still means competitor + Ad Library (tested), so the signed-out view uses that.
  - **Blank Google pages:** a page with no results at all is asked once more with SerpApi `no_cache=true`, and a blank is kept for 1 hour, not 72 (the Park Avenue search came back blank on 2026-12-22). An empty result set still costs a SerpApi credit; errors don't.
- **Confirmed live 2026-12-23: Instagram refuses Render.** On looplaunch.co, @wildstoneofficial came back `from: "google"`. Google's copy has name, handle and (stale) counts, but no bio and no picture. Since the score already has the screenshot, the screenshot is the main source for what it shows: the read call returns bio, counts and the picture's box, and the crawl only fills gaps.
