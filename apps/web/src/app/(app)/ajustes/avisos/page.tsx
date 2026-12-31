import { redirect } from "next/navigation";

/** The notices are one of the preferences now; old links still arrive. */
export default function NoticesPage() {
  redirect("/ajustes/visualizacion");
}
