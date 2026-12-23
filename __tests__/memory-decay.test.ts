import { beforeEach, expect, it, vi } from "vitest"

const WEEK = 7 * 24 * 60 * 60 * 1000
const START = new Date("2026-01-01T00:00:00Z").getTime()
const row = { id: "m1", weight: 1, lastSeenAt: new Date(START), updatedAt: new Date(START) }

vi.mock("@/lib/prisma", () => ({
  prisma: {
    profileMemory: {
      findMany: async () => [{ ...row }],
      update: async ({ data }: { data: { weight: number } }) => {
        row.weight = data.weight
        row.updatedAt = new Date()
      },
    },
  },
}))

const { decayMemories } = await import("@/lib/memory")

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(row, { weight: 1, lastSeenAt: new Date(START), updatedAt: new Date(START) })
})

it("does not decay within the grace week", async () => {
  vi.setSystemTime(START + 0.9 * WEEK)
  await decayMemories("u1")
  expect(row.weight).toBe(1)
})

it("does not compound when run several times on the same day", async () => {
  vi.setSystemTime(START + 3 * WEEK)
  for (let i = 0; i < 3; i++) await decayMemories("u1")
  expect(row.weight).toBeCloseTo(0.85 ** 2)
})

it("reaches the same weight whether decay runs weekly or once", async () => {
  for (const week of [2, 3, 4]) {
    vi.setSystemTime(START + week * WEEK)
    await decayMemories("u1")
  }
  expect(row.weight).toBeCloseTo(0.85 ** 3)
})
