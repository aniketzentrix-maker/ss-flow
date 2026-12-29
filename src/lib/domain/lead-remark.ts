export function leadRemark(lead: { notes?: string | null; officeRemarks?: string | null }) {
  const notes = lead.notes?.trim();
  const office = lead.officeRemarks?.trim();
  return notes && office && notes !== office ? `${notes}\n\n${office}` : notes || office || "";
}
