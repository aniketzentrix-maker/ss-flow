import { ErpLauncher } from "@/components/erp-launcher";

export const metadata = { title: "Applications | SS Metals" };

export default async function ApplicationsPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  return <ErpLauncher current={typeof from === "string" ? from : undefined} />;
}
