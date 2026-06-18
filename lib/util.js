// Tiny shared helpers used across the data modules.

export const round2 = (n) => Math.round(n * 100) / 100;

export function httpErr(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
