import { createServer } from "node:http";

// Sprint 2 identity fixtures predate the Event database. Only their synthetic IDs exist here.
export async function startStaffStateFixture(ids, token) {
  const server = createServer((req, res) => {
    const id = ids.find((id) => req.url === "/internal/events/" + id + "/staff-state");
    if (!id || req.method !== "GET" || req.headers.authorization !== "Bearer " + token)
      return res.writeHead(404).end();
    res.end(JSON.stringify({ data: { id, status: "ACTIVE" } }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { origin: "http://127.0.0.1:" + server.address().port, close: () => server.close() };
}
