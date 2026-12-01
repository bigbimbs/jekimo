import type { ChannelSecret, NotificationPayload } from "@jekimo/storage-postgres";
import { describe, expect, it } from "vitest";
import { notificationHeadline, notificationUrl, webhookBody } from "../src/notification-format.js";

const PUBLIC_URL = "https://jekimo.example.test";
const ISSUE_ID = "0b6c2a8e-7f0e-4c4b-9a55-0d1f2e3a4b5c";
const MONITOR_ID = "5a1d9e3f-2b7c-4d8e-9f0a-1b2c3d4e5f60";
const CHAT = { destination: "https://chat.example.test/hooks/synthetic" };
const project = { projectId: "billing", projectName: "Billing API" };

function body(kind: Parameters<typeof webhookBody>[0], payload: NotificationPayload, secret: ChannelSecret = CHAT) {
  const url = notificationUrl(payload, PUBLIC_URL);
  return JSON.parse(webhookBody(kind, secret, url ? { ...payload, url } : payload, "delivery-id"));
}
const visible = (value: string) => value.replaceAll("\u200b", "");

const cases: [string, NotificationPayload, string][] = [
  [
    "new issue",
    {
      ...project,
      subject: "New issue",
      text: "TypeError: Cannot read properties of undefined",
      issueId: ISSUE_ID,
      trigger: "new_issue",
      severity: "error",
      environments: ["production"],
    },
    `New issue in Billing API (production, error)\nTypeError: Cannot read properties of undefined\n${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`,
  ],
  [
    "regression",
    {
      ...project,
      subject: "Issue occurred again",
      text: "RangeError: Invalid time value",
      issueId: ISSUE_ID,
      trigger: "regression",
      severity: "fatal",
      environments: ["production", "staging"],
    },
    `Issue occurred again in Billing API (production, staging, fatal)\nRangeError: Invalid time value\n${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`,
  ],
  [
    "slow query",
    {
      ...project,
      subject: "Slow database query",
      text: "invoices.list took 512.5 ms (threshold: 500 ms).",
      eventId: "event-1",
      trigger: "slow_query",
      environment: "production",
    },
    `Slow database query in Billing API (production)\ninvoices.list took 512.5 ms (threshold: 500 ms).\n${PUBLIC_URL}/projects/billing/database`,
  ],
  [
    "cron failure",
    {
      ...project,
      subject: "Cron monitor needs attention",
      text: "Nightly backup\nThe scheduled start was missed.",
      monitorId: MONITOR_ID,
    },
    `Cron monitor needs attention in Billing API\nNightly backup\nThe scheduled start was missed.\n${PUBLIC_URL}/projects/billing/cron`,
  ],
  [
    "cron recovery",
    {
      ...project,
      subject: "Cron monitor recovered",
      text: "Nightly backup\nThe job is completing successfully again.",
      monitorId: MONITOR_ID,
    },
    `Cron monitor recovered in Billing API\nNightly backup\nThe job is completing successfully again.\n${PUBLIC_URL}/projects/billing/cron`,
  ],
  [
    "test",
    { ...project, subject: "Jekimo test notification", text: "Your project notification channel is connected." },
    "Jekimo test notification in Billing API\nYour project notification channel is connected.",
  ],
];

describe("Slack-compatible chat messages", () => {
  it.each(cases)("puts the whole %s alert in text", (_name, payload, text) => {
    const message = body("slack_compatible", payload);
    expect(message).toEqual({ text, username: "Jekimo" });
  });

  it("uses the connection's display name and icon", () => {
    expect(
      body("slack_compatible", cases[0]![1], {
        ...CHAT,
        username: "Jekimo staging",
        iconUrl: "https://cdn.example.test/jekimo.png",
      }),
    ).toMatchObject({ username: "Jekimo staging", icon_url: "https://cdn.example.test/jekimo.png" });
  });

  it("keeps the message readable without a public URL or project details", () => {
    expect(webhookBody("slack_compatible", CHAT, { subject: "New issue", text: "Synthetic failure" }, "id")).toBe(
      JSON.stringify({ text: "New issue\nSynthetic failure", username: "Jekimo" }),
    );
  });

  it("stops project data from mentioning people or forming links, without changing what is shown", () => {
    const title = "@channel <!here> <@U123> [Sign in](https://phish.example.test) ![x](https://img.example.test/a.png)";
    const { text } = body("slack_compatible", {
      ...cases[0]![1],
      projectName: "Ops @all",
      environments: ["@here"],
      text: title,
    });
    for (const unsafe of ["@channel", "@all", "@here", "<!here>", "<@U123>", "](https://"])
      expect(text).not.toContain(unsafe);
    expect(visible(text)).toBe(
      `New issue in Ops @all (@here, error)\n${title}\n${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`,
    );
  });

  it("summarizes many environments and bounds the text", () => {
    const { text } = body("slack_compatible", {
      ...cases[0]![1],
      environments: ["development", "preview", "production", "qa", "staging"],
      text: "x".repeat(10_000),
    });
    expect(text.startsWith("New issue in Billing API (development, preview, production +2, error)\n")).toBe(true);
    expect(text.endsWith(`\n${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`)).toBe(true);
    expect(text.length).toBeLessThan(4200);
  });
});

describe("other connection types", () => {
  it.each(cases)("adds the %s alert's project, environment and severity to Slack", (_name, payload, text) => {
    const message = body("slack", payload);
    expect(message.text).toBe(text.split("\n")[0]);
    expect(message.blocks[0].text).toMatchObject({ type: "plain_text" });
    expect(message.blocks[0].text.text).toContain(payload.text);
  });

  it("escapes Slack control characters in the notification text", () => {
    expect(body("slack", { ...cases[0]![1], projectName: "R&D <!channel>" }).text).toBe(
      "New issue in R&amp;D &lt;!channel&gt; (production, error)",
    );
  });

  it("adds the project name, environments, severity and link to generic webhook JSON", () => {
    expect(body("webhook", cases[0]![1])).toEqual({
      id: "delivery-id",
      subject: "New issue",
      text: `TypeError: Cannot read properties of undefined\n\n${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`,
      issueId: ISSUE_ID,
      projectId: "billing",
      projectName: "Billing API",
      trigger: "new_issue",
      severity: "error",
      environments: ["production"],
      url: `${PUBLIC_URL}/projects/billing/issues/${ISSUE_ID}`,
    });
    expect(body("webhook", cases[2]![1])).toMatchObject({ environment: "production", trigger: "slow_query" });
  });

  it("keeps headlines on one line for email subjects", () => {
    expect(notificationHeadline({ ...cases[0]![1], projectName: "Billing\r\nBcc: other@example.test" })).toBe(
      "New issue in Billing Bcc: other@example.test (production, error)",
    );
  });
});
