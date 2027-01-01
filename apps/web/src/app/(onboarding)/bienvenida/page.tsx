import type { Metadata } from "next";

import { pageFetch } from "@/lib/api/server";
import { requireMember } from "@/lib/appUser";
import type { ModuleSwitch } from "@/lib/tour/choice";

import { ModuleChooser } from "./ModuleChooser";

export const metadata: Metadata = { title: "Bienvenida · Orbit" };

export default async function WelcomePage() {
  const user = await requireMember();
  const { modules } = await pageFetch<{ modules: ModuleSwitch[] }>("/modules");
  return <ModuleChooser userId={user.id} modules={modules} isNew={user.welcome === "pending"} />;
}
