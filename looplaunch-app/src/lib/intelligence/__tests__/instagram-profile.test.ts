import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, test } from "node:test";
import { fetchPicture, findInstagramProfile, forgetLookups, rememberSeen, seenFor } from "../instagram-lookup";
import {
  cleanHandleRead,
  decodeEntities,
  handleFrom,
  inlineImage,
  mergeProfile,
  normaliseHandle,
  pageHasEnough,
  photoCrop,
  profileAsText,
  profileForScoring,
  readProfilePage,
  readSearchResults,
  whereFrom,
  type InstagramProfile,
} from "../instagram-profile";

// Real Instagram profile pages fetched on 22 Dec 2026 with a plain client, trimmed to their head
// (the tags are in the first 10 KB). "not-found" is a made-up handle; "walled" is @nike asked for
// with a desktop browser's name, which Instagram answered with the very same error page.
const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", `instagram-${name}`), name.endsWith(".jpg") ? undefined : "utf8");
const page = (name: string) => fixture(`${name}.html`) as string;
const PICTURE = fixture("picture.jpg") as Buffer;

describe("the username box takes what people type", () => {
  test("a handle, with or without the @, any case", () => {
    assert.equal(normaliseHandle("nike"), "nike");
    assert.equal(normaliseHandle("  @Nike "), "nike");
    assert.equal(normaliseHandle("@@thread.and_tonic"), "thread.and_tonic");
  });

  test("links to the profile, with or without https, www, m. and ?hl=en", () => {
    assert.equal(normaliseHandle("instagram.com/nike"), "nike");
    assert.equal(normaliseHandle("https://www.instagram.com/nike/?hl=en"), "nike");
    assert.equal(normaliseHandle("http://m.instagram.com/amul_india/"), "amul_india");
    assert.equal(normaliseHandle("www.instagram.com/natgeo#top"), "natgeo");
    assert.equal(normaliseHandle("instagr.am/zomato"), "zomato");
  });

  test("never a post, a reel or another site; never anything Instagram wouldn't allow", () => {
    for (const bad of [
      "https://www.instagram.com/p/C1234567/",
      "instagram.com/reel/abc",
      "instagram.com/stories/nike/123",
      "instagram.com/",
      "https://evil.example/nike",
      "my shop",
      "a".repeat(31),
      "nike.",
      "ni..ke",
      "nike!",
      "",
      42,
      undefined,
    ]) {
      assert.equal(normaliseHandle(bad), null, String(bad));
    }
    assert.equal(normaliseHandle("zara.home"), "zara.home", "dots are fine (the 'Is this you?' card catches a website typed by mistake)");
  });

  test("a handle read off a screenshot is checked the same way", () => {
    assert.equal(handleFrom("@Thread.Tonic"), "thread.tonic");
    assert.equal(handleFrom("not visible"), undefined);
    assert.equal(handleFrom(null), undefined);
  });
});

describe("the username Loopy reads off a screenshot", () => {
  test("a handle and a name: the handle checked like a typed one, the name tidied", () => {
    assert.deepEqual(cleanHandleRead({ username: "@Thread.And.Tonic", name: "  Thread  &  Tonic " }), { username: "thread.and.tonic", fullName: "Thread & Tonic" });
    assert.deepEqual(cleanHandleRead({ username: "natgeo", name: null }), { username: "natgeo" });
    assert.deepEqual(cleanHandleRead({ username: "instagram.com/amul_india" }), { username: "amul_india" });
  });

  test("no username read: nothing, but a name that was read is kept", () => {
    assert.deepEqual(cleanHandleRead({ username: null, name: "Doodlage" }), { fullName: "Doodlage" });
    assert.deepEqual(cleanHandleRead({ username: "", name: "" }), {});
    assert.deepEqual(cleanHandleRead({}), {});
  });

  test("a model's words for 'couldn't read it', and Instagram's own logo, are never a username", () => {
    for (const word of ["null", "None", "undefined", "unknown", "username", "Instagram", "not_visible"]) {
      assert.deepEqual(cleanHandleRead({ username: word, name: word }), {}, word);
    }
  });

  test("anything Instagram wouldn't allow as a username is dropped", () => {
    assert.deepEqual(cleanHandleRead({ username: "thread and tonic" }), {}, "spaces: a name, not a handle");
    assert.deepEqual(cleanHandleRead({ username: "a".repeat(31) }), {}, "over 30 characters");
    assert.deepEqual(cleanHandleRead({ username: "shop.", name: "Shop" }), { fullName: "Shop" }, "ends with a dot");
    assert.deepEqual(cleanHandleRead({ username: "instagram.com/p/C1abc" }), {}, "a post, not a profile");
    assert.deepEqual(cleanHandleRead({ username: 42, name: ["Nike"] }), {}, "not text at all");
  });

  test("not an object: nothing", () => {
    for (const reply of [null, undefined, "nike", 7, ["nike"]]) assert.deepEqual(cleanHandleRead(reply), {});
  });

  test("a long name is cut to 64 characters", () => {
    const read = cleanHandleRead({ username: "nike", name: "N".repeat(80) });
    assert.equal(read.fullName?.length, 64);
  });
});

