import { deliverPendingCustomerEmails } from "../src/modules/leads/deliver-customer-email";

async function main() {
  const result = await deliverPendingCustomerEmails(100);
  console.log("Deliver notifications:", result);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
