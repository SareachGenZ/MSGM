import { crc32 } from "node:zlib";
import type { summarize } from "./summary.js";

type Summary = Awaited<ReturnType<typeof summarize>>;
export const mediaTypes = {
  CSV: "text/csv; charset=utf-8",
  PDF: "application/pdf",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export type Format = keyof typeof mediaTypes;

export function renderExport(report: Summary, format: Format, generatedAt: Date) {
  const filters = { ...report.filters, offset: undefined, limit: undefined };
  if (report.nextOffset !== null || report.filters.offset !== 0)
    throw new Error("Incomplete snapshot");
  const meta = [
    ["Wedding gift summary", report.eventId],
    ["Generated UTC", generatedAt.toISOString()],
    ["Timezone", report.timezone],
    ["Filters", JSON.stringify(filters)],
    ["Verified records", String(report.verifiedCount)],
    ["Reconciled at", report.reconciliation.snapshotAt],
  ];
  const columns = [
    "Group",
    "Status",
    "Type",
    "Currency",
    "Count",
    "Verified cash",
    "Estimate",
    "Unknown estimates",
  ];
  const rows = report.rows.map((r) => [
    r.dimension ?? "Unassigned",
    r.status,
    r.type,
    r.currency ?? "",
    String(r.count),
    r.verifiedAmount ?? "",
    r.estimateAmount ?? "",
    String(r.unknownEstimates),
  ]);
  if (format === "PDF") return pdf(meta, columns, rows);
  const all = [...meta, columns, ...rows];
  if (format === "XLSX") return workbook(all, meta.length);
  const quote = (value: string) => {
    const safe = /^\s*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return Buffer.from("\uFEFF" + all.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n");
}

// One text-only worksheet. Inline strings preserve decimals and cannot execute as formulas.
function workbook(rows: string[][], heading: number) {
  const xml = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const ns = "http://schemas.openxmlformats.org";
  const rel = ns + "/officeDocument/2006/relationships";
  const sheet = ns + "/spreadsheetml/2006/main";
  const types = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const relationships = (type: string, target: string) =>
    `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  const data = rows
    .map(
      (row, i) =>
        `<row r="${i + 1}">` +
        row
          .map(
            (value, j) =>
              `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`,
          )
          .join("") +
        "</row>",
    )
    .join("");
  return zip({
    "[Content_Types].xml": `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/></Types>`,
    "_rels/.rels": relationships("officeDocument", "xl/workbook.xml"),
    "xl/workbook.xml": `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Gift summary" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relationships("worksheet", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${heading + 1}" topLeftCell="A${heading + 2}" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="42" customWidth="1"/><col min="3" max="8" width="21" customWidth="1"/></cols><sheetData>${data}</sheetData></worksheet>`,
  });
}

// Small, uncompressed ZIP container with fixed ASCII part names.
function zip(parts: Record<string, string>) {
  const files: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [name, xml] of Object.entries(parts)) {
    const path = Buffer.from(name),
      body = Buffer.from(xml);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc32(body), 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(body.length, 22);
    header.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    files.push(header, path, body);
    directory.push(entry, path);
    offset += header.length + path.length + body.length;
  }
  const index = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, index, end]);
}

// Landscape A4. Use ASCII escapes for non-Latin filter literals in the built-in PDF font.
function pdf(meta: string[][], columns: string[], rows: string[][]) {
  const ascii = (s: string) =>
    s.replace(/[^ -~]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  const text = (x: number, y: number, s: string, size = 9, bold = false) =>
    `BT /F${bold ? 2 : 1} ${size} Tf ${x} ${y} Td (${s.replace(/[()\\]/g, "\\$&")}) Tj ET\n`;
  const widths = [38, 21, 11, 10, 8, 18, 16, 18];
  const line = (row: string[]) => row.map((v, i) => v.padEnd(widths[i] ?? 0)).join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>",
  ];
  const pages: string[] = [];
  const info = meta.flatMap((pair) => ascii(pair.join("   ")).match(/.{1,138}/g) ?? []);
  const capacity = Math.floor((480 - info.length * 12) / 14);
  if (capacity < 1) throw new Error("Report metadata too long");
  const count = Math.max(1, Math.ceil(rows.length / capacity));
  for (let page = 0; page < count; page++) {
    let content =
      text(34, 551, "Wedding gift summary", 18, true) +
      text(700, 551, `Page ${page + 1} of ${count}`);
    let y = 528;
    for (const value of info) {
      content += text(34, y, value);
      y -= 12;
    }
    y -= 8;
    content +=
      "0.9 0.94 0.96 rg 30 " + (y - 5) + " 782 18 re f 0 g\n" + text(34, y, line(columns), 9, true);
    for (const row of rows.slice(page * capacity, (page + 1) * capacity)) {
      y -= 14;
      content += text(34, y, line(row));
    }
    if (!rows.length) content += text(34, y - 20, "No matching gift records.");
    content += text(
      34,
      22,
      "Verified cash excludes estimates. Amounts are in the currency shown on each row.",
      8,
    );
    const id = objects.length + 1;
    pages.push(id + " 0 R");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    );
  }
  objects[1] = `<< /Type /Pages /Count ${count} /Kids [${pages.join(" ")}] >>`;
  let doc = "%PDF-1.4\n",
    xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((body, i) => {
    xref += String(doc.length).padStart(10, "0") + " 00000 n \n";
    doc += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  return Buffer.from(
    doc +
      xref +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${doc.length}\n%%EOF\n`,
  );
}
