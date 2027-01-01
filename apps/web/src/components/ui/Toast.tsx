import { IconAlertCircle, IconAlertTriangle, IconCheckCircle, IconClose, IconInfo } from "@/components/ui/Icons";
import type { ToastAction, ToastType } from "@/lib/toast";

const CONFIG: Record<ToastType, { Icon: typeof IconInfo; className: string }> = {
  info: { Icon: IconInfo, className: "border-brand text-brand" },
  success: { Icon: IconCheckCircle, className: "border-success text-success" },
  warning: { Icon: IconAlertTriangle, className: "border-warning text-warning" },
  danger: { Icon: IconAlertCircle, className: "border-danger text-danger" },
};

export function Toast({
  message,
  type,
  action,
  before,
  onUse,
  onClose,
}: {
  message: string;
  type: ToastType;
  action?: ToastAction;
  before?: ToastAction;
  /** One of its actions was used, which closes it. */
  onUse?: () => void;
  onClose: () => void;
}) {
  const { Icon, className } = CONFIG[type];
  const button = ({ label, run }: ToastAction) => (
    <button
      type="button"
      onClick={() => {
        // First, because what it does may bring another one in its place.
        (onUse ?? onClose)();
        run();
      }}
      className="-my-3 flex-none px-2 text-sm font-semibold text-brand"
    >
      {label}
    </button>
  );
  const urgent = type === "danger" || type === "warning";
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={`flex w-full max-w-sm items-start gap-2 rounded-xl border-l-4 bg-surface p-4 shadow-lg ${className}`}
    >
      <span className="mt-0.5 flex-none">
        <Icon />
      </span>
      {before && action ? (
        // Two do not fit beside the message on a phone.
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-text">{message}</p>
          <div className="-ml-2 mt-3 flex flex-wrap gap-x-2 gap-y-6">
            {button(before)}
            {button(action)}
          </div>
        </div>
      ) : (
        <>
          <p className="min-w-0 flex-1 text-sm font-medium text-text">{message}</p>
          {action ? button(action) : null}
        </>
      )}
      <button
        onClick={onClose}
        aria-label="Cerrar"
        className="flex-none text-text-muted"
      >
        <IconClose />
      </button>
    </div>
  );
}
