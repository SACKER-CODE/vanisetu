import { useEffect, useRef, type ReactNode } from "react";

type Props = {
  label: string;
  holdingLabel: string;
  icon: ReactNode;
  holding: boolean;
  disabled?: boolean;
  className?: string;
  describedBy?: string;
  onStart: () => void;
  onEnd: () => void;
};

/**
 * Hold-to-talk: hold with mouse/touch, or hold Space/Enter while focused.
 * Ignores key auto-repeat and stops on keyup, pointer up/cancel and blur.
 */
export default function HoldButton({
  label,
  holdingLabel,
  icon,
  holding,
  disabled,
  className = "",
  describedBy,
  onStart,
  onEnd,
}: Props) {
  const active = useRef(false);

  const start = () => {
    if (active.current || disabled) return;
    active.current = true;
    onStart();
  };
  const end = () => {
    if (!active.current) return;
    active.current = false;
    onEnd();
  };

  // If the button becomes disabled mid-hold, release.
  useEffect(() => {
    if (disabled) end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={holding}
      aria-describedby={describedBy}
      className={`inline-flex min-h-11 min-w-11 touch-none select-none items-center justify-center gap-2 rounded-lg border px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        if (e.repeat) return;
        start();
      }}
      onKeyUp={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        end();
      }}
      onBlur={end}
      onClick={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {icon}
      {holding ? holdingLabel : label}
    </button>
  );
}
