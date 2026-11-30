import type { ComponentProps } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-blue-700 text-white hover:bg-blue-800 border-blue-800",
  secondary: "bg-white text-slate-900 hover:bg-slate-100 border-slate-500",
  danger: "bg-red-700 text-white hover:bg-red-800 border-red-800",
  ghost: "bg-transparent text-slate-900 hover:bg-slate-100 border-transparent",
};

/** Minimum 44x44 px touch target; visible focus ring comes from global :focus-visible. */
export default function Button({
  variant = "secondary",
  className = "",
  type = "button",
  ...rest
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}
