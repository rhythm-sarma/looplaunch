import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FakeSupabase } from "../../db/__tests__/fake-supabase";
import { addMessagesToSession, claimSession, createSession, deleteFollowUp, deleteOwnedSession, getSession, listSessionSummaries, updateMessage, updateSession } from "../store";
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

describe("deleting a question", () => {
  const conversation = (): ChatMessage[] => [
    say("p", "user", "Build a prioritized 7-Day execution strategy for Shop"),
    {
      ...say("a", "assistant", "Your strategy"),
      doneDays: [0, 3],
      scripts: [{ id: "s1", length: "About 30 seconds", title: "Walk closer", hook: "Stop zooming.", openingShot: "", say: "Walk closer.", film: "", onScreenText: "", cta: "Try it", status: "posted" }],
    },
    say("q1", "user", "Is my price right?"),
    say("a1", "assistant", "Mostly yes."),
    { ...say("q2", "user", "Give me 3 captions"), section: "content" },
    { ...say("a2", "assistant", "Here are three."), section: "content" },
  ];
  const ids = (messages: unknown) => (messages as ChatMessage[]).map((m) => m.id);

  test("the question and Loopy's answer leave memory and the database in one save; the strategy stays as it was", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1, { messages: conversation() })] }).install();
    assert.equal((await listSessionSummaries("asha"))[0].questionCount, 2);
    await getSession("s1");
    db.take();

    assert.deepEqual(await deleteFollowUp("s1", "q1"), { removed: ["q1", "a1"] });
    assert.deepEqual(db.take("sessions").map((q) => q.action), ["update"]);
    const saved = db.tables.sessions[0].messages as ChatMessage[];
    assert.deepEqual(ids(saved), ["p", "a", "q2", "a2"]);
    assert.deepEqual(saved[1].doneDays, [0, 3]);
    assert.equal(saved[1].scripts?.[0].status, "posted");
    assert.deepEqual(ids((await getSession("s1"))?.messages), ["p", "a", "q2", "a2"], "memory doesn't serve the old copy");
    assert.equal((await listSessionSummaries("asha"))[0].questionCount, 1, "History counts one question fewer");
  });

  test("by the answer's id too; another tab's question is left alone", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1, { messages: conversation() })] }).install();
    assert.deepEqual(await deleteFollowUp("s1", "a2"), { removed: ["q2", "a2"] });
    assert.deepEqual(ids(db.tables.sessions[0].messages), ["p", "a", "q1", "a1"]);
  });

  test("never the strategy or its prompt; an id that isn't there is not found; neither saves", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1, { messages: conversation() })] }).install();
    await getSession("s1");
    db.take();
    assert.equal(await deleteFollowUp("s1", "a"), "refused");
    assert.equal(await deleteFollowUp("s1", "p"), "refused");
    assert.equal(await deleteFollowUp("s1", "gone"), "not-found");
    assert.equal(await deleteFollowUp("nope", "q1"), "not-found");
    assert.deepEqual(db.take("sessions").filter((q) => q.action !== "select"), []);
    assert.deepEqual(ids((await getSession("s1"))?.messages), ["p", "a", "q1", "a1", "q2", "a2"]);
  });

  test("a save that fails puts them back in memory, where they were", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1, { messages: conversation() })] }).install();
    await getSession("s1");
    db.fail = (q) => (q.action === "update" ? "timeout" : undefined);
    assert.equal(await deleteFollowUp("s1", "q1"), "failed");
    assert.deepEqual(ids((await getSession("s1"))?.messages), ["p", "a", "q1", "a1", "q2", "a2"]);
    assert.deepEqual(ids(db.tables.sessions[0].messages), ["p", "a", "q1", "a1", "q2", "a2"]);
  });

  test("an answer saved while the delete is on its way isn't lost", async () => {
    const db = new FakeSupabase({ sessions: [analysis(1, { messages: conversation() })] }).install();
    db.delayMs = 10;
    await getSession("s1");
    await Promise.all([deleteFollowUp("s1", "q1"), addMessagesToSession("s1", [say("q3", "user", "And Diwali?"), say("a3", "assistant", "Start early.")])]);
    assert.deepEqual(ids(db.tables.sessions[0].messages), ["p", "a", "q2", "a2", "q3", "a3"]);
  });
});
