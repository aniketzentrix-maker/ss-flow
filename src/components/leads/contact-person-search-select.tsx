"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Search, X } from "lucide-react";

export type ContactPersonOption = {
  id: string;
  name: string;
  code?: string;
  contactPerson: string;
  companyName: string;
  phone?: string;
  email?: string;
};

type ContactPersonSearchSelectProps = {
  value: string;
  selectedCustomerId: string;
  onChange: (value: string) => void;
  onSelectCustomer: (customerId: string) => void;
  /** Clears the linked customer without wiping autofilled fields (used while typing). */
  onUnlinkCustomer?: () => void;
  customers: ContactPersonOption[];
  placeholder?: string;
  required?: boolean;
  className?: string;
  disabled?: boolean;
  inputClassName?: string;
};

function normalize(value: string | undefined | null) {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function contactDisplayName(customer: ContactPersonOption) {
  return customer.contactPerson?.trim() || customer.name?.trim() || "Unknown";
}

function companyDisplayName(customer: ContactPersonOption) {
  return customer.companyName?.trim() || customer.name?.trim() || "";
}

function optionLabel(customer: ContactPersonOption) {
  const person = contactDisplayName(customer);
  const company = companyDisplayName(customer);
  if (company && normalize(company) !== normalize(person)) {
    return `${person} — ${company}`;
  }
  return person;
}

function matchesContactQuery(customer: ContactPersonOption, query: string) {
  const q = normalize(query);
  if (!q) return true;

  const haystack = normalize(
    [
      customer.contactPerson,
      customer.companyName,
      customer.name,
      customer.code,
      customer.phone,
      customer.email,
    ]
      .filter(Boolean)
      .join(" "),
  );

  return haystack.includes(q);
}

export function ContactPersonSearchSelect({
  value,
  selectedCustomerId,
  onChange,
  onSelectCustomer,
  onUnlinkCustomer,
  customers,
  placeholder = "Type a name to search…",
  required = false,
  className = "",
  disabled = false,
  inputClassName = "",
}: ContactPersonSearchSelectProps) {
  const inputId = useId();
  const listId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);

  const selected = useMemo(
    () => customers.find((row) => row.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const filtered = useMemo(() => {
    const q = value.trim();
    if (!q) return customers.slice(0, 40);

    const matched = customers.filter((customer) => matchesContactQuery(customer, q));
    const needle = normalize(q);
    matched.sort((a, b) => {
      const aPerson = normalize(a.contactPerson).startsWith(needle) ? 0 : normalize(a.contactPerson).includes(needle) ? 1 : 2;
      const bPerson = normalize(b.contactPerson).startsWith(needle) ? 0 : normalize(b.contactPerson).includes(needle) ? 1 : 2;
      if (aPerson !== bPerson) return aPerson - bPerson;
      return contactDisplayName(a).localeCompare(contactDisplayName(b));
    });
    return matched.slice(0, 40);
  }, [customers, value]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [value, isOpen]);

  function selectCustomer(customer: ContactPersonOption) {
    onSelectCustomer(customer.id);
    setIsOpen(false);
    inputRef.current?.blur();
  }

  function clearSelection() {
    onSelectCustomer("");
    onChange("");
    setIsOpen(false);
    inputRef.current?.focus();
  }

  function handleInputChange(next: string) {
    onChange(next);
    if (selectedCustomerId) {
      const selectedName = selected ? contactDisplayName(selected) : "";
      if (normalize(next) !== normalize(selectedName)) {
        if (onUnlinkCustomer) onUnlinkCustomer();
        else onSelectCustomer("");
      }
    }
    setIsOpen(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!isOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightIndex((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Enter" && filtered[highlightIndex]) {
      event.preventDefault();
      selectCustomer(filtered[highlightIndex]);
      return;
    }
    if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && filtered[highlightIndex]
              ? `${listId}-option-${filtered[highlightIndex].id}`
              : undefined
          }
          disabled={disabled}
          required={required}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => setIsOpen(true)}
          onChange={(event) => handleInputChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className={
            inputClassName ||
            "h-11 w-full rounded-[10px] border border-border bg-card py-2 pl-9 pr-10 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25"
          }
        />
        {(value || selectedCustomerId) && !disabled ? (
          <button
            type="button"
            aria-label="Clear contact person"
            onClick={clearSelection}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:bg-muted/40 hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {isOpen ? (
        <div className="absolute z-40 mt-1 w-full overflow-hidden rounded-[12px] border border-border bg-card shadow-lg">
          <p className="border-b border-border px-3 py-2 text-[11px] text-muted">
            Search by contact name or company — select to autofill details
          </p>
          <ul id={listId} role="listbox" aria-labelledby={inputId} className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-muted">
                {value.trim()
                  ? `No matches for “${value.trim()}”. Keep typing for a new contact.`
                  : "Start typing a contact name…"}
              </li>
            ) : (
              filtered.map((customer, index) => {
                const isSelected = customer.id === selectedCustomerId;
                const isHighlighted = index === highlightIndex;
                const secondary = [customer.phone, customer.email, customer.code]
                  .map((part) => part?.trim())
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li key={customer.id}>
                    <button
                      type="button"
                      id={`${listId}-option-${customer.id}`}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightIndex(index)}
                      onClick={() => selectCustomer(customer)}
                      className={`flex w-full items-start gap-2 px-3 py-2.5 text-left text-sm transition ${
                        isHighlighted || isSelected ? "bg-muted/30" : "hover:bg-muted/20"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground">
                          {optionLabel(customer)}
                        </span>
                        {secondary ? (
                          <span className="mt-0.5 block truncate text-xs text-muted">{secondary}</span>
                        ) : null}
                      </span>
                      {isSelected ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-info" /> : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
