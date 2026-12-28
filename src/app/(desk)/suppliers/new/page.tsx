import { SupplierForm } from "@/components/forms";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";

export default async function NewSupplierPage() {
  await requirePage("purchase.manage");
  return <DeskFormPage title="Create supplier" detail="Create the vendor master and its supplier identity together."><SupplierForm /></DeskFormPage>;
}
