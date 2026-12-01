import type { ReactNode } from "react";
import { semanticColors, type SemanticTone } from "@/lib/semantic-colors";

/**
 * High-contrast inline alert for warnings / notices across the desk UI.
 * Prefer this over bare amber text so messages stay readable on light cards.
 */
export function AlertCallout({
  tone = "warning",
  children,
  className = "",
  role = "status",
  size = "md",
}: {
  tone?: SemanticTone;
  children: ReactNode;
  className?: string;
  role?: "status" | "alert";
  size?: "sm" | "md";
}) {
  const colors = semanticColors[tone];
  const sizeClass = size === "sm" ? "text-xs" : "text-sm";
  return (
    <div
      role={role}
      className={`rounded-[10px] border ${colors.border} ${colors.bg} px-3 py-2 font-medium ${sizeClass} ${colors.text}${className ? ` ${className}` : ""}`}
    >
      {children}
    </div>
  );
}
