import { SettingsTabs } from "./SettingsTabs";

/**
 * The frame of every settings section. From `lg` it takes the height of the
 * screen: the menu stays put and only the section scrolls, if it has to.
 */
export function SettingsPage({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-wide
      className="flex w-full flex-col gap-4 lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[14rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-6"
    >
      <div className="flex flex-col gap-4">
        <h1 className="text-[1.75rem] font-bold">Ajustes</h1>
        <SettingsTabs />
      </div>
      <div className="flex flex-col gap-4 transition-opacity duration-200 motion-reduce:transition-none lg:min-h-0 lg:overflow-y-auto starting:opacity-0">
        {children}
      </div>
    </div>
  );
}
