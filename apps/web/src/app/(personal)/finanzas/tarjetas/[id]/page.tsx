import { PageHeader } from "@/components/layout/PageHeader";

import { CardDetailPage } from "../CardDetailPage";

export default async function CreditCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div data-wide className="flex w-full flex-col gap-4 lg:h-full lg:min-h-0">
      <PageHeader />
      <CardDetailPage id={id} />
    </div>
  );
}
