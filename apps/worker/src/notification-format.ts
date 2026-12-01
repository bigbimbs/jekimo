import type { ChannelSecret, NotificationKind, NotificationPayload } from "@jekimo/storage-postgres";
import {
  CHAT_DEFAULT_USERNAME,
  CHAT_TEXT_LIMIT,
  HEADLINE_ENVIRONMENT_LIMIT,
  SLACK_SECTION_TEXT_LIMIT,
} from "./constants/notifications.js";
import type { OutgoingNotification } from "./types/notifications.js";

export function notificationUrl(payload: NotificationPayload, publicUrl: string | null): string | undefined {
  if (!publicUrl || !payload.projectId) return undefined;
  const project = `${publicUrl}/projects/${encodeURIComponent(payload.projectId)}`;
  if (payload.issueId) return `${project}/issues/${encodeURIComponent(payload.issueId)}`;
  if (payload.monitorId) return `${project}/cron`;
  if (payload.trigger === "slow_query") return `${project}/database`;
  return undefined;
}

function environmentLabel(payload: NotificationPayload): string | undefined {
  const environments = payload.environment ? [payload.environment] : (payload.environments ?? []);
  if (!environments.length) return undefined;
  const shown = environments.slice(0, HEADLINE_ENVIRONMENT_LIMIT).join(", ");
  const hidden = environments.length - HEADLINE_ENVIRONMENT_LIMIT;
  return hidden > 0 ? `${shown} +${hidden}` : shown;
}

/** One line, for example "New issue in Billing API (production, error)". */
export function notificationHeadline(payload: NotificationPayload): string {
  const details = [environmentLabel(payload), payload.severity].filter(Boolean);
  let headline = payload.subject;
  if (payload.projectName) headline += ` in ${payload.projectName}`;
  if (details.length) headline += ` (${details.join(", ")})`;
  return headline.replace(/\p{Cc}+/gu, " ");
}

export function notificationText(message: OutgoingNotification): string {
  return message.url ? `${message.text}\n\n${message.url}` : message.text;
}

// Slack decodes only these three entities, and escaping them stops project data
// from forming <!channel> commands or <url|label> links in the notification text.
function slackEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Slack-compatible tools render `text` as Markdown and differ in escaping rules. A
// zero-width space after these characters stops issue titles and environment names
// from mentioning @channel/@all, sending <!here> commands, or forming [label](url) links.
function inert(value: string): string {
  return value.replace(/[@<\]]/g, "$&\u200b");
}

function chatText(message: OutgoingNotification): string {
  const text = inert(`${notificationHeadline(message)}\n${message.text}`.slice(0, CHAT_TEXT_LIMIT));
  return message.url ? `${text}\n${message.url}` : text;
}

export function webhookBody(
  kind: NotificationKind,
  secret: ChannelSecret,
  message: OutgoingNotification,
  id: string,
): string {
  if (kind === "slack") {
    const headline = notificationHeadline(message);
    return JSON.stringify({
      text: slackEscape(headline),
      blocks: [
        {
          type: "section",
          text: {
            type: "plain_text",
            text: `${headline}\n${notificationText(message)}`.slice(0, SLACK_SECTION_TEXT_LIMIT),
          },
        },
      ],
    });
  }
  if (kind === "slack_compatible")
    return JSON.stringify({
      text: chatText(message),
      username: secret.username ?? CHAT_DEFAULT_USERNAME,
      ...(secret.iconUrl && { icon_url: secret.iconUrl }),
    });
  return JSON.stringify({ id, ...message, text: notificationText(message) });
}
