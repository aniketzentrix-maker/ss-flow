"use client";

// A confirmation is valid only for the exact approval state checked by the server.
export async function savePricing(url: string, init: RequestInit & { body: string }) {
  const response = await fetch(url, init);
  if (response.status !== 409) return response;
  const json = await response.clone().json().catch(() => null);
  const error = json?.error;
  const token = error?.details?.token;
  if (error?.code !== "CONFIRM_APPROVAL_RESET" || !token) return response;
  if (!window.confirm(error.message)) return null;
  return fetch(url, {
    ...init,
    body: JSON.stringify({ ...JSON.parse(init.body), confirmReset: token }),
  });
}
