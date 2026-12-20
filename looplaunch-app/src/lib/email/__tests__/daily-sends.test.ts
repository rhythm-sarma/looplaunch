import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { encryptToken } from "../../calendar/crypto";
import { runDailyAgendas } from "../../calendar/service";
import { findConnection } from "../../calendar/store";
import { FakeSupabase, type Query } from "../../db/__tests__/fake-supabase";
import { getPlanEmail, runPlanEmails } from "../../plan-email/service";
import { BATCH_SIZE, groupBy, inBatches } from "../batches";

// 8:30 in the morning in India, where everyone below lives
const MORNING = new Date("2026-12-20T03:00:00.000Z");
const TODAY = "2026-12-20";
const YESTERDAY = "2026-12-19";
const KEY = Buffer.alloc(32, 7);

const people = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `u${i}`, email: `p${i}@example.com` }));
const counts = (queries: Query[]) => Object.fromEntries(groupBy(queries, (q) => `${q.table} ${q.action}`).map((same) => [`${same[0].table} ${same[0].action}`, same.length]));

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let emailed: string[] = [];
let refused: Set<string>;
let deadTokens: Set<string>;

beforeEach(() => {
  emailed = [];
  refused = new Set();
  deadTokens = new Set();
  Object.assign(process.env, {
    BREVO_API_KEY: "fake",
    AGENDA_EMAIL_FROM: "plans@example.com",
    GOOGLE_CALENDAR_CLIENT_ID: "fake",
    GOOGLE_CALENDAR_CLIENT_SECRET: "fake",
    CALENDAR_TOKEN_KEY: KEY.toString("base64"),
  });
  // Nothing in these tests may reach a real service
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const to = String(url);
    if (to.startsWith("https://api.brevo.com/")) {
      const email = (JSON.parse(String(init?.body)) as { to: { email: string }[] }).to[0].email;
      if (refused.has(email)) return new Response("no", { status: 400 });
      emailed.push(email);
      return Response.json({});
    }
    if (to.startsWith("https://oauth2.googleapis.com/token")) {
      const token = (init?.body as URLSearchParams).get("refresh_token")!;
      return deadTokens.has(token) ? Response.json({ error: "invalid_grant" }, { status: 400 }) : Response.json({ access_token: "a" });
    }
    if (to.startsWith("https://www.googleapis.com/calendar/")) return Response.json({ items: [] });
    throw new Error(`Unexpected request to ${to}`);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...realEnv };
});

const guide = { goal: "Sell more", tasks: ["Do this", "Then this"] };
const plan = (id: string, over: Record<string, unknown> = {}) => ({
  user_id: id,
  session_id: `s-${id}`,
  company: "Shop",
  steps: ["One", "Two", "Three"].map((text) => ({ text, guide })),
  next_step: 1,
  time_zone: "Asia/Kolkata",
  send_hour: 8,
  status: "active",
  last_sent_on: YESTERDAY,
  ...over,
});
const connection = (id: string, over: Record<string, unknown> = {}) => ({
  user_id: id,
  google_email: null,
  refresh_token: encryptToken(`token-${id}`, KEY),
  time_zone: "Asia/Kolkata",
  send_hour: 8,
  channel: "email",
  whatsapp: null,
  status: "active",
  last_sent_on: YESTERDAY,
  ...over,
});

