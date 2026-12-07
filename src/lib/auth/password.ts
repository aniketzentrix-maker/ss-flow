import { compare, hash } from "bcryptjs";
import { verify as verifyArgon2 } from "@node-rs/argon2";

/** bcrypt cost factor 12 — solid default for interactive logins. */
const BCRYPT_ROUNDS = 12;

const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

function isBcryptHash(hashValue: string) {
  return /^\$2[aby]\$\d{2}\$/.test(hashValue);
}

function isArgon2Hash(hashValue: string) {
  return hashValue.startsWith("$argon2");
}

/** Hash a new password with bcrypt. */
export async function hashPassword(password: string) {
  return hash(password, BCRYPT_ROUNDS);
}

/**
 * Verify a password against a stored hash.
 * Supports bcrypt (current) and legacy argon2 hashes so existing accounts keep working.
 */
export async function verifyPassword(hashValue: string, password: string) {
  if (isBcryptHash(hashValue)) {
    return compare(password, hashValue);
  }
  if (isArgon2Hash(hashValue)) {
    try {
      return await verifyArgon2(hashValue, password, ARGON2_OPTIONS);
    } catch {
      return false;
    }
  }
  return false;
}

/** True when the stored hash should be upgraded to bcrypt on next successful login. */
export function passwordNeedsRehash(hashValue: string) {
  return !isBcryptHash(hashValue);
}
