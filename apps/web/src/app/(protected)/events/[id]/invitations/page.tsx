import { notFound } from "next/navigation";
import { z } from "zod";
import { requireServerSession } from "@/lib/auth/bff-session";
import { Invitations } from "@/components/communications/invitations";
import "@/components/communications/communications.css";

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireServerSession("/events/" + id + "/invitations");
  return <Invitations id={id.toLowerCase()} />;
}
