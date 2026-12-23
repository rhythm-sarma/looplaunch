/**
 * Ad Library by company name, brand name and website: account matching, Google's site
 * format, the free client's pause and cache, and the per-competitor lookup.
 * Names and response shapes are real ones seen on adstransparency.google.com (Dec 2026).
 */

import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { lookUpAdLibrary, type AdLibraryContext, type AdLibraryTarget } from "../ad-library";
import { matchAccount, nameKey } from "../advertiser-match";
import { createMemoryCache } from "../cache";
import { researchConfig } from "../config";
import { ResearchLedger } from "../ledger";
import { resolveMarket } from "../market";
import { runResearch } from "../orchestrator";
import {
  createTransparencyClient,
  parseAdvertiserSuggestions,
  parseTransparencyCreatives,
  resetTransparencyPause,
  type TransparencyClient,
} from "../transparency";
import { creative, deps, fakeSerp, fakeTransparency, organic, profile, serp } from "./helpers";

const india = () => resolveMarket(profile({ country: "India" }));

describe("Which ad accounts belong to a competitor", () => {
  test("legal endings are set aside before names are compared", () => {
    assert.equal(nameKey("MCNROE CONSUMER PRODUCTS PVT LTD"), "mcnroe consumer products");
    assert.equal(nameKey("McNroe Consumer Products Private Limited"), "mcnroe consumer products");
    assert.equal(nameKey("Bombay Shaving Company"), "bombay shaving");
    assert.equal(nameKey("Beiersdorf (India) Pvt. Ltd."), "beiersdorf");
    assert.equal(nameKey("Company"), "company", "a name that is only a legal word stays");
  });

  test("the company's legal name is a strong match, from any country", () => {
    const fogg = { name: "Fogg", domain: "foggfragrances.com", company: "Vini Cosmetics Pvt Ltd" };
    assert.deepEqual(matchAccount("VINI COSMETICS PRIVATE LIMITED", "IN", fogg, "IN"), { strength: "strong", matchedBy: "company" });
    assert.deepEqual(matchAccount("Vini Cosmetics", "AE", fogg, "IN"), { strength: "strong", matchedBy: "company" });
  });

  test("the brand's own name is strong at home, weak from another country", () => {
    const wild = { name: "Wild Stone", domain: "wildstone.in" };
    assert.deepEqual(matchAccount("WILDSTONE", "IN", wild, "IN"), { strength: "strong", matchedBy: "brand" });
    assert.deepEqual(matchAccount("Wild Stone", "PK", wild, "IN"), { strength: "weak", matchedBy: "brand" });
    assert.deepEqual(matchAccount("Nivea India Pvt Ltd", "IN", { name: "Nivea", domain: "nivea.in" }, "IN"), { strength: "strong", matchedBy: "brand" });
  });

  test("a name that only starts the same way is a lead, not proof", () => {
    assert.deepEqual(matchAccount("SNITCH APPARELS PRIVATE LIMITED", "IN", { name: "Snitch", domain: "snitch.com" }, "IN"), { strength: "weak", matchedBy: "brand" });
    assert.deepEqual(matchAccount("Park Avenue hotel", "IN", { name: "Park Avenue", domain: "parkavenue.co.in" }, "IN"), { strength: "weak", matchedBy: "brand" });
  });

  test("other businesses with a similar name don't match at all", () => {
    assert.equal(matchAccount("FOGGY MOUNTAIN RESORT KAKKADAMPOYIL LLP", "IN", { name: "Fogg", domain: "foggfragrances.com" }, "IN"), null);
    assert.equal(matchAccount("Godrej Finance Limited", "IN", { name: "Park Avenue", company: "Godrej Consumer Products Ltd" }, "IN"), null);
    assert.equal(matchAccount("GODREJ ENTERPRISES GROUP", "IN", { name: "Park Avenue", company: "Godrej Consumer Products Ltd" }, "IN"), null);
  });
});

