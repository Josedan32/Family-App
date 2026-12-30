import { redirect } from "next/navigation";

/** The breadcrumb links here; the list itself is a view of /finanzas. */
export default function Page() {
  redirect("/finanzas?tab=savings");
}
