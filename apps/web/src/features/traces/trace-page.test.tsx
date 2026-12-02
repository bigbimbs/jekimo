import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Outlet } from "react-router";
import { expect, it, vi } from "vitest";
import { formatDateTime } from "../../lib/format";
import { fakeApi, project, renderApp } from "../../test/render";
import { TraceLink } from "./trace-link";
import { TracePage } from "./trace-page";

const traceId = "a".repeat(32);
const routes = [
  {
    path: "/",
    element: <Outlet context={{ project: project("one") }} />,
    children: [
      { path: "traces/:traceId", element: <TracePage /> },
      { path: "projects/:projectId/traces/:traceId", element: <TracePage /> },
    ],
  },
];
const record = {
  received_at: "2026-11-17T12:00:00Z",
  key_id: "synthetic",
  event: {
    schema_version: 1,
    event_id: "sample",
    timestamp: "2026-11-17T12:00:00Z",
    kind: "event",
    severity: "info",
    message: "invoices.list",
    context: { trace_id: traceId },
    database: { name: "invoices.list", system: "postgresql", operation: "select", duration_ms: 250, status: "ok" },
  },
};
it("shows correlated queries and paginates without changing the trace or window", async () => {
  const listEvents = vi
    .fn()
    .mockResolvedValueOnce({ events: [record], next_cursor: "next" })
    .mockResolvedValue({
      events: [
        {
          ...record,
          event: { ...record.event, event_id: "second", message: "invoice complete", kind: "log", database: undefined },
        },
      ],
    });
  renderApp(routes, { path: `/traces/${traceId}`, api: fakeApi({ listEvents }) });
  await screen.findByText("invoices.list");
  expect(screen.getByText("250 ms · Completed")).toBeInTheDocument();
  const first = listEvents.mock.calls[0]?.[1];
  expect(first).toMatchObject({ trace_id: traceId, limit: 100 });
  expect(first.kind).toBeUndefined();
  expect(first.database).toBeUndefined();
  await userEvent.setup().click(screen.getByRole("button", { name: "Load more records" }));
  await screen.findByText("invoice complete");
  expect(listEvents).toHaveBeenLastCalledWith("one", { ...first, cursor: "next" });
});
it("keeps a record link's centred window as a custom range until a preset is chosen", async () => {
  const from = "2026-11-16T12:00:00.000Z";
  const to = "2026-11-18T12:00:00.000Z";
  const listEvents = vi.fn().mockResolvedValue({ events: [record] });
  const { router } = renderApp(routes, {
    path: `/projects/one/traces/${traceId}?from=${from}&to=${to}`,
    api: fakeApi({ listEvents }),
  });
  await screen.findByText("invoices.list");
  const custom = `Custom range (${formatDateTime("en", from)} to ${formatDateTime("en", to)})`;
  expect(screen.getByLabelText("Time window")).toHaveDisplayValue(custom);
  expect(listEvents).toHaveBeenLastCalledWith("one", expect.objectContaining({ from, to }));

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Find trace" }));
  expect(new URLSearchParams(router.state.location.search).get("from")).toBe(from);
  expect(new URLSearchParams(router.state.location.search).get("to")).toBe(to);
  expect(screen.getByLabelText("Time window")).toHaveDisplayValue(custom);

  await user.selectOptions(screen.getByLabelText("Time window"), "Last 7 days");
  await user.click(screen.getByRole("button", { name: "Find trace" }));
  const search = new URLSearchParams(router.state.location.search);
  const searchedTo = Date.parse(search.get("to") ?? "");
  expect(searchedTo - Date.parse(search.get("from") ?? "")).toBe(7 * 86400000);
  expect(Date.now() - searchedTo).toBeLessThan(60000);
  expect(screen.getByLabelText("Time window")).toHaveDisplayValue("Last 7 days");
  expect(screen.queryByRole("option", { name: /Custom range/ })).not.toBeInTheDocument();
});
it.each([
  ["Last 24 hours", 24],
  ["Last 7 days", 168],
])("selects %s when the URL window matches it, and searches it from now when submitted", async (label, hours) => {
  const to = new Date(Date.now() - 3 * 86400000);
  const from = new Date(to.getTime() - hours * 3600000);
  const { router } = renderApp(routes, {
    path: `/projects/one/traces/${traceId}?from=${from.toISOString()}&to=${to.toISOString()}`,
    api: fakeApi({ listEvents: vi.fn().mockResolvedValue({ events: [record] }) }),
  });
  await screen.findByText("invoices.list");
  expect(screen.getByLabelText("Time window")).toHaveDisplayValue(label);
  expect(screen.queryByRole("option", { name: /Custom range/ })).not.toBeInTheDocument();

  await userEvent.setup().click(screen.getByRole("button", { name: "Find trace" }));
  const search = new URLSearchParams(router.state.location.search);
  const searchedTo = Date.parse(search.get("to") ?? "");
  expect(searchedTo - Date.parse(search.get("from") ?? "")).toBe(hours * 3600000);
  expect(Date.now() - searchedTo).toBeLessThan(60000);
});
it("selects the last 24 hours when the URL has no window", async () => {
  renderApp(routes, {
    path: `/traces/${traceId}`,
    api: fakeApi({ listEvents: vi.fn().mockResolvedValue({ events: [record] }) }),
  });
  await screen.findByText("invoices.list");
  expect(screen.getByLabelText("Time window")).toHaveDisplayValue("Last 24 hours");
});
it("labels timing spans apart from custom events", async () => {
  const span = {
    ...record,
    event: {
      ...record.event,
      event_id: "span",
      message: "GET /invoices/:id",
      fingerprint: "jekimo.span:1111111111111111",
      context: { trace_id: traceId, span_type: "span" },
      database: undefined,
    },
  };
  const custom = {
    ...record,
    event: {
      ...record.event,
      event_id: "custom",
      message: "invoice sent",
      fingerprint: "fp-sent",
      database: undefined,
    },
  };
  const listEvents = vi.fn().mockResolvedValue({ events: [span, custom, record] });
  renderApp(routes, { path: `/traces/${traceId}`, api: fakeApi({ listEvents }) });
  const records = await screen.findByRole("region", { name: "Trace records" });
  const [spanRecord, customRecord, queryRecord] = within(records)
    .getAllByRole("article")
    .map((article) => within(article));
  expect(spanRecord?.getByText("Request timing")).toBeInTheDocument();
  expect(customRecord?.getByText("Custom event")).toBeInTheDocument();
  expect(queryRecord?.getByText("Database call")).toBeInTheDocument();
  expect(within(records).getAllByText("Custom event")).toHaveLength(1);
});
it("does not query malformed trace IDs", () => {
  const api = fakeApi();
  renderApp(routes, { path: "/traces/not-a-trace", api });
  expect(api.listEvents).not.toHaveBeenCalled();
  expect(screen.getByText(/Enter a nonzero trace ID/)).toBeInTheDocument();
});
it("links older records with a receipt window and hides redacted IDs", () => {
  renderApp(
    <>
      <TraceLink projectId="one" traceId={traceId} receivedAt="2026-11-01T00:00:00Z" />
      <TraceLink projectId="one" traceId="[REDACTED]" receivedAt="2026-11-01T00:00:00Z" />
    </>,
  );
  const links = screen.getAllByRole("link", { name: "View request trace" });
  expect(links).toHaveLength(1);
  expect(links[0]?.getAttribute("href")).toContain("from=2026-10-31");
});