// The founder's case on 23 Dec 2026: Instagram refused Render, Google's copy had stale counts and
// no bio or picture, while their screenshot showed everything.
const WILD_STONE_READ = {
  username: "wildstoneofficial",
  name: "Wild Stone",
  bio: "The ultimate destination for all-new, irresistible Oud fragrances.\n#LogTohNoticeKarenge",
  link: "wildstone.in",
  posts: "2,392",
  followers: "234K",
  following: "4",
  photo: { box_2d: [244, 41, 448, 262] },
};
const WILD_STONE_GOOGLE: InstagramProfile = { username: "wildstoneofficial", fullName: "Wild Stone", posts: "2392", followers: "233K", following: "5", from: "google" };

describe("what else Loopy reads off the screenshot", () => {
  test("the founder's screenshot: bio with its line break, link, counts as written, the photo's place", () => {
    assert.deepEqual(cleanHandleRead(WILD_STONE_READ), {
      username: "wildstoneofficial",
      fullName: "Wild Stone",
      bio: "The ultimate destination for all-new, irresistible Oud fragrances.\n#LogTohNoticeKarenge",
      link: "wildstone.in",
      posts: "2,392",
      followers: "234K",
      following: "4",
      photo: { image: 0, box: [244, 41, 448, 262] },
    });
  });

  test("a bio keeps its lines but loses stray spaces, Windows line ends, empty runs and Instagram's '… more'", () => {
    assert.equal(cleanHandleRead({ bio: "  Hoodies,  numbered. \r\n\r\n\r\n Made in Jaipur  " }).bio, "Hoodies, numbered.\n\nMade in Jaipur");
    assert.equal(cleanHandleRead({ bio: "Small-batch hoodies for people who... more" }).bio, "Small-batch hoodies for people who…");
    assert.equal(cleanHandleRead({ bio: "B".repeat(400) }).bio, `${"B".repeat(300)}…`);
  });

  test("a model's words for 'no bio' or 'no link' are never taken as one", () => {
    for (const word of ["null", "None", "N/A", "No bio", "empty", "not visible", "", "   "]) {
      assert.equal(cleanHandleRead({ bio: word, link: word }).bio, undefined, word);
      assert.equal(cleanHandleRead({ bio: word, link: word }).link, undefined, word);
    }
    assert.equal(cleanHandleRead({ bio: 42, link: ["shop.in"] }).bio, undefined);
  });

  test("a link is one line that looks like an address, shown as written without https://", () => {
    assert.equal(cleanHandleRead({ link: "https://linktr.ee/threadandtonic" }).link, "linktr.ee/threadandtonic");
    assert.equal(cleanHandleRead({ link: "shop.in and 2 more" }).link, "shop.in and 2 more");
    assert.equal(cleanHandleRead({ link: "Order now" }).link, undefined, "not an address");
    assert.equal(cleanHandleRead({ link: `a.co/${"x".repeat(120)}` }).link, undefined, "too long to be the one under a bio");
  });

  test("counts as Instagram writes them; a plain number is taken as it is; anything else is dropped", () => {
    const read = cleanHandleRead({ posts: "1,684", followers: "289 m", following: 273 });
    assert.deepEqual([read.posts, read.followers, read.following], ["1,684", "289M", "273"]);
    for (const bad of ["many", "-5", "12 posts", "1.5 lakh", 2.5, -1, null]) assert.equal(cleanHandleRead({ followers: bad }).followers, undefined, String(bad));
  });

  test("the photo's place: which image counts from 1 in the reply and 0 after; a missing one means the first", () => {
    assert.deepEqual(cleanHandleRead({ photo: { box_2d: [100, 50, 300, 250], image: 2 } }, 2).photo, { image: 1, box: [100, 50, 300, 250] });
    assert.deepEqual(cleanHandleRead({ photo: [100.4, 50.6, 300, 250] }).photo, { image: 0, box: [100, 51, 300, 250] }, "a bare box, rounded");
    assert.equal(cleanHandleRead({ photo: { box_2d: [100, 50, 300, 250], image: 2 } }, 1).photo, undefined, "an image that wasn't sent");
    assert.equal(cleanHandleRead({ photo: { box_2d: [100, 50, 300, 250], image: 0 } }, 2).photo, undefined);
  });

  test("boxes out of range, back to front, specks or not numbers are dropped", () => {
    for (const box of [[-10, 50, 300, 250], [100, 50, 300, 1200], [300, 50, 100, 250], [100, 250, 300, 50], [100, 50, 110, 250], [100, 50, 300, 60], [100, "50", 300, 250], [100, 50, 300], [NaN, 50, 300, 250]]) {
      assert.equal(cleanHandleRead({ photo: { box_2d: box } }).photo, undefined, JSON.stringify(box));
    }
    assert.equal(cleanHandleRead({ photo: null }).photo, undefined);
  });
});

