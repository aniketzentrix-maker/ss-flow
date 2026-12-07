import {
  assertLoginNotLocked,
  clearLoginFailures,
  getLoginLockRemainingMs,
  recordLoginFailure,
} from "../src/lib/auth/login-lockout";
import { hashPassword, passwordNeedsRehash, verifyPassword } from "../src/lib/auth/password";

async function main() {
  const hashed = await hashPassword("Secret123!");
  console.log({
    looksBcrypt: hashed.startsWith("$2"),
    needsRehash: passwordNeedsRehash(hashed),
    verifyOk: await verifyPassword(hashed, "Secret123!"),
    verifyBad: await verifyPassword(hashed, "nope"),
  });

  clearLoginFailures("demo@test");
  for (let i = 1; i <= 5; i++) {
    try {
      recordLoginFailure("demo@test");
      console.log("fail", i, "recorded");
    } catch (error) {
      const err = error as { code?: string; message?: string };
      console.log("fail", i, err.code, err.message);
    }
  }
  try {
    assertLoginNotLocked("demo@test");
  } catch (error) {
    const err = error as { code?: string };
    console.log(
      "locked",
      err.code,
      `${Math.round(getLoginLockRemainingMs("demo@test") / 60_000)}min`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
