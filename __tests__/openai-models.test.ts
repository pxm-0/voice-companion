import { beforeEach, describe, expect, it, vi } from "vitest"

const mockFetch = vi.fn()
const user = { voicePreference: "marin" }
vi.stubGlobal("fetch", mockFetch)
vi.stubEnv("OPENAI_API_KEY", "test-key")
vi.stubEnv("OPENAI_SUMMARY_MODEL", "")
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async () => user } },
}))

const { extractSignal } = await import("@/lib/extractor")
const { generateSessionSummary } = await import("@/lib/session-summary")
const { generateWeeklySummary } = await import("@/lib/daily-summary")
const { POST } = await import("@/app/api/realtime/route")

const textCalls = {
  extractor: () => extractSignal("I always feel drained after long meetings"),
  sessionSummary: () =>
    generateSessionSummary({
      startedAt: "2026-04-07T10:00:00Z",
      endedAt: "2026-04-07T10:30:00Z",
      mode: "reflect",
      inputType: "voice",
      turns: [{ role: "user", text: "Long day." }],
      existingProfileSummary: null,
      existingMemories: [],
    }),
  weeklySummary: () =>
    generateWeeklySummary([
      {
        id: "s1",
        startedAt: "2026-04-07T10:00:00Z",
        endedAt: "2026-04-07T10:30:00Z",
        entryDate: "2026-04-07T00:00:00Z",
        inputType: "voice",
        mode: "reflect",
        status: "COMPLETED",
        turnCount: 1,
        transcriptRetained: true,
        artifact: {
          title: "T",
          summary: "S",
          mood: "M",
          themes: ["work"],
          rapidLogBullets: [],
          patternSummary: null,
        },
        tasks: [],
        processingError: null,
      },
    ]),
}

describe("OpenAI request config", () => {
  beforeEach(() => mockFetch.mockReset())

  // Sampling fields plus reasoning can return HTTP 400, and gpt-6-luna reasons by default.
  it.each(Object.entries(textCalls))("%s disables reasoning and sends no temperature", async (_name, call) => {
    mockFetch.mockResolvedValueOnce({ ok: false, text: async () => "stop here" })
    await Promise.resolve(call()).catch(() => null)

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(body.model).toBe("gpt-6-luna")
    expect(body.reasoning_effort).toBe("none")
    expect(body).not.toHaveProperty("temperature")
  })

  it("starts voice sessions on the current realtime model with low reasoning", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, text: async () => "v=0" })
    const res = await POST(
      new Request("http://localhost/api/realtime", { method: "POST", body: JSON.stringify({ sdp: "v=0" }) }),
    )

    expect(res.status).toBe(200)
    const session = JSON.parse(mockFetch.mock.calls[0][1].body.get("session"))
    expect(session).toMatchObject({ model: "gpt-realtime-2.1-mini", reasoning: { effort: "low" } })
  })

  it.each([
    ["juniper", "marin"],
    ["sage", "sage"],
  ])("with saved voice %s, starts the session with %s", async (saved, used) => {
    user.voicePreference = saved
    mockFetch.mockResolvedValueOnce({ ok: true, text: async () => "v=0" })
    await POST(
      new Request("http://localhost/api/realtime", { method: "POST", body: JSON.stringify({ sdp: "v=0" }) }),
    )

    const session = JSON.parse(mockFetch.mock.calls[0][1].body.get("session"))
    expect(session.audio.output.voice).toBe(used)
  })
})