describe("cutting the photo out of the screenshot", () => {
  // The founder's box in the image the page sends: a phone screenshot's top half at 768 wide
  test("a square box gives a square a little inside it, within the image", () => {
    const crop = photoCrop([244, 41, 448, 262], 768, 831);
    assert.ok(crop);
    assert.ok(crop.size >= 150 && crop.size <= 170, String(crop.size));
    assert.ok(crop.x >= 31 && crop.x + crop.size <= 202, JSON.stringify(crop));
    assert.ok(crop.y >= 202 && crop.y + crop.size <= 373, JSON.stringify(crop));
  });

  test("not roughly square once the image's own shape is counted: dropped", () => {
    assert.equal(photoCrop([244, 41, 448, 262], 768, 1600), null, "the same box in a much taller image is twice as wide as high");
    assert.equal(photoCrop([100, 100, 400, 200], 1000, 1000), null);
  });

  test("too small to show, or an image with no size: dropped", () => {
    assert.equal(photoCrop([100, 100, 130, 130], 1000, 1000), null, "30 px");
    assert.equal(photoCrop([100, 100, 300, 300], 0, 0), null);
  });

  test("a box at the very edge stays inside the image", () => {
    const crop = photoCrop([0, 0, 200, 200], 500, 500);
    assert.deepEqual(crop, { x: 5, y: 5, size: 90 });
    const corner = photoCrop([900, 900, 1000, 1000], 1000, 1000);
    assert.ok(corner && corner.x + corner.size <= 1000 && corner.y + corner.size <= 1000);
  });
});