describe("Reading Google's Transparency Center site", () => {
  test("search box suggestions: ad accounts with ID, country and rounded count; websites skipped", () => {
    const accounts = parseAdvertiserSuggestions({
      "1": [
        { "1": { "1": "SNITCH APPARELS PRIVATE LIMITED", "2": "AR02538660129629274113", "3": "IN", "4": { "2": { "1": "400", "2": "500" } } } },
        { "2": { "1": "snitch.com" } },
        { "1": { "1": "Broken", "2": "not-an-id" } },
      ],
      "3": "token",
    });
    assert.deepEqual(accounts, [{ id: "AR02538660129629274113", name: "SNITCH APPARELS PRIVATE LIMITED", country: "IN", adsOnRecord: { min: 400, max: 500 } }]);
    assert.deepEqual(parseAdvertiserSuggestions({}), []);
  });

  test("ads: image previews from the <img>, script previews left out, dates, website, link and total", () => {
    const data = parseTransparencyCreatives(
      {
        "1": [
          {
            "1": "AR04875325817023889409",
            "2": "CR11076183252896055297",
            "3": { "3": { "2": '<img src="https://tpc.googlesyndication.com/archive/simgad/1984726651129172450" height="184" width="348">' }, "5": true },
            "4": 1,
            "6": { "1": "1765544855", "2": 70662000 },
            "7": { "1": "1793093653", "2": 184727000 },
            "12": "MCNROE CONSUMER PRODUCTS PVT LTD",
            "13": 320,
            "14": "wildstone.in",
          },
          {
            "1": "AR04875325817023889409",
            "2": "CR11325123362713239553",
            "3": { "1": { "4": "https://displayads-formats.googleusercontent.com/ads/preview/content.js?client=ads-integrity-transparency" } },
            "4": 3,
            "12": "MCNROE CONSUMER PRODUCTS PVT LTD",
          },
        ],
        "4": "35",
        "5": "35",
      },
      "2026-12-23T10:00:00.000Z",
      "IN"
    );
    const [text, video] = data.creatives;
    assert.equal(text.format, "text");
    assert.equal(text.image, "https://tpc.googlesyndication.com/archive/simgad/1984726651129172450");
    assert.equal(text.targetDomain, "wildstone.in");
    assert.equal(text.firstShownAt, "2025-12-12T13:07:35.000Z");
    assert.equal(text.totalDaysShown, 320);
    assert.equal(text.detailsLink, "https://adstransparency.google.com/advertiser/AR04875325817023889409/creative/CR11076183252896055297?region=IN");
    assert.equal(text.source, "google_ads_transparency_center");
    assert.equal(video.format, "video");
    assert.equal(video.image, undefined, "a script preview isn't an image");
    assert.deepEqual(data.total, { min: 35, max: 35 });
  });
});

describe("Google's free site: requests, pause and cache", () => {
  beforeEach(() => resetTransparencyPause());

  function scripted(reply: () => { status: number; body: string }) {
    const bodies: string[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      const r = reply();
      return new Response(r.body, { status: r.status });
    }) as typeof fetch;
    return { fetchImpl, bodies };
  }

  test("ads by website are asked for in the market's country", async () => {
    const { fetchImpl, bodies } = scripted(() => ({ status: 200, body: '{"4":"0","5":"0"}' }));
    const client = createTransparencyClient({ cache: createMemoryCache(), config: researchConfig(), fetchImpl, sleep: async () => {} });
    const ledger = new ResearchLedger(undefined, {});
    const res = await client.creatives({ domain: "WildStone.in" }, await india(), { ledger });
    assert.ok(res.ok && res.data.creatives.length === 0);
    const req = JSON.parse(new URLSearchParams(bodies[0]).get("f.req") || "{}");
    assert.deepEqual(req["3"]["12"], { "1": "wildstone.in", "2": true });
    assert.deepEqual(req["3"]["8"], [2356]);
    assert.equal(ledger.entries[0].provider, "adstransparency");
  });

  test("after Google refuses, every call fails at once without asking again", async () => {
    let asks = 0;
    const { fetchImpl } = scripted(() => {
      asks++;
      return { status: 429, body: "<html>Too many requests</html>" };
    });
    const client = createTransparencyClient({ cache: createMemoryCache(), config: researchConfig(), fetchImpl, sleep: async () => {} });
    const ledger = new ResearchLedger(undefined, {});
    const first = await client.advertisers("Fogg", { ledger });
    const second = await client.advertisers("Engage", { ledger });
    const third = await client.creatives({ domain: "engage.in" }, await india(), { ledger });
    assert.ok(!first.ok && first.kind === "rate_limited");
    assert.ok(!second.ok && second.kind === "rate_limited");
    assert.ok(!third.ok && third.kind === "rate_limited");
    assert.equal(asks, 1);
  });

  test("refused again after a pause: the next pause is twice as long; a good answer resets it", async () => {
    let clock = 1_000_000;
    let refuse = true;
    let asks = 0;
    const { fetchImpl } = scripted(() => {
      asks++;
      return refuse ? { status: 429, body: "<html></html>" } : { status: 200, body: "{}" };
    });
    const client = createTransparencyClient({ cache: createMemoryCache(() => clock), config: researchConfig(), fetchImpl, now: () => clock, sleep: async () => {} });
    const ledger = new ResearchLedger(undefined, {});
    const min = 60_000;
    await client.advertisers("a", { ledger }); // refused: 30 min
    clock += 31 * min;
    await client.advertisers("b", { ledger }); // refused again: 60 min
    assert.equal(asks, 2);
    clock += 45 * min;
    await client.advertisers("c", { ledger });
    assert.equal(asks, 2, "still paused 45 minutes into a 60-minute pause");
    clock += 16 * min;
    refuse = false;
    const ok = await client.advertisers("d", { ledger });
    assert.ok(ok.ok);
    assert.equal(asks, 3);
  });

  test("Google's 'unusual traffic' page (HTML with a 200) is a refusal too", async () => {
    const { fetchImpl } = scripted(() => ({ status: 200, body: "<!DOCTYPE html><html>unusual traffic</html>" }));
    const client = createTransparencyClient({ cache: createMemoryCache(), config: researchConfig(), fetchImpl, sleep: async () => {} });
    const res = await client.advertisers("Fogg", { ledger: new ResearchLedger(undefined, {}) });
    assert.ok(!res.ok && res.kind === "rate_limited");
  });

  test("an account name looked up once is reused from the cache", async () => {
    let asks = 0;
    const { fetchImpl } = scripted(() => {
      asks++;
      return { status: 200, body: JSON.stringify({ "1": [{ "1": { "1": "VINI COSMETICS PRIVATE LIMITED", "2": "AR1", "3": "IN" } }] }) };
    });
    const client = createTransparencyClient({ cache: createMemoryCache(), config: researchConfig(), fetchImpl, sleep: async () => {} });
    const ledger = new ResearchLedger(undefined, {});
    await client.advertisers("Vini Cosmetics", { ledger });
    const again = await client.advertisers("vini  cosmetics", { ledger });
    assert.equal(asks, 1);
    assert.ok(again.ok && again.fromCache && again.data[0].id === "AR1");
  });
});

