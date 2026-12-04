import { redirect } from "next/navigation";

// The CRM moved to /crm, where other agencies' members can use it too
export default function OldClientsPage() {
  redirect("/crm/clients");
}