describe("batches", () => {
  test("split in order, and grouped by what they share", () => {
    assert.deepEqual(inBatches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(groupBy(["ab", "c", "de"], (s) => String(s.length)), [["ab", "de"], ["c"]]);
  });
});

describe("the morning plan emails", () => {
  test("45 people take a few queries per batch, not a few per person", async () => {
    const everyone = people(45);
    const db = new FakeSupabase({ plan_emails: everyone.map((p) => plan(p.id)) }, everyone).install();
    const summary = await runPlanEmails(MORNING);
    assert.deepEqual(summary, { active: 45, due: 45, sent: 45, failed: 0, finished: 0 });
    assert.deepEqual([...emailed].sort(), everyone.map((p) => p.email).sort(), "each person once");

    const batches = Math.ceil(45 / BATCH_SIZE);
    assert.deepEqual(counts(db.take()), { "plan_emails select": 1, "plan_emails update": batches * 2, "auth.users users": batches });
    assert.ok(db.tables.plan_emails.every((row) => row.next_step === 2 && row.last_sent_on === TODAY && row.status === "active"));

    await runPlanEmails(MORNING);
    assert.equal(emailed.length, 45, "nobody is emailed twice in a day");
  });

  test("one that fails is handed back for the next try, and the others still go", async () => {
    const everyone = people(4);
    const db = new FakeSupabase(
      { plan_emails: [plan("u0"), plan("u1"), plan("u2", { next_step: 2 }), plan("u3", { next_step: 3 }), plan("u9")] },
      everyone
    ).install();
    refused.add("p1@example.com");
    const summary = await runPlanEmails(MORNING);
    assert.deepEqual(summary, { active: 5, due: 5, sent: 2, failed: 2, finished: 2 });
    const row = (id: string) => db.tables.plan_emails.find((r) => r.user_id === id)!;
    assert.deepEqual([row("u0").next_step, row("u0").last_sent_on], [2, TODAY]);
    assert.deepEqual([row("u1").next_step, row("u1").last_sent_on], [1, YESTERDAY], "Brevo refused it");
    assert.deepEqual([row("u2").next_step, row("u2").status], [3, "done"], "that was the last step");
    assert.equal(row("u3").status, "done", "past the end, so nothing is sent");
    assert.equal(row("u9").last_sent_on, YESTERDAY, "an account with no email");
    assert.deepEqual([...emailed].sort(), ["p0@example.com", "p2@example.com"]);
  });

  test("only people whose hour has come", async () => {
    new FakeSupabase({ plan_emails: [plan("u0"), plan("u1", { send_hour: 10 }), plan("u2", { last_sent_on: TODAY })] }, people(3)).install();
    assert.equal((await runPlanEmails(MORNING)).sent, 1);
    assert.deepEqual(emailed, ["p0@example.com"]);
  });

  test("the menu reads it once, and sees a send straight away", async () => {
    const db = new FakeSupabase({ plan_emails: [plan("u0")] }, people(1)).install();
    assert.equal((await getPlanEmail("u0")).subscription?.sentSteps, 1);
    db.take();
    await getPlanEmail("u0");
    assert.equal(db.take().length, 0);
    await runPlanEmails(MORNING);
    assert.equal((await getPlanEmail("u0")).subscription?.sentSteps, 2);
  });
});

describe("the morning calendar agendas", () => {
  test("45 people take a few queries per batch, not a few per person", async () => {
    const everyone = people(45);
    const db = new FakeSupabase({ calendar_connections: everyone.map((p) => connection(p.id)) }, everyone).install();
    assert.deepEqual(await runDailyAgendas(MORNING), { connections: 45, due: 45, sent: 45, notSent: 0, failed: 0, reconnect: 0 });
    assert.equal(new Set(emailed).size, 45);
    const batches = Math.ceil(45 / BATCH_SIZE);
    const asked = db.take();
    assert.deepEqual(counts(asked), { "calendar_connections select": 1, "calendar_connections update": batches * 2, "auth.users users": batches });
    assert.ok(!asked[0].columns?.includes("refresh_token"), "tokens are read only for the people being sent to");
  });

  test("a dead Google login, a refused email and a missing WhatsApp setup each touch one person", async () => {
    const db = new FakeSupabase(
      { calendar_connections: [connection("u0"), connection("u1"), connection("u2"), connection("u3", { channel: "whatsapp", whatsapp: "+910000000000" })] },
      people(4)
    ).install();
    deadTokens.add("token-u1");
    refused.add("p2@example.com");
    await findConnection("u1");
    assert.deepEqual(await runDailyAgendas(MORNING), { connections: 4, due: 4, sent: 1, notSent: 1, failed: 1, reconnect: 1 });
    const on = (id: string) => db.tables.calendar_connections.find((r) => r.user_id === id)!.last_sent_on;
    assert.deepEqual([on("u0"), on("u2"), on("u3")], [TODAY, YESTERDAY, YESTERDAY]);
    assert.equal((await findConnection("u1"))?.status, "reconnect", "Settings says so straight away");
  });
});