describe("One competitor's Ad Library record", () => {
  async function run(target: AdLibraryTarget, free: TransparencyClient | null, serpClient = fakeSerp().client, budget = 4) {
    const ledger = new ResearchLedger("s_lib", { ad_library: budget });
    let blocked = false;
    const ctx: AdLibraryContext = {
      free,
      serp: serpClient,
      serpAllowed: () => !blocked,
      blockSerp: () => {
        blocked = true;
      },
      ledger,
      market: await india(),
    };
    return { result: await lookUpAdLibrary(target, ctx), ledger };
  }

  test("big brand: ads under the parent company's account are found though none point to the brand's site", async () => {
    const free = fakeTransparency({
      accounts: {
        "Vini Cosmetics Pvt Ltd": [{ id: "AR1", name: "VINI COSMETICS PRIVATE LIMITED", country: "IN" }],
        Fogg: [
          { id: "AR9", name: "FOGG Media", country: "US" },
          { id: "AR8", name: "FOGGY MOUNTAIN RESORT KAKKADAMPOYIL LLP", country: "IN" },
        ],
      },
      byAccount: { AR1: [creative("CR1", { advertiser: "VINI COSMETICS PRIVATE LIMITED", advertiserId: "AR1" }), creative("CR2", { advertiser: "VINI COSMETICS PRIVATE LIMITED", advertiserId: "AR1", format: "video", image: undefined })] },
      totals: { AR1: { min: 100, max: 200 } },
    });
    const { result } = await run({ name: "Fogg", domain: "foggfragrances.com", company: "Vini Cosmetics Pvt Ltd" }, free.client);
    assert.equal(result.status, "verified_has_ads");
    assert.deepEqual(result.creatives.map((c) => c.id), ["CR1", "CR2"]);
    assert.ok(result.creatives.every((c) => c.competitorName === "Fogg" && c.region === "IN"));
    assert.deepEqual(result.accounts, [{ id: "AR1", name: "VINI COSMETICS PRIVATE LIMITED", country: "IN", matchedBy: "company" }]);
    assert.deepEqual(result.adsOnRecord, { min: 100, max: 200 });
    assert.deepEqual(free.calls.accounts, [["AR1"]], "the US media firm and the resort aren't fetched");
    assert.deepEqual(free.calls.domains, ["foggfragrances.com"]);
  });

  test("startup: an account with a longer legal name counts because its ads point to the startup's site", async () => {
    const free = fakeTransparency({
      accounts: { Snitch: [{ id: "AR2", name: "SNITCH APPARELS PRIVATE LIMITED", country: "IN" }, { id: "AR3", name: "Snitcher Ltd", country: "GB" }] },
      byDomain: { "snitch.com": [creative("S1", { advertiser: "SNITCH APPARELS PRIVATE LIMITED", advertiserId: "AR2" })] },
      byAccount: { AR2: [creative("S1", { advertiser: "SNITCH APPARELS PRIVATE LIMITED", advertiserId: "AR2" }), creative("S2", { advertiser: "SNITCH APPARELS PRIVATE LIMITED", advertiserId: "AR2" })] },
    });
    const { result } = await run({ name: "Snitch", domain: "snitch.com" }, free.client);
    assert.equal(result.status, "verified_has_ads");
    assert.deepEqual(result.creatives.map((c) => c.id).sort(), ["S1", "S2"], "the same ad from both lookups is kept once");
    assert.deepEqual(result.accounts.map((a) => [a.id, a.matchedBy]), [["AR2", "brand"]]);
    assert.deepEqual(free.calls.accounts, [["AR2"]], "Snitcher Ltd's ads don't point to snitch.com, so it isn't fetched");
  });

  test("a stranger with the same name isn't counted: Park Avenue hotel isn't Park Avenue the brand", async () => {
    const free = fakeTransparency({
      accounts: {
        "Park Avenue": [{ id: "AR4", name: "Park Avenue hotel", country: "IN" }],
        "Godrej Consumer Products Ltd": [{ id: "AR5", name: "Godrej Finance Limited", country: "IN" }],
      },
      byAccount: { AR4: [creative("H1", { advertiser: "Park Avenue hotel", advertiserId: "AR4" })] },
    });
    const { result } = await run({ name: "Park Avenue", domain: "parkavenue.co.in", company: "Godrej Consumer Products Ltd" }, free.client);
    assert.equal(result.status, "no_ads_found");
    assert.equal(result.creatives.length, 0);
    assert.deepEqual(free.calls.accounts, []);
    assert.deepEqual(result.adsOnRecord, { min: 0, max: 0 });
  });

  test("a sister brand: the business's own company account isn't shown as the competitor's", async () => {
    const free = fakeTransparency({
      accounts: { "McNroe Consumer Products Pvt Ltd": [{ id: "AR04875325817023889409", name: "MCNROE CONSUMER PRODUCTS PVT LTD", country: "IN" }] },
      byDomain: { "secrettemptation.com": [creative("ST1", { advertiser: "MCNROE CONSUMER PRODUCTS PVT LTD", advertiserId: "AR04875325817023889409" })] },
      byAccount: { AR04875325817023889409: [creative("WS1", { advertiser: "MCNROE CONSUMER PRODUCTS PVT LTD", advertiserId: "AR04875325817023889409" })] },
    });
    const ledger = new ResearchLedger("s_own", { ad_library: 4 });
    const result = await lookUpAdLibrary(
      { name: "Secret Temptation", domain: "secrettemptation.com", company: "McNroe Consumer Products Pvt Ltd" },
      { free: free.client, serp: fakeSerp().client, serpAllowed: () => true, blockSerp: () => {}, ledger, market: await india(), ownAccounts: new Set(["AR04875325817023889409"]) }
    );
    assert.equal(result.creatives.length, 0);
    assert.equal(result.status, "no_ads_found");
    assert.deepEqual(result.sharedWithOwn, ["MCNROE CONSUMER PRODUCTS PVT LTD"]);
    assert.deepEqual(free.calls.accounts, [], "the shared account's ads aren't fetched");
    assert.equal(result.dropped, 0, "not counted as some other advertiser either");
  });

  test("ads pointing to the site from an account with a related name are kept, and the account is listed", async () => {
    const free = fakeTransparency({
      byDomain: {
        "foggfragrances.com": [
          creative("W1", { advertiser: "Fogg Fragrances India LLP", advertiserId: "AR7" }),
          creative("W2", { advertiser: "Cheap Perfume Resellers", advertiserId: "AR6" }),
        ],
      },
    });
    const { result } = await run({ name: "Fogg", domain: "foggfragrances.com" }, free.client);
    assert.deepEqual(result.creatives.map((c) => c.id), ["W1"]);
    assert.equal(result.dropped, 1);
    assert.deepEqual(result.accounts, [{ id: "AR7", name: "Fogg Fragrances India LLP", matchedBy: "website" }]);
  });

  test("Google refuses: the website is looked up through paid SerpApi, within the budget", async () => {
    const free = fakeTransparency({ refuse: true });
    const paid = fakeSerp({ library: { "foggfragrances.com": [creative("P1", { advertiser: "Fogg" })], "engage.in": [creative("P2", { advertiser: "Engage" })] } });
    const first = await run({ name: "Fogg", domain: "foggfragrances.com" }, free.client, paid.client, 1);
    assert.equal(first.result.status, "verified_has_ads");
    assert.equal(first.result.searchedByName, false);
    assert.deepEqual(paid.calls.library, ["foggfragrances.com"]);
    assert.deepEqual(first.result.lookups.map((l) => [l.provider, l.ok]), [["adstransparency", false], ["serpapi", true]]);

    const noBudget = await run({ name: "Engage", domain: "engage.in" }, free.client, paid.client, 0);
    assert.equal(noBudget.result.status, "api_error");
    assert.deepEqual(paid.calls.library, ["foggfragrances.com"], "no paid lookup past the budget");
  });

  test("without the free site (tests, older setups): one paid website lookup, as before", async () => {
    const paid = fakeSerp({ library: { "engage.in": [] } });
    const { result } = await run({ name: "Engage", domain: "engage.in" }, null, paid.client);
    assert.equal(result.status, "no_ads_found");
    assert.deepEqual(paid.calls.library, ["engage.in"]);
  });
});

