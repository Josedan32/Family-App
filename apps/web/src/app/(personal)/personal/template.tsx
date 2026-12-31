/** Remounts on every module change, which is what replays the entrance. */
export default function PersonalTemplate({ children }: { children: React.ReactNode }) {
  return <div className="hub-enter h-full">{children}</div>;
}