describe("the 'Is this you?' card: the screenshot first", () => {
  const seen = cleanHandleRead(WILD_STONE_READ);

  test("the founder's case: the screenshot's bio, link, counts and photo; none of Google's stale counts", () => {
    const m = mergeProfile("wildstoneofficial", seen, WILD_STONE_GOOGLE, "data:image/png;base64,AAAA");
    assert.equal(m.bio, WILD_STONE_READ.bio);
    assert.equal(m.link, "wildstone.in");
    assert.deepEqual([m.posts, m.followers, m.following], ["2,392", "234K", "4"]);
    assert.equal(m.picture, "data:image/png;base64,AAAA");
    assert.equal(m.noBio, undefined);
    assert.deepEqual(m.sources, ["screenshot"]);
    assert.equal(m.oldCounts, false);
    assert.equal(whereFrom(m), "From your screenshot.");
  });

  test("Google's counts never sit beside the screenshot's, even for a count the screenshot missed", () => {
    const m = mergeProfile("wildstoneofficial", { followers: "234K" }, WILD_STONE_GOOGLE);
    assert.deepEqual([m.posts, m.followers, m.following], [undefined, "234K", undefined]);
  });

  test("no counts on the screenshot: Google's, said to be possibly days old; no picture means the letter", () => {
    const m = mergeProfile("wildstoneofficial", { fullName: "Wild Stone" }, WILD_STONE_GOOGLE);
    assert.deepEqual([m.posts, m.followers, m.following], ["2392", "233K", "5"]);
    assert.equal(m.picture, undefined);
    assert.equal(m.noBio, "unknown", "Google's copy has no bio: we couldn't read it, not 'no bio'");
    assert.deepEqual(m.sources, ["screenshot", "google"]);
    assert.equal(whereFrom(m), "From your screenshot and Google's copy of your profile. The numbers may be a few days old.");
  });

  test("Instagram's own page fills each gap; its picture when none was cut out; 'No bio' only when it truly has none", () => {
    const page: InstagramProfile = { username: "quiet.shop", fullName: "Quiet Shop", followers: "120", following: "80", posts: "12", picture: "data:image/jpeg;base64,BBBB", from: "instagram" };
    const m = mergeProfile("quiet.shop", { followers: "121" }, page);
    assert.deepEqual([m.posts, m.followers, m.following], ["12", "121", "80"]);
    assert.equal(m.picture, "data:image/jpeg;base64,BBBB");
    assert.equal(m.noBio, "empty");
    assert.deepEqual(m.sources, ["screenshot", "instagram"]);
    assert.equal(whereFrom(m), "From your screenshot and Instagram.");
    assert.equal(mergeProfile("quiet.shop", {}, { ...page, bio: "Calm things." }).noBio, undefined);
  });

  test("the lookup failed: only the screenshot, and a hint to check the username when Instagram didn't show it", () => {
    const m = mergeProfile("wildstoneofficial", seen);
    assert.equal(m.followers, "234K");
    assert.equal(whereFrom(m, "notFound"), "From your screenshot. Instagram didn't show us this username, so check it's right.");
    assert.equal(whereFrom(mergeProfile("wildstoneofficial", {}), "blocked"), "From your screenshot.", "nothing but the username, which came off the screenshot");
    assert.equal(mergeProfile("wildstoneofficial", {}).noBio, "unknown");
  });
});

describe("what the screenshot showed reaches the score", () => {
  beforeEach(() => forgetLookups());

  test("kept per person and handle for 15 minutes, without the photo's place", () => {
    rememberSeen("user-1", "wildstoneofficial", cleanHandleRead(WILD_STONE_READ), 1_000);
    assert.equal(seenFor("user-1", "wildstoneofficial", 2_000)?.followers, "234K");
    assert.equal(seenFor("user-1", "wildstoneofficial", 2_000)?.photo, undefined);
    assert.equal(seenFor("user-2", "wildstoneofficial", 2_000), undefined, "someone else's read");
    assert.equal(seenFor("user-1", "nike", 2_000), undefined);
    assert.equal(seenFor("user-1", "wildstoneofficial", 1_000 + 15 * 60_000), undefined, "too old");
  });

  test("the scoring call gets the screenshot's bio, link and counts, not Google's stale ones", () => {
    const text = profileAsText(profileForScoring(WILD_STONE_GOOGLE, cleanHandleRead(WILD_STONE_READ)));
    assert.equal(
      text,
      "Username: @wildstoneofficial\nName field: Wild Stone\nBio: The ultimate destination for all-new, irresistible Oud fragrances.\n#LogTohNoticeKarenge\nLink: wildstone.in\nCounts: 234K followers, 4 following, 2,392 posts"
    );
  });

  test("with no screenshot read, Google's copy as it was, its missing bio said as not known rather than empty", () => {
    assert.equal(profileAsText(profileForScoring(WILD_STONE_GOOGLE)), "Username: @wildstoneofficial\nName field: Wild Stone\nBio: (not known)\nCounts: 233K followers, 5 following, 2392 posts");
  });

  test("Instagram's picture still rides along to the score", () => {
    const page: InstagramProfile = { username: "quiet.shop", picture: "data:image/jpeg;base64,BBBB", from: "instagram" };
    assert.equal(profileForScoring(page, { bio: "Calm things." }).picture, "data:image/jpeg;base64,BBBB");
  });
});

