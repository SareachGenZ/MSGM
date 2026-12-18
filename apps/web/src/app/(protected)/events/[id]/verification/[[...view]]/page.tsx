import { notFound } from "next/navigation";
import { z } from "zod";
import { requireServerSession } from "@/lib/auth/bff-session";
import { Verification } from "@/components/verification/verification";
import "./verification.css";

export default async function VerificationPage({
  params,
}: {
  params: Promise<{ id: string; view?: string[] }>;
}) {
  const { id, view = [] } = await params;
  const giftId = view[0];
  if (
    !z.uuid().safeParse(id).success ||
    view.length > 1 ||
    (giftId && !z.uuid().safeParse(giftId).success)
  ) {
    notFound();
  }
  await requireServerSession("/events/" + id + "/verification" + (giftId ? "/" + giftId : ""));
  return <Verification id={id.toLowerCase()} giftId={giftId?.toLowerCase()} />;
}
