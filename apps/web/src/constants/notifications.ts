export const CHANNEL_KINDS = ["email", "slack", "slack_compatible", "webhook"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** The API's rule for each webhook kind, so the browser can flag a wrong URL before saving. */
export const CHANNEL_URL_PATTERNS: Readonly<Record<Exclude<ChannelKind, "email">, string>> = {
  slack: "https://hooks\\.slack(-gov)?\\.com/services/.+",
  slack_compatible: "https://.+",
  webhook: "https://.+",
};
