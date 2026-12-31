import { PageHeader } from "@/components/layout/PageHeader";
import { pageFetch } from "@/lib/api/server";

import { ChoreAdminClient, type Chore } from "./ChoreAdminClient";
import { EffortAdjustmentForm } from "./EffortAdjustmentForm";

interface Member {
  id: string;
  display_name: string;
  status: string;
  role: string;
}

interface HouseholdDetail {
  my_role: string;
  members: Member[];
}

// Guests are never assigned chores (FR-M8-06), so they take no adjustment.
const ELIGIBLE_ROLES = ["admin", "adult", "teen"];

export default async function TareasAdminPage() {
  // FR-M8-15: chores carry no visibility rules — every member reads the same
  // catalog. Only mutation is gated to admins, here and by the API.
  const [chores, household] = await Promise.all([
    pageFetch<Chore[]>("/chores"),
    pageFetch<HouseholdDetail>("/households/current"),
  ]);
  const isAdmin = household.my_role === "admin";
  const eligibleMembers = household.members.filter(
    (member) => member.status === "active" && ELIGIBLE_ROLES.includes(member.role),
  );

  return (
    <div data-wide className={`grid grid-cols-1 items-start gap-4 ${isAdmin ? "lg:grid-cols-[minmax(0,1fr)_22.5rem]" : ""}`}>
      <div className={isAdmin ? "lg:col-span-2" : ""}>
        <PageHeader />
      </div>
      <header className={`flex flex-col gap-1 ${isAdmin ? "lg:col-span-2" : ""}`}>
        <h1 className="text-[1.75rem] font-bold tracking-tight">
          {isAdmin ? "Administrar tareas" : "Catálogo de tareas"}
        </h1>
        <p className="text-sm text-text-muted">
          {chores.length} {chores.length === 1 ? "tarea" : "tareas"} · ordenadas de
          menor a mayor esfuerzo
        </p>
      </header>

      <div className="flex min-w-0 flex-col gap-4">
        <ChoreAdminClient chores={chores} isAdmin={isAdmin} />
      </div>

      {isAdmin ? <EffortAdjustmentForm members={eligibleMembers} /> : null}
    </div>
  );
}