describe("Instagram's profile page (real, trimmed)", () => {
  test("@nike: name, bio, counts and the picture's address", () => {
    const r = readProfilePage(page("nike"), "nike");
    assert.equal(r.kind, "profile");
    if (r.kind !== "profile") return;
    assert.deepEqual(r.profile, { username: "nike", fullName: "Nike", bio: "Just Do It.", followers: "289M", following: "273", posts: "1,684" });
    assert.match(r.pictureUrl ?? "", /^https:\/\/scontent\.cdninstagram\.com\/v\/.+s150x150/);
    assert.ok(!r.pictureUrl?.includes("&amp;"), "entities decoded");
  });

  test("emoji and @ written as entities come back as characters", () => {
    const r = readProfilePage(page("natgeo"), "natgeo");
    assert.equal(r.kind, "profile");
    if (r.kind !== "profile") return;
    assert.equal(r.profile.fullName, "National Geographic");
    assert.equal(r.profile.bio, "Step into wonder and find your inner explorer with National Geographic \u{1F30E}");
    assert.equal(r.profile.posts, "32K");
    const s = readProfilePage(page("swiggyindia"), "swiggyindia");
    assert.ok(s.kind === "profile" && s.profile.bio === "currently seeing everything in red \u{1F970}");
  });

  test("an account with no name and no bio leaves both empty instead of inventing them", () => {
    const r = readProfilePage(page("empty-bio"), "nykaabeauty");
    assert.equal(r.kind, "profile");
    if (r.kind !== "profile") return;
    assert.deepEqual(r.profile, { username: "nykaabeauty", fullName: undefined, bio: undefined, followers: "152", following: "0", posts: "0" });
  });

  test("a missing account and a hidden one both get Instagram's error page", () => {
    assert.deepEqual(readProfilePage(page("not-found"), "zq9x8_nonexistent_handle_77"), { kind: "error-page" });
    assert.deepEqual(readProfilePage(page("walled"), "nike"), { kind: "error-page" });
  });

  test("a page about someone else is never taken for theirs", () => {
    assert.deepEqual(readProfilePage(page("nike"), "nike_india"), { kind: "unreadable" });
    assert.deepEqual(readProfilePage("<html><head><title>Login • Instagram</title></head></html>", "nike"), { kind: "unreadable" });
  });

  test("reading stops once the description tag or the page's route has arrived", () => {
    const html = page("nike");
    assert.equal(pageHasEnough(html.slice(0, html.indexOf('name="description"') - 400)), false);
    assert.equal(pageHasEnough(html), true);
    assert.equal(pageHasEnough(page("not-found")), true);
  });

  test("entities: numbers, hex, names; nonsense left alone", () => {
    assert.equal(decodeEntities("&#064;nike &#x2022; &quot;hi&quot; &amp; &#039;x&#039; &bogus; &#x110000;"), "@nike • \"hi\" & 'x' &bogus; &#x110000;");
  });
});

describe("Google's copy, when Instagram won't answer", () => {
  // Built in SerpApi's organic_results shape (title, link, snippet) with Instagram's own wording.
  // Not a recorded search: a real one costs a paid search, so this path is unverified against Google.
  const results = [
    { title: "Nike Running (@nikerunning) • Instagram photos and videos", link: "https://www.instagram.com/nikerunning/", snippet: "4M Followers, 120 Following, 2,001 Posts - Nike Running (@nikerunning) on Instagram: \"Run.\"" },
    { title: "Nike (@nike) • Instagram photos and videos", link: "https://www.instagram.com/nike/?hl=en", snippet: "289M followers · 273 following · 1,684 posts · Nike (@nike) on Instagram: “Just Do It.”" },
  ];

  test("only the result that is exactly their profile counts", () => {
    assert.deepEqual(readSearchResults(results, "nike"), { username: "nike", fullName: "Nike", bio: "Just Do It.", followers: "289M", following: "273", posts: "1,684" });
    assert.equal(readSearchResults(results.slice(0, 1), "nike"), null);
    assert.equal(readSearchResults([{ title: "Nike (@nike)", link: "https://www.instagram.com/p/abc/" }], "nike"), null);
  });
});

