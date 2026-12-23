import assert from "node:assert/strict";
import { afterEach, before, describe, test } from "node:test";
import JSZip from "jszip";
import { buildAuthUrl } from "../calendar/google";
import { decodeOAuthCookie, encodeOAuthCookie } from "../calendar/oauth-cookie";
import { DRIVE_FILE_SCOPE, createGoogleSheet, sheetFromCode, sheetsReady } from "../google-sheets";
import { sevenDayPrompt } from "../intelligence/plan";
import type { IntelligenceSession } from "../intelligence/types";

const STRATEGY = "## 7 DAYS\n\n**MON:** Audit your headline — today.\n**TUE:** Film the Reel.\n**WED:** Post the poll.\n**THU:** Post the Reel.\n**FRI:** Reply to DMs.\n**SAT:** Film the next one.\n**SUN:** Review the numbers.";
const session = {
  id: "ll_1",
  onboardingInput: { companyName: "Asha's Café" },
  messages: [
    { id: "q1", role: "user", content: sevenDayPrompt("Asha's Café"), timestamp: "2026-12-20T10:00:00Z" },
    { id: "a1", role: "assistant", content: STRATEGY, timestamp: "2026-12-20T10:01:00Z", doneDays: [0] },
  ],
} as unknown as IntelligenceSession;

type Call = { url: URL; init: RequestInit };
const realFetch = globalThis.fetch;
/** A pretend Google: answers the token request, then the upload. */
function pretendGoogle(answers: { scope?: string; upload?: () => Response }) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.host === "oauth2.googleapis.com") return Response.json({ access_token: "token-1", scope: answers.scope ?? DRIVE_FILE_SCOPE });
    return answers.upload?.() ?? Response.json({ id: "SHEET_1", owners: [{ emailAddress: "asha@gmail.com" }] });
  }) as typeof fetch;
  return calls;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** The two parts of an upload: what the file is, and the file. */
function readUpload(init: RequestInit) {
  const type = new Headers(init.headers).get("content-type") ?? "";
  const boundary = /^multipart\/related; boundary=([\w-]+)$/.exec(type)?.[1];
  assert.ok(boundary, type);
  const body = Buffer.from(init.body as Uint8Array);
  const parts: { head: string; content: Buffer }[] = [];
  let at = body.indexOf(`--${boundary}\r\n`);
  while (at >= 0) {
    const start = at + boundary!.length + 4;
    const next = body.indexOf(`\r\n--${boundary}`, start);
    const gap = body.indexOf("\r\n\r\n", start);
    parts.push({ head: body.subarray(start, gap).toString(), content: body.subarray(gap + 4, next) });
    at = body.indexOf(`--${boundary}\r\n`, next);
  }
  assert.equal(body.subarray(-boundary!.length - 4).toString(), `--${boundary}--`);
  return parts;
}

