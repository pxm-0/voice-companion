/** Voices the OpenAI Realtime API accepts. An unsupported voice makes the session fail to start. */
export const VOICES = [
  { value: "alloy", label: "Alloy — Warm and friendly" },
  { value: "echo", label: "Echo — Clear and balanced" },
  { value: "marin", label: "Marin — Bright and engaging" },
  { value: "sage", label: "Sage — Wise and grounded" },
  { value: "shimmer", label: "Shimmer — Energetic and uplifting" },
] as const

export type AllowedVoice = (typeof VOICES)[number]["value"]

export const DEFAULT_VOICE: AllowedVoice = "marin"

export function isAllowedVoice(value: unknown): value is AllowedVoice {
  return VOICES.some((voice) => voice.value === value)
}
