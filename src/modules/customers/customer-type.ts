export const CUSTOMER_TYPES = ["CASH", "CREDIT"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export function normalizeCustomerType(value?: string | null): CustomerType {
  const key = (value ?? "CREDIT").trim().toUpperCase();
  return key === "CASH" ? "CASH" : "CREDIT";
}

export function customerTypeLabel(value?: string | null) {
  return normalizeCustomerType(value) === "CASH" ? "Cash" : "Credit";
}

export function isCashCustomer(value?: string | null) {
  return normalizeCustomerType(value) === "CASH";
}