describe("Google Sheets", () => {
  before(() => {
    process.env.GOOGLE_SHEETS_LAUNCH = "on";
    process.env.GOOGLE_CALENDAR_CLIENT_ID = "client-1";
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET = "secret-1";
    process.env.GOOGLE_CALENDAR_REDIRECT_URI = "http://localhost:3000/oauth/callback";
  });

  test("asks only to create files, once, and lets people pick their account", () => {
    const q = new URL(buildAuthUrl({ clientId: "c", redirectUri: "r" }, { state: "s", codeVerifier: "v", scopes: [DRIVE_FILE_SCOPE], once: true })).searchParams;
    assert.equal(q.get("scope"), "https://www.googleapis.com/auth/drive.file");
    assert.equal(q.get("access_type"), "online");
    assert.equal(q.get("prompt"), "select_account");
  });

  test("uploads the workbook as it is, to be made into a Google Sheet, and opens it in the right account", async () => {
    const calls = pretendGoogle({});
    const xlsx = new Uint8Array([80, 75, 3, 4, 13, 10, 45, 45, 0, 255]);
    assert.equal(await createGoogleSheet("token-1", 'R&D "Co" — वीकली', xlsx), "https://docs.google.com/spreadsheets/d/SHEET_1/edit?authuser=asha%40gmail.com");
    const [{ url, init }] = calls;
    assert.equal(url.origin + url.pathname, "https://www.googleapis.com/upload/drive/v3/files");
    assert.deepEqual([url.searchParams.get("uploadType"), init.method, new Headers(init.headers).get("authorization")], ["multipart", "POST", "Bearer token-1"]);
    const [about, file] = readUpload(init);
    assert.deepEqual(JSON.parse(about.content.toString()), { name: 'R&D "Co" — वीकली', mimeType: "application/vnd.google-apps.spreadsheet" });
    assert.match(file.head, /Content-Type: application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
    assert.deepEqual(new Uint8Array(file.content), xlsx);
  });

  test("the sheet holds the plan, worded the way the page shows it", async () => {
    const calls = pretendGoogle({});
    const made = await sheetFromCode(session, "a1", "code-1", "verifier-1");
    assert.deepEqual(made, { url: "https://docs.google.com/spreadsheets/d/SHEET_1/edit?authuser=asha%40gmail.com" });
    const token = new URLSearchParams(String(calls[0].init.body));
    assert.deepEqual([token.get("code"), token.get("code_verifier"), token.get("grant_type")], ["code-1", "verifier-1", "authorization_code"]);
    const [about, file] = readUpload(calls[1].init);
    assert.equal(JSON.parse(about.content.toString()).name, "Asha's Café weekly plan");
    const words = await (await JSZip.loadAsync(file.content)).file("xl/sharedStrings.xml")!.async("string");
    assert.match(words, /Week 1: {2}7 days/);
    assert.match(words, /Audit your headline/);
    assert.doesNotMatch(words, /—/);
  });

  test("an answer it can't find means the newest strategy", async () => {
    pretendGoogle({});
    assert.ok("url" in (await sheetFromCode(session, "assistant-123", "code-1", "verifier-1")));
    assert.deepEqual(await sheetFromCode({ ...session, messages: [] }, "a1", "code-1", "verifier-1"), { problem: "error" });
  });

  test("says why there's no sheet", async (t) => {
    t.mock.method(console, "error", () => {});
    const no = (status: number, error: object) => () => Response.json({ error }, { status });
    const result = async (answers: Parameters<typeof pretendGoogle>[0]) => {
      const calls = pretendGoogle(answers);
      return { made: await sheetFromCode(session, "a1", "code-1", "verifier-1"), uploads: calls.length - 1 };
    };
    // They unticked the permission: nothing is uploaded
    assert.deepEqual(await result({ scope: "openid" }), { made: { problem: "permission" }, uploads: 0 });
    assert.deepEqual((await result({ upload: no(403, { message: "off", errors: [{ reason: "accessNotConfigured" }] }) })).made, { problem: "api_disabled" });
    assert.deepEqual((await result({ upload: no(403, { message: "full", errors: [{ reason: "storageQuotaExceeded" }] }) })).made, { problem: "error" });
    assert.deepEqual((await result({ upload: () => Response.json({}) })).made, { problem: "error" });
  });

  test("stays off until it's switched on and Google is set up", async () => {
    const calls = pretendGoogle({});
    for (const [name, value] of [["GOOGLE_SHEETS_LAUNCH", "on"], ["GOOGLE_CALENDAR_CLIENT_SECRET", "secret-1"]]) {
      assert.equal(sheetsReady(), true);
      delete process.env[name];
      assert.equal(sheetsReady(), false, name);
      assert.deepEqual(await sheetFromCode(session, "a1", "code-1", "verifier-1"), { problem: "unavailable" });
      process.env[name] = value;
    }
    assert.equal(calls.length, 0);
  });

  test("the sign-in cookie remembers which analysis it's for", () => {
    const value = { state: "s", verifier: "v", userId: "u", sheet: { sessionId: "ll_1", strategyId: "a1" } };
    assert.deepEqual(decodeOAuthCookie(encodeOAuthCookie(value)), value);
    const damaged = { ...value, sheet: { sessionId: 1 } } as unknown as Parameters<typeof encodeOAuthCookie>[0];
    assert.deepEqual(decodeOAuthCookie(encodeOAuthCookie(damaged)), { state: "s", verifier: "v", userId: "u" });
  });
});
