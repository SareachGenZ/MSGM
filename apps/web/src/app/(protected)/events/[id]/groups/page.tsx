import { GuestGroupsView } from "@/components/guests/guest-groups-view";
import { requireServerSession } from "@/lib/auth/bff-session";

export default async function EventGroupsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireServerSession(`/events/${id}/groups`);
  return <GuestGroupsView key={id} id={id} />;
}