describe("Research run: Ad Library by company name", () => {
  const wildStone = profile({
    name: "Wild Stone",
    website: "https://wildstone.in",
    country: "India",
    category: "perfumes and deodorants",
    searchTerms: ["best perfumes and deodorants"],
    sellsPhysicalProducts: true,
  });

  test("competitors' ads come from their companies' accounts; no paid Ad Library lookups when the free site answers", async () => {
    const discovery = serp({
      organic: [organic("foggfragrances.com", "Fogg Body Spray", 1), organic("parkavenue.co.in", "Park Avenue Deodorants", 2), organic("engage.in", "Engage Deo", 3)],
    });
    const paid = fakeSerp({ searches: { "best perfumes and deodorants": discovery } });
    const many = Array.from({ length: 12 }, (_, i) => creative(`V${i}`, { advertiser: "VINI COSMETICS PRIVATE LIMITED", advertiserId: "AR1" }));
    const free = fakeTransparency({
      accounts: { "Vini Cosmetics Pvt Ltd": [{ id: "AR1", name: "VINI COSMETICS PRIVATE LIMITED", country: "IN" }] },
      byAccount: { AR1: many },
      totals: { AR1: { min: 100, max: 200 } },
    });
    const result = await runResearch(wildStone, {
      sessionId: "s_ws",
      deps: deps({
        serp: paid.client,
        transparency: free.client,
        competitors: [
          { name: "Fogg", domain: "foggfragrances.com", company: "Vini Cosmetics Pvt Ltd" },
          { name: "Park Avenue", domain: "parkavenue.co.in", company: "Godrej Consumer Products Ltd" },
          { name: "Engage", domain: "engage.in" },
        ],
      }),
    });
    const fogg = result.competitors.find((c) => c.name === "Fogg");
    const park = result.competitors.find((c) => c.name === "Park Avenue");
    assert.equal(fogg?.transparencyStatus, "verified_has_ads");
    assert.equal(fogg?.company, "Vini Cosmetics Pvt Ltd");
    assert.equal(fogg?.creatives?.length, 10, "one advertiser alone can fill all 10 slots");
    assert.deepEqual(fogg?.adsOnRecord, { min: 100, max: 200 });
    assert.equal(park?.transparencyStatus, "no_ads_found");
    assert.deepEqual(paid.calls.library, [], "no paid Ad Library lookups");
    assert.deepEqual(paid.calls.libraryAccounts, []);
    assert.ok((result.research.requests.adstransparency?.network ?? 0) > 0);
    assert.ok(result.research.queries.some((q) => q.provider === "adstransparency" && q.purpose === "ad_library"));
    assert.ok(result.research.limitations.some((l) => l.startsWith("Checked Google's Ad Library for 3 competitors by company name, brand name and website: Fogg has ads on record.")));
  });

  test("a Google search that comes back blank is named in the notes", async () => {
    const paid = fakeSerp({
      searches: { "best perfumes and deodorants": serp({ organic: [organic("foggfragrances.com", "Fogg Body Spray", 1)] }) },
    });
    const result = await runResearch(wildStone, { deps: deps({ serp: paid.client, competitors: [{ name: "Fogg", domain: "foggfragrances.com" }] }) });
    const blank = result.research.limitations.find((l) => l.includes("came back blank"));
    assert.ok(blank, result.research.limitations.join(" | "));
  });
});
