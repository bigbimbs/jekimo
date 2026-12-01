import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Outlet } from "react-router";
import { expect, it, vi } from "vitest";
import { formatDateTimeWithZone } from "../../lib/format";
import { fakeApi, project, renderApp } from "../../test/render";
import type { Api } from "../../types/api";
import type { CronRun } from "../../types/cron";
import { CronPage } from "./cron-page";

const monitor = {
  id: "monitor",
  name: "Nightly backup",
  expression: "0 2 * * *",
  timezone: "UTC",
  graceSeconds: 60,
  maxRuntimeSeconds: 300,
  failureThreshold: 1,
  recoveryThreshold: 1,
  channelId: null,
  enabled: true,
  health: "failing" as const,
  nextExpectedAt: "2026-11-16T02:00:00Z",
  lastSuccessAt: null,
  consecutiveFailures: 1,
  consecutiveSuccesses: 0,
  incidentOpen: true,
};
function renderCronPage(api: Api) {
  return renderApp(
    [
      {
        path: "/",
        element: <Outlet context={{ project: project("one") }} />,
        children: [{ index: true, element: <CronPage /> }],
      },
    ],
    { api },
  );
}
function run(id: string, status: CronRun["status"], startedAt: string | null, finishedAt: string | null): CronRun {
  return { id, status, startedAt, finishedAt, expectedAt: null, deadlineAt: null };
}
it("shows monitor health and readable run history", async () => {
  const api = fakeApi({
    listCronMonitors: vi.fn().mockResolvedValue([monitor]),
    listNotificationChannels: vi.fn().mockResolvedValue([]),
    listCronRuns: vi.fn().mockResolvedValue([
      {
        id: "run",
        status: "missed",
        startedAt: null,
        finishedAt: "2026-11-15T02:01:01Z",
        expectedAt: "2026-11-15T02:00:00Z",
        deadlineAt: null,
      },
    ]),
  });
  renderCronPage(api);
  await screen.findByText("Needs attention");
  await userEvent.setup().click(screen.getByRole("button", { name: "View runs and setup" }));
  await screen.findByText("Missed start");
  expect(api.listCronRuns).toHaveBeenCalledWith("one", "monitor");
});
it("shows sub-second durations in milliseconds and no duration without a start and finish", async () => {
  const api = fakeApi({
    listCronMonitors: vi.fn().mockResolvedValue([monitor]),
    listNotificationChannels: vi.fn().mockResolvedValue([]),
    listCronRuns: vi
      .fn()
      .mockResolvedValue([
        run("quick", "ok", "2026-11-15T02:00:05.000Z", "2026-11-15T02:00:05.042Z"),
        run("slow", "error", "2026-11-14T02:00:00.000Z", "2026-11-14T02:01:01.000Z"),
        run("running", "started", "2026-11-16T02:00:00.000Z", null),
        run("heartbeat", "ok", null, "2026-11-13T02:00:00.000Z"),
      ]),
  });
  renderCronPage(api);
  await userEvent.setup().click(await screen.findByRole("button", { name: "View runs and setup" }));
  await screen.findByText("Running");
  expect(screen.getAllByText(/^Duration:/).map((el) => el.textContent)).toEqual([
    "Duration: 42 ms",
    "Duration: 1 min 1 sec",
  ]);
});
it("shows the card and run history times in the monitor's time zone, with local time on hover", async () => {
  const api = fakeApi({
    listCronMonitors: vi.fn().mockResolvedValue([
      {
        ...monitor,
        timezone: "America/New_York",
        health: "healthy",
        nextExpectedAt: "2026-11-16T07:00:00Z",
        lastSuccessAt: "2026-11-15T07:00:05Z",
      },
    ]),
    listNotificationChannels: vi.fn().mockResolvedValue([]),
    listCronRuns: vi.fn().mockResolvedValue([run("ok", "ok", "2026-11-15T07:00:05Z", "2026-11-15T07:00:06Z")]),
  });
  renderCronPage(api);
  const next = await screen.findByText("Nov 16, 2026, 2:00:00 AM EST");
  expect(next).toHaveAttribute("datetime", "2026-11-16T07:00:00Z");
  expect(next).toHaveAttribute("title", `Your local time: ${formatDateTimeWithZone("en", "2026-11-16T07:00:00Z")}`);
  expect(screen.getByText("Nov 15, 2026, 2:00:05 AM EST")).toBeInTheDocument();

  await userEvent.setup().click(screen.getByRole("button", { name: "View runs and setup" }));
  await screen.findByText("Completed");
  expect(screen.getAllByText("Nov 15, 2026, 2:00:05 AM EST")).toHaveLength(2);
});
it("creates a monitor with schedule and thresholds", async () => {
  const api = fakeApi({
    listCronMonitors: vi.fn().mockResolvedValue([]),
    listNotificationChannels: vi.fn().mockResolvedValue([]),
    createCronMonitor: vi.fn().mockResolvedValue(monitor),
  });
  renderCronPage(api);
  const user = userEvent.setup();
  await screen.findByLabelText("Job name");
  await user.type(screen.getByLabelText("Job name"), "Nightly backup");
  await user.click(screen.getByRole("button", { name: "Add monitor" }));
  await screen.findByText("Monitor created.");
  expect(api.createCronMonitor).toHaveBeenCalledWith(
    "one",
    expect.objectContaining({ name: "Nightly backup", expression: "0 2 * * *", timezone: "UTC", channelId: null }),
  );
});
