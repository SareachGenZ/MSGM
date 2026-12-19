import { NotificationInbox } from "@/components/communications/notification-inbox";
import "../events/weddings.css";
import "@/components/communications/communications.css";
import { requireProtectedSession } from "@/lib/auth/bff-session";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  await requireProtectedSession("/notifications");

  return <NotificationInbox />;
}
