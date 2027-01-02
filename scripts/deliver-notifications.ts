import { deliverPendingCustomerEmails } from "../src/modules/leads/deliver-customer-email";
import { deliverPendingMeetingInvites } from "../src/modules/leads/meeting-invite";

async function main() {
  const result = await deliverPendingCustomerEmails(100);
  const meetings = await deliverPendingMeetingInvites();
  console.log("Deliver notifications:", { result, meetings });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
