import { notFound } from "next/navigation";
import { z } from "zod";
import { requireServerSession } from "@/lib/auth/bff-session";
import { Collection } from "@/components/collection/collection";
import "./collection.css";
export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireServerSession("/events/" + id + "/collection");
  return <Collection id={id.toLowerCase()} />;
}
