import type { NotificationPayload } from "@jekimo/storage-postgres";

export interface OutgoingNotification extends NotificationPayload {
  /** Dashboard link, present when the worker has a public URL. */
  url?: string;
}
