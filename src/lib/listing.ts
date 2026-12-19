export function listPage(value?: string) {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 1000000 ? page : 1;
}

export function pageRows<T>(rows: T[], page: number, pageSize = 20) {
  return rows.slice((page - 1) * pageSize, page * pageSize);
}
