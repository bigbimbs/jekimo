import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppendEvent, EventStore } from "../src/index.js";
import { PostgresEventStore } from "../src/index.js";
import { MemoryEventStore } from "../src/memory/index.js";
import { createTestDatabase, hasDatabase, type TestDatabase } from "../src/testing.js";

const from = new Date("2026-11-20T10:00:00Z");
const to = new Date("2026-11-20T12:00:00Z");
const ID = (n: number) => `01JBQ4Z3H8X9T2K7M5N6P8R${String(n).padStart(3, "0")}`;
const SPAN = { fingerprint: "jekimo.span:1111111111111111", context: { span_type: "span", span_duration_ms: "12" } };
const QUERY = {
  database: { name: "invoices.list", system: "postgresql", operation: "select", status: "ok", duration_ms: 40 },
} as const;

function record(
  project: string,
  n: number,
  receivedAt: string,
  overrides: Partial<AppendEvent["event"]> = {},
): AppendEvent {
  return {
    receivedAt: new Date(receivedAt),
    keyId: "synthetic",
    event: {
      schema_version: 1,
      event_id: ID(n),
      project_id: project,
      timestamp: receivedAt,
      kind: "event",
      severity: "info",
      message: `synthetic record ${n}`,
      fingerprint: `fp-${n}`,
      ...overrides,
    },
  };
}

for (const backend of ["memory", "postgres"] as const)
  describe.skipIf(backend === "postgres" && !hasDatabase)(`activity and span filters ${backend}`, () => {
    let db: TestDatabase | undefined;
    let store: EventStore;
    beforeAll(async () => {
      if (backend === "postgres") {
        db = await createTestDatabase();
        store = new PostgresEventStore(db.pool);
      } else store = new MemoryEventStore();
      await store.appendEvents("act_one", [
        record("act_one", 1, "2026-11-20T10:05:00Z", { kind: "exception", severity: "error" }),
        record("act_one", 2, "2026-11-20T10:10:00Z", { kind: "log", severity: "warning" }),
        record("act_one", 3, "2026-11-20T10:15:00Z"),
        record("act_one", 4, "2026-11-20T10:20:00Z", SPAN),
        record("act_one", 5, "2026-11-20T11:20:00Z", SPAN),
        record("act_one", 6, "2026-11-20T10:30:00Z", QUERY),
        record("act_one", 7, "2026-11-20T11:30:00Z", { ...QUERY, ...SPAN }),
        record("act_one", 8, "2026-11-20T09:59:59Z", SPAN),
      ]);
      await store.appendEvents("act_two", [
        record("act_two", 21, "2026-11-20T10:05:00Z", SPAN),
        record("act_two", 22, "2026-11-20T10:06:00Z", QUERY),
        record("act_two", 23, "2026-11-20T10:07:00Z"),
      ]);
    });
    afterAll(async () => {
      await db?.close();
    });

    it("counts spans and database measurements apart from exceptions, logs, and custom events", async () => {
      const hour = new Date("2026-11-20T10:00:00Z");
      expect(await store.summarizeActivity("act_one", from, to)).toEqual({
        activity: [
          { hour, kind: "event", severity: "info", count: 1 },
          { hour, kind: "exception", severity: "error", count: 1 },
          { hour, kind: "log", severity: "warning", count: 1 },
        ],
        spans: 2,
        databaseCalls: 2,
      });
      expect(await store.summarizeActivity("act_two", from, to)).toEqual({
        activity: [{ hour, kind: "event", severity: "info", count: 1 }],
        spans: 1,
        databaseCalls: 1,
      });
      expect(await store.summarizeActivity("act_missing", from, to)).toEqual({
        activity: [],
        spans: 0,
        databaseCalls: 0,
      });
    });

    it("filters spans in or out, alone or with the other filters", async () => {
      const ids = async (project: string, filters: { spans?: boolean; database?: boolean; kinds?: ["event"] }) =>
        (await store.queryEvents(project, { from, to, limit: 50, ...filters })).events.map((e) => e.event.event_id);
      expect(await ids("act_one", { kinds: ["event"], database: false, spans: false })).toEqual([ID(3)]);
      expect(await ids("act_one", { spans: false })).toEqual([6, 3, 2, 1].map(ID));
      expect(await ids("act_one", { spans: true })).toEqual([7, 5, 4].map(ID));
      expect(await ids("act_one", { spans: true, database: false })).toEqual([5, 4].map(ID));
      expect(await ids("act_one", {})).toHaveLength(7);
      expect(await ids("act_two", { spans: true })).toEqual([ID(21)]);
      expect(await ids("act_missing", { spans: true })).toEqual([]);
    });

    it("keeps the span filter across cursor pages", async () => {
      const query = { from, to, limit: 1, spans: true, database: false };
      const first = await store.queryEvents("act_one", query);
      expect(first.events.map((e) => e.event.event_id)).toEqual([ID(5)]);
      const next = await store.queryEvents("act_one", { ...query, cursor: first.nextCursor! });
      expect(next.events.map((e) => e.event.event_id)).toEqual([ID(4)]);
      expect(next.nextCursor).toBeUndefined();
    });
  });
