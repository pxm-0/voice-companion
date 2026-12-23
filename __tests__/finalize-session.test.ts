import { beforeEach, expect, it, vi } from "vitest"

const db = vi.hoisted(() => {
  const model = () => ({
    create: vi.fn(async () => ({ id: "new-session" })),
    createMany: vi.fn(),
    findMany: vi.fn(async () => []),
    findUnique: vi.fn(async () => null),
    update: vi.fn(async () => ({ id: "session-1" })),
    upsert: vi.fn(),
  })
  const models = {
    journalSession: model(),
    profileMemory: model(),
    profileSnapshot: model(),
    sessionSummary: model(),
    task: model(),
    user: model(),
  }
  return { ...models, $transaction: vi.fn(async (run: (tx: typeof models) => unknown) => run(models)) }
})

vi.mock("@/lib/prisma", () => ({ prisma: db }))
vi.mock("@/lib/memory", () => ({ upsertMemories: async () => {}, decayMemories: async () => {} }))
vi.mock("@/lib/session-summary", () => ({
  generateSessionSummary: async () => ({
    title: "T",
    sessionSummary: "S",
    keyThemes: [],
    rapidLogBullets: [],
    actionItems: [],
    mood: "M",
    patternSummary: "P",
    profileSummary: "P",
    memories: [],
  }),
}))

const { finalizeSession, getSessionList, getTodayHubData } = await import("@/lib/session-finalizer")

const body = {
  startedAt: "2026-04-07T10:00:00Z",
  endedAt: "2026-04-07T10:30:00Z",
  mode: "reflect",
  inputType: "voice",
  turns: [{ id: "t1", role: "user", text: "Long day.", status: "final" }],
}

beforeEach(() => vi.clearAllMocks())

it("finalizes the started session instead of creating a second one", async () => {
  const result = await finalizeSession(body, "u1", "session-1")

  expect(result).toMatchObject({ sessionId: "session-1", status: "completed" })
  expect(db.journalSession.create).not.toHaveBeenCalled()
  expect(db.journalSession.update).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      where: { id: "session-1", userId: "u1", status: "IN_PROGRESS" },
      data: expect.objectContaining({
        turns: { create: [{ orderIndex: 0, role: "USER", text: "Long day.", status: "FINAL" }] },
      }),
    }),
  )
})

it.each([
  ["transcript pruning", () => finalizeSession(body, "u1", "session-1")],
  ["the journal list", () => getSessionList("u1")],
  ["the today page", () => getTodayHubData("u1")],
])("leaves unfinished sessions out of %s", async (_name, run) => {
  await run()
  expect(db.journalSession.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: expect.objectContaining({ status: { not: "IN_PROGRESS" } }) }),
  )
})
