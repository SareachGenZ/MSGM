import { digest, newReference, qrRows } from "./reference.js";

it("matches the Python qrcode version 3-L byte-mode matrix for mask 4", () => {
  const rows = qrRows("a".repeat(43));
  expect(rows).toHaveLength(29);
  expect(rows.every((row) => /^[01]{29}$/.test(row))).toBe(true);
  expect(digest(rows.join(""))).toBe(
    "9a2df81a90b8ca9e3cee49c91a0499c8ca75a6f8e2a5f7a9b4edfb3fb0c0a7be",
  );
});
it("only encodes fixed length opaque references", () => {
  const a = newReference();
  expect(Buffer.from(a, "base64url")).toHaveLength(32);
  expect(a).not.toEqual(newReference());
  expect(() => qrRows(a + "x")).toThrow();
  expect(() => qrRows("https://example.test")).toThrow();
});