describe("what goes to the scoring call", () => {
  test("the profile as plain lines, empty parts said out loud", () => {
    assert.equal(
      profileAsText({ username: "nykaabeauty", followers: "152", following: "0", posts: "0", from: "instagram" }),
      "Username: @nykaabeauty\nName field: (empty)\nBio: (empty)\nCounts: 152 followers, 0 following, 0 posts"
    );
  });

  test("the picture rides along as an image, only when it's a real data URL", () => {
    assert.deepEqual(inlineImage("data:image/jpeg;base64,/9j/AAAA"), { mimeType: "image/jpeg", data: "/9j/AAAA" });
    assert.equal(inlineImage("https://scontent.cdninstagram.com/x.jpg"), undefined);
    assert.equal(inlineImage("data:image/svg+xml;base64,PHN2Zz4="), undefined);
  });
});

// ─── The lookup, with Instagram and SerpApi stubbed ───

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
function stubFetch(route: Route) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    return route(url, init);
  }) as typeof fetch;
  return { fetchImpl, calls };
}
const html = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html" } });
const jpeg = () => new Response(new Uint8Array(PICTURE), { headers: { "content-type": "image/jpeg", "content-length": String(PICTURE.length) } });
const serp = (organic: unknown[]) => new Response(JSON.stringify({ organic_results: organic }), { headers: { "content-type": "application/json" } });

describe("looking a profile up", () => {
  beforeEach(() => forgetLookups());

  test("found on its page: one fetch of the fixed address, no redirects followed, the picture kept as a data URL", async () => {
    const { fetchImpl, calls } = stubFetch((url) => (url.startsWith("https://www.instagram.com/") ? html(page("nike")) : jpeg()));
    const r = await findInstagramProfile("nike", { fetchImpl, serpApiKey: "key" });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.profile.fullName, "Nike");
    assert.equal(r.profile.from, "instagram");
    assert.equal(r.profile.picture, `data:image/jpeg;base64,${PICTURE.toString("base64")}`);
    assert.equal(calls[0].url, "https://www.instagram.com/nike/");
    assert.equal(calls[0].init?.redirect, "manual");
    assert.ok(calls[0].init?.signal, "with a timeout");
    assert.ok(!calls.some((c) => c.url.includes("serpapi")), "no paid search");

    const again = await findInstagramProfile("nike", { fetchImpl });
    assert.equal(again.ok, true);
    assert.equal(calls.length, 2, "the second look comes from memory (page + picture only once)");
  });

  test("Instagram's error page and no SerpApi key: couldn't find, with the handle in the words", async () => {
    const { fetchImpl } = stubFetch(() => html(page("not-found")));
    const r = await findInstagramProfile("zq9x8_nonexistent_handle_77", { fetchImpl });
    assert.deepEqual(r, { ok: false, reason: "notFound", message: "We couldn't find @zq9x8_nonexistent_handle_77 on Instagram. Check the spelling, or add a screenshot instead." });
  });

  test("Instagram sends the login page (a redirect): refused, and not asked again for a while", async () => {
    const { fetchImpl, calls } = stubFetch(() => new Response(null, { status: 302, headers: { location: "https://www.instagram.com/accounts/login/" } }));
    let t = 1_000_000;
    const r = await findInstagramProfile("nike", { fetchImpl, now: () => t });
    assert.deepEqual(r, { ok: false, reason: "blocked", message: "Instagram didn't let us in right now, add a screenshot instead." });
    await findInstagramProfile("natgeo", { fetchImpl, now: () => t });
    assert.equal(calls.length, 1, "backing off: the second lookup doesn't ask Instagram");
    t += 6 * 60_000;
    await findInstagramProfile("natgeo", { fetchImpl, now: () => t });
    assert.equal(calls.length, 2, "asks again after the back-off");
  });

  test("a 429, a timeout or a page without profile tags all count as refused", async () => {
    for (const answer of [() => html("slow down", 429), () => Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" })), () => html("<html><head><title>Instagram</title></head></html>")]) {
      forgetLookups();
      const { fetchImpl } = stubFetch(answer);
      const r = await findInstagramProfile("nike", { fetchImpl });
      assert.equal(r.ok ? "ok" : r.reason, "blocked");
    }
  });

  test("a stalled connection is tried once more", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      if (++calls === 1) throw Object.assign(new Error("fetch failed"), { name: "TypeError" });
      return html(page("nike"));
    }) as typeof fetch;
    const r = await findInstagramProfile("nike", { fetchImpl });
    assert.equal(r.ok, true);
    assert.equal(calls, 3, "page twice, then the picture (from the same stub)");
  });

  test("slow answers don't pause asking Instagram for everyone", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      if (++calls <= 2) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      return html(page("nike"));
    }) as typeof fetch;
    const first = await findInstagramProfile("nike", { fetchImpl });
    assert.equal(first.ok ? "ok" : first.reason, "blocked");
    assert.equal(calls, 2, "two tries");
    const second = await findInstagramProfile("nike", { fetchImpl });
    assert.equal(second.ok, true, "asked again straight away");
  });

  test("refused, then Google's copy through SerpApi (one search), without a picture", async () => {
    const { fetchImpl, calls } = stubFetch((url) =>
      url.startsWith("https://serpapi.com/")
        ? serp([{ position: 1, title: "Nike (@nike) • Instagram photos and videos", link: "https://www.instagram.com/nike/", snippet: "289M Followers, 273 Following, 1,684 Posts - Nike (@nike) on Instagram: \"Just Do It.\"" }])
        : html("", 429)
    );
    const r = await findInstagramProfile("nike", { fetchImpl, serpApiKey: "test-key" });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.profile.from, "google");
    assert.equal(r.profile.picture, undefined);
    const search = new URL(calls[1].url);
    assert.equal(search.host, "serpapi.com");
    assert.equal(search.searchParams.get("engine"), "google");
    assert.equal(search.searchParams.get("q"), 'site:instagram.com "nike"');
    assert.equal(calls.length, 2);
  });

  test("no Google step once this person's share of searches is used up", async () => {
    const { fetchImpl, calls } = stubFetch(() => html("", 429));
    const r = await findInstagramProfile("nike", { fetchImpl, serpApiKey: "test-key", mayUseGoogle: () => false });
    assert.equal(r.ok ? "ok" : r.reason, "blocked");
    assert.ok(!calls.some((c) => c.url.includes("serpapi")));
  });

  test("error page and Google has nothing either: couldn't find", async () => {
    const { fetchImpl } = stubFetch((url) => (url.startsWith("https://serpapi.com/") ? serp([]) : html(page("not-found"))));
    const r = await findInstagramProfile("zq9x8_nonexistent_handle_77", { fetchImpl, serpApiKey: "test-key" });
    assert.equal(r.ok ? "ok" : r.reason, "notFound");
  });
});

