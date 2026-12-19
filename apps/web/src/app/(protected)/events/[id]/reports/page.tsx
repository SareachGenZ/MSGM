import { notFound } from "next/navigation";
import { z } from "zod";
import { requireServerSession } from "@/lib/auth/bff-session";
import { Reports } from "@/components/reports/reports";
import "./reports.css";

export default async function ReportsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireServerSession("/events/" + id + "/reports");
  return <Reports id={id.toLowerCase()} />;
}
