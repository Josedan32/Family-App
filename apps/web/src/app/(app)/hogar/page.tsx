import Link from "next/link";

import { pageFetch } from "@/lib/api/server";

import { InvitesSection } from "./InvitesSection";
import { MemberList, type Member } from "./MemberList";
import { RenameHouseholdButton } from "./RenameHouseholdButton";

interface HouseholdDetail {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  my_role: string;
  my_member_id: string;
  members: Member[];
}

export default async function HogarPage() {
  const household = await pageFetch<HouseholdDetail>("/households/current");
  const isAdmin = household.my_role === "admin";

  return (
    <div data-wide className={`grid grid-cols-1 items-start gap-6 ${isAdmin ? "lg:grid-cols-[minmax(0,1fr)_22.5rem]" : ""}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 ${isAdmin ? "lg:col-span-2" : ""}`}>
        <h1 className="min-w-0 break-words text-[1.75rem] font-bold tracking-tight">
          {household.name}
        </h1>
        {isAdmin ? <RenameHouseholdButton name={household.name} /> : null}
      </div>

      <div data-tour="household.members" className="flex flex-col gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          Miembros
        </h2>
        <MemberList
          members={household.members}
          isAdmin={isAdmin}
          myMemberId={household.my_member_id}
        />
        <Link
          href="/onboarding/hogar?cambiar=1"
          className="flex min-h-11 items-center self-start text-sm font-semibold text-brand"
        >
          Cambiarme a otro hogar con un código
        </Link>
      </div>

      {isAdmin ? (
        <div data-tour="household.invites">
          <InvitesSection />
        </div>
      ) : null}
    </div>
  );
}
