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

/** Message sent between participants over LiveKit reliable data (topic "vaanisetu"). */
export type MessageSource = "speech" | "sign" | "text";

export type ChatMessage = {
  type: "message";
  id: string;
  sender_name: string;
  source: MessageSource;
  original_text: string;
  source_language_code: string;
  confidence?: number;
  ts: string;
};

/** One line in the local, in-memory transcript. */
export type TranscriptEntry = {
  id: string;
  speaker: string;
  is_local: boolean;
  source: MessageSource;
  original_text: string;
  source_language_code: string;
  english_text?: string;
  confidence?: number;
  ts: string;
  /** Receiver-side translation into the receiver's output language. */
  translation_status?: "pending" | "success" | "not_needed" | "failed" | "unsupported" | "not_configured";
  translated_text?: string;
  display_language?: string;
  translation_message?: string;
};

export type AiStatus = "idle" | "processing" | "uncertain" | "unavailable" | "done";

export type OutputMode = "captions" | "audio" | "both";
export type CaptionSize = "S" | "M" | "L" | "XL";

export type Preferences = {
  display_name: string;
  input_methods: MessageSource[];
  output_mode: OutputMode;
  output_language: string;
  input_language: string;
  speech_rate: number;
  caption_size: CaptionSize;
  high_contrast: boolean;
  auto_send_signs: boolean;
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
