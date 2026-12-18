import { requireProtectedSession } from "@/lib/auth/bff-session";
import { Dashboard } from "./dashboard";
import "./dashboard.css";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requireProtectedSession("/dashboard");
  return <Dashboard />;
}
