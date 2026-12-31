import { MonthStepper } from "@/components/ui/MonthStepper";

/** A personal page's title, its month, and whatever it can do. */
export function PageTitle({
  title,
  month,
  onMonth,
  action,
}: {
  title: string;
  month: string;
  onMonth: (month: string) => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className="flex-none text-[1.75rem] font-bold leading-9 tracking-tight">{title}</h1>
      <div className="max-w-full grow sm:ml-auto sm:w-72 sm:grow-0">
        <MonthStepper value={month} onChange={onMonth} />
      </div>
      {action}
    </div>
  );
}
