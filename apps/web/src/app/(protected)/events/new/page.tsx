import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireServerSession } from "@/lib/auth/bff-session";
import { WeddingEditor } from "@/components/events/editor";
export default async function NewWedding() {
  const session = await requireServerSession("/events/new");
  if (!session.platformPermissions.includes("events.create"))
    return (
      <p role="alert">
        You cannot create weddings. <Link href="/events">Your weddings</Link>
      </p>
    );
  return <WeddingEditor requestKey={randomUUID()} />;
}