describe("the profile picture", () => {
  test("only from Instagram's picture servers, over https", async () => {
    const { fetchImpl, calls } = stubFetch(() => jpeg());
    assert.equal(await fetchPicture("https://evil.example/x.jpg", fetchImpl), undefined);
    assert.equal(await fetchPicture("https://cdninstagram.com.evil.example/x.jpg", fetchImpl), undefined);
    assert.equal(await fetchPicture("http://scontent.cdninstagram.com/x.jpg", fetchImpl), undefined);
    assert.equal(calls.length, 0);
    assert.match((await fetchPicture("https://scontent.cdninstagram.com/x.jpg", fetchImpl)) ?? "", /^data:image\/jpeg;base64,\/9j\//);
  });

  test("nothing that isn't really a small picture", async () => {
    const big = stubFetch(() => new Response(new Uint8Array(200 * 1024), { headers: { "content-type": "image/jpeg" } }));
    assert.equal(await fetchPicture("https://scontent.cdninstagram.com/x.jpg", big.fetchImpl), undefined, "too large");
    const svg = stubFetch(() => new Response("<svg onload=alert(1)>", { headers: { "content-type": "image/svg+xml" } }));
    assert.equal(await fetchPicture("https://scontent.cdninstagram.com/x.svg", svg.fetchImpl), undefined, "not a photo type");
    const fake = stubFetch(() => new Response("<html>not a jpeg at all</html>", { headers: { "content-type": "image/jpeg" } }));
    assert.equal(await fetchPicture("https://scontent.cdninstagram.com/x.jpg", fake.fetchImpl), undefined, "bytes aren't a picture");
    const moved = stubFetch(() => new Response(null, { status: 302, headers: { location: "https://evil.example/x.jpg" } }));
    assert.equal(await fetchPicture("https://scontent.cdninstagram.com/x.jpg", moved.fetchImpl), undefined, "redirects not followed");
  });
});
