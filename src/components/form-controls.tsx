"use client";

import { RequiredAsterisk } from "@/components/required-asterisk";
import { toast } from "@/components/toast";

export function Button({
  children,
  pending,
  disabled = false,
  tone = "primary",
  type = "submit",
  onClick,
  className = "",
}: {
  children: React.ReactNode;
  pending?: boolean;
  disabled?: boolean;
  tone?: "primary" | "ghost" | "danger" | "success";
  type?: "submit" | "button";
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
  className?: string;
}) {
  const toneClass =
    tone === "primary"
      ? "btn-primary"
      : tone === "danger"
        ? "h-11 rounded-[10px] bg-danger px-4 text-sm font-semibold text-white hover:opacity-90"
        : tone === "success"
          ? "h-11 rounded-[10px] bg-success px-4 text-sm font-semibold text-white hover:opacity-90"
          : "h-11 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition hover:bg-accent-soft hover:border-accent/30";

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    if (pending) return;
    if (!onClick) return;
    try {
      const result = onClick(event);
      if (result && typeof (result as unknown as Promise<unknown>).catch === "function") {
        await (result as Promise<unknown>).catch((err: unknown) => {
          const message =
            err instanceof Error
              ? err.message
              : typeof err === "string"
                ? err
                : "An unexpected error occurred while executing this action.";
          toast.error(message);
        });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "An unexpected error occurred while executing this action.";
      toast.error(message);
    }
  };

  return (
    <button
      type={type}
      disabled={pending || disabled}
      onClick={onClick ? handleClick : undefined}
      className={`cursor-pointer inline-flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-60 ${toneClass} ${className}`}
    >
      {pending ? "Saving…" : children}
    </button>
  );
}

export function Field({
  label,
  children,
  required = false,
  detail,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  detail?: string;
  className?: string;
}) {
  return (
    <label className={`block text-sm ${className}`.trim()}>
      <span className="mb-1 block font-medium">
        {label}
        {required ? <RequiredAsterisk /> : null}
        {detail ? <span className="ml-1 text-xs font-normal text-muted">({detail})</span> : null}
      </span>
      {children}
    </label>
  );
}

export const controlClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-foreground outline-none transition focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";

const MOBILE_NUMBER_PATTERN = /^[6-9]\d{9}$/;

function keepMobileDigits(event: React.FormEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  const digits = input.value.replace(/\D/g, "").slice(0, 10);
  const nextValue = digits && !/^[6-9]/.test(digits) ? "" : digits;
  if (input.value !== nextValue) input.value = nextValue;
}

export const mobileInputProps = {
  type: "tel" as const,
  inputMode: "numeric" as const,
  maxLength: 10,
  pattern: "[6-9][0-9]{9}",
  onInput: keepMobileDigits,
};

export const mobileValidation = {
  validate: (value: string) =>
    !value || MOBILE_NUMBER_PATTERN.test(value) || "Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.",
};

export const emailInputProps = {
  type: "email" as const,
  inputMode: "email" as const,
  pattern: "[^\\s@]+@[^\\s@]+",
};

export const emailValidation = {
  validate: (value: string) =>
    !value || /^[^\s@]+@[^\s@]+$/.test(value) || "Enter a valid email address containing @.",
};
