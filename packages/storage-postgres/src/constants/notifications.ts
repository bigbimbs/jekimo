export const NOTIFICATION_KINDS = ["email", "slack", "slack_compatible", "webhook"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
