import { useCallback, useEffect, useRef, useState } from "react"
import {
  initRealTime,
  stopRealTime,
  updateRealtimeGuidance,
  updateRealtimeMode,
  updateRealtimeSessionInstructions,
} from "./client"
import { setCurrentMode, setCurrentSessionId, flushExtractionBuffer } from "./handlers"
import type { CompanionMode } from "@/lib/session-types"
import type { ConversationState } from "@/lib/state"
import type { TurnGuidance } from "@/lib/turn"

export type TurnGuidanceEvent = {
  state: ConversationState
  guidance: TurnGuidance
}

type UseRealTimeOptions = {
  onTurnGuidance?: (event: TurnGuidanceEvent) => void
}

function buildInstructionFragment(
  style: TurnGuidance["responseStyle"],
  shouldAskQuestion: boolean,
): string {
  switch (style) {
    case "reflective":
      return "In this moment, respond gently and reflectively. Mirror what the user expressed without steering them. Do not ask questions. Keep your response short and warm."
    case "collaborative":
      return shouldAskQuestion
        ? "Think alongside the user. Stay curious and collaborative. You may ask one clarifying question if it genuinely helps."
        : "Think alongside the user. Stay collaborative and engaged. Keep your response concise."
    case "brief":
      return "The user is journaling. Acknowledge briefly and warmly, then let them continue. Do not ask questions."
  }
}

export function useRealTime(options?: UseRealTimeOptions) {
  const [connected, setConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const onTurnGuidanceRef = useRef(options?.onTurnGuidance)
  onTurnGuidanceRef.current = options?.onTurnGuidance
  const lastFragmentRef = useRef<string | null>(null)

  // Listen for behavior layer guidance events — Phase 3: activate behavior layer
  useEffect(() => {
    const onGuidance = (event: Event) => {
      const customEvent = event as CustomEvent<TurnGuidanceEvent>
      const { state, guidance } = customEvent.detail

      // Forward to external callback if provided
      onTurnGuidanceRef.current?.({ state, guidance })

      // Skip if guidance hasn't changed (avoid spamming session.update)
      const fragment = buildInstructionFragment(guidance.responseStyle, guidance.shouldAskQuestion)
      if (fragment === lastFragmentRef.current) return
      lastFragmentRef.current = fragment

      updateRealtimeGuidance(fragment)
    }

    window.addEventListener("turn:guidance", onGuidance)
    return () => window.removeEventListener("turn:guidance", onGuidance)
  }, [])

  // Live memory extraction: fire-and-forget every 5 user turns
  useEffect(() => {
    const onExtractionTick = (event: Event) => {
      const customEvent = event as CustomEvent<{ turns: string[]; sessionId: string | null }>
      const { turns, sessionId: tickSessionId } = customEvent.detail

      fetch("/api/memory/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turns, sessionId: tickSessionId }),
      }).catch(() => {
        // Non-blocking — extraction failures never surface to the user
      })
    }

    window.addEventListener("extraction:tick", onExtractionTick)
    return () => window.removeEventListener("extraction:tick", onExtractionTick)
  }, [])

  const connect = async (options?: { instructions?: string; mode?: CompanionMode }) => {
    if (connected || connecting) return

    setConnecting(true)
    setCurrentSessionId(null)
    lastFragmentRef.current = null

    try {
      // Pre-create the session to get a sessionId for attribution
      const startRes = await fetch("/api/sessions/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: options?.mode ?? "think_with_me" }),
      })

      if (startRes.ok) {
        const { sessionId: newSessionId } = (await startRes.json()) as { sessionId: string }
        setSessionId(newSessionId)
        sessionIdRef.current = newSessionId
        setCurrentSessionId(newSessionId)
      }

      await initRealTime(options)
      setConnected(true)
    } finally {
      setConnecting(false)
    }
  }

  const disconnect = () => {
    flushExtractionBuffer() // flush any buffered turns before disconnecting
    stopRealTime()
    setSessionId(null)
    sessionIdRef.current = null
    setConnected(false)
    setConnecting(false)
  }

  // Stable identity: callers use this in effect deps, and each call sends a session.update.
  const updateInstructions = useCallback(
    (instructions: string) => {
      if (!connected) return
      lastFragmentRef.current = null
      updateRealtimeSessionInstructions(instructions)
    },
    [connected],
  )

  const setMode = (mode: CompanionMode) => {
    setCurrentMode(mode)
    updateRealtimeMode(mode)
  }

  return {
    connected,
    connecting,
    sessionId,
    connect,
    disconnect,
    updateInstructions,
    setMode,
  }
}
