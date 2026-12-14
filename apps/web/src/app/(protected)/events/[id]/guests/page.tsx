import { GuestDirectory } from "@/components/guests/guest-directory";
import { requireServerSession } from "@/lib/auth/bff-session";

export default async function EventGuestsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireServerSession(`/events/${id}/guests`);
  return <GuestDirectory key={id} id={id} />;
}
