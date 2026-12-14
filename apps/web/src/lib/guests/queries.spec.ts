import { isCancelledError } from "@tanstack/react-query";
import { clearEventQueries, eventKey, makeEventClient } from "@/lib/events/queries";
import { buildGuestFilterQueryString, defaultGuestFilterState, guestFormSchema } from "./model";
import { guestDetailQuery, guestListQuery } from "./queries";

const scopeA = { partition: "session-A", eventId: "10000000-0000-4000-8000-000000000001" };
const scopeB = { partition: "session-A", eventId: "20000000-0000-4000-8000-000000000002" };
const guestId = "30000000-0000-4000-8000-000000000003";

const originalFetch = global.fetch;
const onSessionChanged = jest.fn();
const client = makeEventClient(onSessionChanged);

afterEach(() => {
  clearEventQueries(client);
  onSessionChanged.mockReset();
  global.fetch = originalFetch;
});

describe("Guest model and AT-22 query isolation", () => {
  it("validates guest form inputs and builds allowlist query strings", () => {
    const valid = guestFormSchema.safeParse({
      name: "Sokha Chanthou",
      phone: "+855 12 345 678",
      email: "sokha@example.test",
      address: "Phnom Penh",
      relationship: "Friend",
      categoryId: "",
      companionCount: 2,
      expectedAttendanceStatus: "ACCEPTED",
      actualAttendanceStatus: "UNKNOWN",
      actualAttendanceCount: "",
      notes: "",
    });
    expect(valid.success).toBe(true);

    expect(
      guestFormSchema.safeParse({
        name: "   ",
        phone: "",
        email: "",
        address: "",
        relationship: "",
        categoryId: "",
        companionCount: 0,
        expectedAttendanceStatus: "PENDING",
        actualAttendanceStatus: "UNKNOWN",
        actualAttendanceCount: "",
        notes: "",
      }).success,
    ).toBe(false);

    expect(
      buildGuestFilterQueryString({
        ...defaultGuestFilterState,
        q: "  Sokha ",
        expectedAttendanceStatus: "ACCEPTED",
        includeArchived: true,
        sort: "name_asc",
      }),
    ).toBe("q=Sokha&expectedAttendanceStatus=ACCEPTED&includeArchived=true&sort=name_asc");
  });

  it("cancels pending Event A guest fetches on context switch and rejects mismatched event responses", async () => {
    const deferred = Promise.withResolvers<Response>();
    let abortSignal: AbortSignal | null | undefined;

    global.fetch = jest.fn(async (url, init) => {
      if (String(url).includes(scopeA.eventId)) {
        abortSignal = init?.signal;
        return deferred.promise;
      }
      return Response.json({
        data: [{ id: guestId, eventId: scopeB.eventId, name: "Event B Guest" }],
        meta: { nextCursor: null },
      });
    });

    const pendingA = client
      .fetchQuery(guestListQuery(scopeA, defaultGuestFilterState))
      .catch((e) => e);
    clearEventQueries(client);
    expect(abortSignal?.aborted).toBe(true);

    const resB = await client.fetchQuery(guestListQuery(scopeB, defaultGuestFilterState));
    deferred.resolve(
      Response.json({
        data: [{ id: guestId, eventId: scopeA.eventId, name: "Event A Guest" }],
        meta: { nextCursor: null },
      }),
    );

    expect(isCancelledError(await pendingA)).toBe(true);
    expect(resB.data[0]?.name).toBe("Event B Guest");
    expect(
      client.getQueryData(eventKey(scopeA, "guests", { qs: "sort=createdAt_desc" })),
    ).toBeUndefined();

    // Reject guest detail belonging to another event
    global.fetch = async () =>
      Response.json({ data: { id: guestId, eventId: scopeB.eventId, name: "Wrong Event" } });
    await expect(client.fetchQuery(guestDetailQuery(scopeA, guestId))).rejects.toMatchObject({
      status: 404,
    });
  });
});
