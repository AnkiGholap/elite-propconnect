import { redirect } from "next/navigation";

export default function LeadDisputesRedirect() {
  redirect("/admin/disputes");
}
