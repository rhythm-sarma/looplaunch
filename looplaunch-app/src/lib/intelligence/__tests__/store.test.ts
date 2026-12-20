import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FakeSupabase } from "../../db/__tests__/fake-supabase";
import { addMessagesToSession, claimSession, createSession, deleteOwnedSession, getSession, listSessionSummaries, updateMessage, updateSession } from "../store";
import type { ChatMessage } from "../types";

const say = (id: string, role: "user" | "assistant", content: string): ChatMessage => ({ id, role, content, timestamp: "2026-12-20T00:00:00.000Z" });
const analysis = (n: number, over: Record<string, unknown> = {}) => ({
  id: `s${n}`,
  user_id: "asha",
  status: "ready",
  onboarding_input: { website: `https://shop${n}.in`, industry: "Fashion" },
  company_intelligence: { name: `Shop ${n}` },
  messages: [say("p", "user", "Build a prioritized 7-Day execution strategy for Shop"), say("a", "assistant", "Day 1"), say("q", "user", `What about ${n}?`)],
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: `v${n}`,
  ...over,
});

describe("saving an analysis", () => {
  test("two requests opening the same analysis read it once and share it", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1)] }).install();
    const [a, b] = await Promise.all([getSession("s1"), getSession("s1")]);
    assert.equal(db.take().length, 1);
    assert.equal(a, b, "two copies would overwrite each other's answers");
  });

  test("a question and its answer are one save", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1)] }).install();
    await getSession("s1");
    db.take();
    await addMessagesToSession("s1", [say("u2", "user", "Why?"), say("a2", "assistant", "Because.")]);
    assert.deepEqual(db.take().map((q) => q.action), ["update"]);
    assert.equal((db.tables.sessions[0].messages as unknown[]).length, 5);
  });

  test("quick changes go together, the last one wins, and different columns all arrive", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1)] }).install();
    db.delayMs = 10;
    await getSession("s1");
    db.take();
    await Promise.all([
      ...[[0], [0, 1], [0, 1, 2], [0, 1, 2, 3]].map((doneDays) => updateMessage("s1", "a", { doneDays })),
      updateSession("s1", { statusMessage: "still saved" }),
    ]);
    assert.equal(db.take().length, 2, "one on its way, and one with everything after it");
    const saved = db.tables.sessions[0];
    assert.deepEqual((saved.messages as ChatMessage[])[1].doneDays, [0, 1, 2, 3]);
    assert.equal(saved.status_message, "still saved");
  });
});

describe("the lists on Home and History", () => {
  test("read once, then from memory, then only what changed", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1), analysis(2), analysis(3)] }).install();
    const first = await listSessionSummaries("asha");
    assert.deepEqual(
      first.map((s) => [s.companyName, s.questionCount, s.lastQuestion]),
      [["Shop 3", 1, "What about 3?"], ["Shop 2", 1, "What about 2?"], ["Shop 1", 1, "What about 1?"]]
    );
    assert.equal(db.take().length, 1);

    await listSessionSummaries("asha");
    assert.equal(db.take().length, 0, "Home and History share it");

    await addMessagesToSession("s2", [say("u2", "user", "And reels?"), say("a2", "assistant", "Yes.")]);
    db.take();
    const after = await listSessionSummaries("asha");
    assert.deepEqual([after[0].companyName, after[0].questionCount, after[0].lastQuestion], ["Shop 2", 2, "And reels?"]);
    const asked = db.take();
    assert.equal(asked.length, 1);
    assert.ok(!asked[0].columns?.includes("messages"), "no chat is downloaded again");
  });

  test("a chat changed by another server is the only one read again", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1), analysis(2)] }).install();
    await listSessionSummaries("asha");
    Object.assign(db.tables.sessions[0], { updated_at: "v9", messages: [say("q", "user", "New one")] });
    (globalThis as unknown as { __sharedCaches: Map<string, Map<string, unknown>> }).__sharedCaches.get("session-summaries")!.clear();
    db.take();
    assert.equal((await listSessionSummaries("asha"))[0].lastQuestion, "New one");
    assert.deepEqual(db.take().map((q) => q.columns?.includes("messages")), [false, true]);
  });

  test("new, claimed and deleted analyses show at once", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1), analysis(2, { user_id: null })] }).install();
    assert.equal((await listSessionSummaries("asha")).length, 1);
    await createSession({ website: "https://new.in" } as Parameters<typeof createSession>[0], "asha");
    assert.equal((await listSessionSummaries("asha")).length, 2);
    assert.equal(await claimSession("s2", "asha"), true);
    assert.equal((await listSessionSummaries("asha")).length, 3);
    assert.equal(await deleteOwnedSession("s1", "someone else"), "not-found");
    assert.equal(await deleteOwnedSession("s1", "asha"), "deleted");
    assert.ok((await listSessionSummaries("asha")).every((s) => s.id !== "s1"));
    assert.equal(db.tables.sessions.length, 2);
  });

  test("a list that couldn't be read isn't remembered as empty", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1)] }).install();
    db.fail = () => "timeout";
    assert.deepEqual(await listSessionSummaries("asha"), []);
    db.fail = null;
    assert.equal((await listSessionSummaries("asha")).length, 1);
  });
});
