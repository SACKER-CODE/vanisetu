/** Language list. `enabled` is confirmed against the Sarvam docs in Phase 2. */
export type Language = {
  code: string;
  name: string;
  nativeName: string;
  enabled: boolean;
  reason?: string;
};

export const LANGUAGES: Language[] = [
  { code: "en-IN", name: "English", nativeName: "English", enabled: true },
  { code: "hi-IN", name: "Hindi", nativeName: "हिन्दी", enabled: true },
  { code: "te-IN", name: "Telugu", nativeName: "తెలుగు", enabled: true },
  { code: "ta-IN", name: "Tamil", nativeName: "தமிழ்", enabled: true },
  { code: "kn-IN", name: "Kannada", nativeName: "ಕನ್ನಡ", enabled: true },
  { code: "bn-IN", name: "Bengali", nativeName: "বাংলা", enabled: true },
  { code: "mr-IN", name: "Marathi", nativeName: "मराठी", enabled: true },
];
