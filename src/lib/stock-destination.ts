export function stockDestination(name: string) {
  return name.trim().toLowerCase() === "main bay" ? "Warehouse" : name;
}
