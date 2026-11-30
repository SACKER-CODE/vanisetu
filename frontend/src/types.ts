/** Shared types. Expanded in later phases. */

export type CapabilityState = "live" | "limited" | "not_configured" | "unavailable";

type BackendFlag = "live" | "not_configured";

export type BackendCapabilities = {
  livekit: BackendFlag;
  stt: BackendFlag;
  translate: BackendFlag;
  tts: BackendFlag;
  llm: BackendFlag;
};

export type HealthResponse = {
  ok: boolean;
  capabilities: BackendCapabilities;
};

export type AgentStatus =
  | "success"
  | "partial"
  | "low_confidence"
  | "failed"
  | "unsupported"
  | "cancelled"
  | "not_configured";

export type AgentResult<T> = {
  correlation_id: string;
  agent: "voice_command" | "sign_recognition" | "speech_recognition" | "translation" | "assistant";
  status: AgentStatus;
  result?: T;
  confidence?: number;
  error_message?: string;
  model_version?: string;
};
