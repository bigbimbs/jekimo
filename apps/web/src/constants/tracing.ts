export { SPAN_FINGERPRINT_PREFIX } from "@jekimo/event-schema/constants";

export const TRACE_ID_PATTERN = /^(?!0{32}$)[0-9a-f]{32}$/;
export const SPAN_ID_PATTERN = /^(?!0{16}$)[0-9a-f]{16}$/;
export const MAX_SPAN_DURATION_MS = 604800000;
