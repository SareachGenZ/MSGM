import { GuestDetailView } from "@/components/guests/guest-detail";
import { requireServerSession } from "@/lib/auth/bff-session";

export default async function EventGuestDetailPage({
  params,
}: {
  params: Promise<{ id: string; guestId: string }>;
}) {
  const { id, guestId } = await params;
  await requireServerSession(`/events/${id}/guests/${guestId}`);
  return <GuestDetailView key={`${id}:${guestId}`} eventId={id} guestId={guestId} />;
}
