import { Avatar } from "@/components/ui/Avatar";
import { Card } from "@/components/ui/Card";
import { monthLabel } from "@/lib/months";

import { MoneyDisplay } from "./MoneyDisplay";
import { PledgeStatusLine, type PledgeFigures } from "./PledgeStatusLine";

export interface HouseholdMember {
  member_id: string;
  display_name: string;
  relationship: string | null;
  photo_url: string | null;
}

/** Who they are and what they put into the household: shared money only. */
export function MemberCard({
  member,
  contribution,
  month,
  currency,
}: {
  member: HouseholdMember;
  /** Absent without an open period, or for someone who is not part of it. */
  contribution?: PledgeFigures;
  /** The open period's month, as "YYYY-MM". */
  month?: string;
  currency: string;
}) {
  return (
    <Card className="flex h-full flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar displayName={member.display_name} photoUrl={member.photo_url} seed={member.member_id} />
        <div className="min-w-0">
          <p className="font-semibold">{member.display_name}</p>
          {member.relationship ? (
            <p className="text-xs text-text-muted">{member.relationship}</p>
          ) : null}
        </div>
      </div>

      {contribution && month ? (
        <div className="flex flex-col gap-0.5 border-t border-border pt-3">
          <span className="text-xs text-text-muted">
            Aporte de {monthLabel(month).toLowerCase()}
          </span>
          <MoneyDisplay
            amountMinor={contribution.contributed_minor}
            currency={currency}
            className="text-lg font-bold"
          />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
            <span className="text-xs text-text-muted">
              de{" "}
              <MoneyDisplay
                amountMinor={contribution.pledged_minor}
                currency={currency}
                className="text-xs"
              />
            </span>
            <PledgeStatusLine figures={contribution} currency={currency} />
          </div>
        </div>
      ) : null}
    </Card>
  );
}
