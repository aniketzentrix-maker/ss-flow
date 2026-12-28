export function listSize(value?: string, defaultSize: 20 | 25 = 20) {
  const size = Number(value);
  return [10, defaultSize, 50].includes(size) ? size : defaultSize;
}

export function listPage(value?: string) {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 1000000 ? page : 1;
}

export function pageRows<T>(rows: T[], page: number, pageSize = 20) {
  return rows.slice((page - 1) * pageSize, page * pageSize);
}
