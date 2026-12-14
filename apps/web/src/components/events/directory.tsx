"use client";
import Link from "next/link";
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef } from "@tanstack/react-table";
import { labels, type Summary } from "@/lib/events/model";
const columns: ColumnDef<Summary>[] = [
  {
    header: "Wedding",
    accessorKey: "title",
    cell: ({ row: { original: w } }) => (
      <Link className="wedding-link" href={"/events/" + w.id} prefetch={false}>
        <strong>{w.title}</strong>
        <small>{w.coupleNames.join(" & ")}</small>
      </Link>
    ),
  },
  {
    header: "Date & time",
    accessorKey: "startsAt",
    cell: ({ row: { original: w } }) => (
      <time dateTime={w.startsAt}>
        {new Date(w.startsAt).toLocaleDateString("en-GB", {
          dateStyle: "medium",
          timeZone: w.timezone,
        })}
        <small>
          {new Date(w.startsAt).toLocaleTimeString("en-GB", {
            timeStyle: "short",
            timeZone: w.timezone,
          })}{" "}
          · {w.timezone.replaceAll("_", " ")}
        </small>
      </time>
    ),
  },
  {
    header: "Venue",
    accessorKey: "venue",
    cell: ({ row }) => row.original.venue || "To be confirmed",
  },
  {
    header: "Status",
    accessorKey: "status",
    cell: ({ row }) => (
      <span className="wedding-status" data-status={row.original.status}>
        {labels[row.original.status]}
      </span>
    ),
  },
];
export function WeddingTable({ items }: { items: Summary[] }) {
  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualFiltering: true,
  });
  return (
    <table aria-label="Wedding events">
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => (
              <th scope="col" key={header.id}>
                {flexRender(header.column.columnDef.header, header.getContext())}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getVisibleCells().map((cell) => (
              <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
