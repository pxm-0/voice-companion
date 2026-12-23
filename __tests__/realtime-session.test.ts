import { beforeEach, expect, it, vi } from "vitest"
import type { TranscriptTurn } from "@/app/realtime/types"

const sent: Array<{ type: string; session: { type: string; instructions: string } }> = []
const channel = {
  readyState: "open",
  send: (payload: string) => sent.push(JSON.parse(payload)),
  close: () => {},
  onopen: null as null | (() => void),
  onmessage: null as null | ((event: { data: string }) => void),
}

vi.stubGlobal("window", new EventTarget())
vi.stubGlobal("document", {
  createElement: () => ({ style: {}, pause: () => {}, remove: () => {} }),
  body: { appendChild: () => {} },
})
vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } })
vi.stubGlobal("RTCSessionDescription", class {})
vi.stubGlobal(
  "RTCPeerConnection",
  class {
    signalingState = "have-local-offer"
    createDataChannel = () => channel
    createOffer = async () => ({ sdp: "v=0" })
    setLocalDescription = async () => {}
    setRemoteDescription = async () => {}
    close = () => {}
  },
)
vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ sdp: "v=0" }) }))

const client = await import("@/app/realtime/client")
const { setCurrentSessionId } = await import("@/app/realtime/handlers")

const receive = (event: Record<string, unknown>) => channel.onmessage?.({ data: JSON.stringify(event) })
const transcript = (item_id: string, text: string) =>
  receive({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript: text })

beforeEach(async () => {
  client.stopRealTime()
  sent.length = 0
  setCurrentSessionId("session-1")
  await client.initRealTime({ instructions: "You are Eli." })
  channel.onopen?.()
})

it("keeps the base instructions when guidance changes", () => {
  client.updateRealtimeGuidance("Respond gently.")
  expect(sent.at(-1)).toEqual({
    type: "session.update",
    session: { type: "realtime", instructions: "You are Eli.\n\nRespond gently." },
  })
})

it("drops old guidance when the base instructions change", () => {
  client.updateRealtimeGuidance("Respond gently.")
  client.updateRealtimeSessionInstructions("You are Eli, journaling.")
  expect(sent.at(-1)?.session.instructions).toBe("You are Eli, journaling.")
})

it("attributes extracted memories to the session that was started before connecting", () => {
  let sessionId: unknown
  window.addEventListener("extraction:tick", (e) => { sessionId = (e as CustomEvent).detail.sessionId }, { once: true })
  for (let i = 0; i < 5; i++) transcript(`item-${i}`, "a user turn")
  expect(sessionId).toBe("session-1")
})

it("keeps a late transcript before the reply and does not cut the reply off", () => {
  const turns = new Map<string, TranscriptTurn>()
  const record = (e: Event) => {
    const turn = (e as CustomEvent<TranscriptTurn>).detail
    turns.set(turn.id, turn)
  }
  window.addEventListener("transcript:update", record)
  window.addEventListener("transcript:final", record)
  sent.length = 0

  receive({ type: "input_audio_buffer.committed", item_id: "item-1" })
  receive({ type: "response.output_audio_transcript.delta", delta: "Hey, " })
  transcript("item-1", "hello there")
  receive({ type: "response.output_audio_transcript.delta", delta: "good to hear you." })
  receive({ type: "response.done" })

  expect([...turns.values()].map((t) => [t.role, t.text])).toEqual([
    ["user", "hello there"],
    ["assistant", "Hey, good to hear you."],
  ])
  expect(sent.some((event) => event.type === "response.cancel")).toBe(false)
})
