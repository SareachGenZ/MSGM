import { WeddingDetails } from "@/components/events/details";
import { requireServerSession } from "@/lib/auth/bff-session";

export default async function WeddingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { id } = await params;
  await requireServerSession("/events/" + id);
  return <WeddingDetails key={id} id={id} edit={(await searchParams).edit === "1"} />;
}
