import { S3Client } from "@aws-sdk/client-s3";
import { AppError } from "@/lib/errors";

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string | null;
  region: string;
  endpoint: string;
  forcePathStyle: boolean;
};

function trimEnv(value: string | undefined): string {
  return (value ?? "").trim();
}

/**
 * Normalize R2 S3 API endpoint.
 * Accepts accidental `R2_ENDPOINT=https://…` duplication and strips a trailing `/bucket`.
 */
function normalizeR2Endpoint(raw: string, accountId: string, bucketName: string): string {
  let endpoint = trimEnv(raw);
  // Common .env typo: R2_ENDPOINT=R2_ENDPOINT=https://…
  if (endpoint.toUpperCase().startsWith("R2_ENDPOINT=")) {
    endpoint = endpoint.slice("R2_ENDPOINT=".length).trim();
  }
  if (!endpoint && accountId) {
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  }
  endpoint = endpoint.replace(/\/$/, "");
  // Bucket belongs in R2_BUCKET_NAME, not in the endpoint path.
  if (bucketName) {
    const suffix = `/${bucketName}`;
    if (endpoint.toLowerCase().endsWith(suffix.toLowerCase())) {
      endpoint = endpoint.slice(0, -suffix.length);
    }
  }
  return endpoint;
}

/** Read R2 config from server-only env vars. Never use NEXT_PUBLIC_ for secrets. */
export function getR2Config(): R2Config {
  const accountId = trimEnv(process.env.R2_ACCOUNT_ID);
  const accessKeyId = trimEnv(process.env.R2_ACCESS_KEY_ID);
  const secretAccessKey = trimEnv(process.env.R2_SECRET_ACCESS_KEY);
  const bucketName = trimEnv(process.env.R2_BUCKET_NAME);
  const publicBaseUrl = trimEnv(process.env.R2_PUBLIC_BASE_URL) || null;
  const region = trimEnv(process.env.R2_REGION) || "auto";
  const forcePathStyle =
    (trimEnv(process.env.R2_FORCE_PATH_STYLE) || "true").toLowerCase() !== "false";
  const endpoint = normalizeR2Endpoint(
    trimEnv(process.env.R2_ENDPOINT),
    accountId,
    bucketName,
  );

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl: publicBaseUrl ? publicBaseUrl.replace(/\/$/, "") : null,
    region,
    endpoint,
    forcePathStyle,
  };
}

export function isR2Configured(config: R2Config = getR2Config()): boolean {
  return Boolean(
    config.accountId &&
      config.accessKeyId &&
      config.secretAccessKey &&
      config.bucketName &&
      config.endpoint,
  );
}

export function assertR2Configured(config: R2Config = getR2Config()): R2Config {
  if (!isR2Configured(config)) {
    throw new AppError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.",
    );
  }
  return config;
}

let cachedClient: S3Client | null = null;
let cachedKey = "";

/** Singleton S3 client pointed at Cloudflare R2. */
export function getR2Client(config: R2Config = assertR2Configured()): S3Client {
  const key = `${config.endpoint}|${config.accessKeyId}|${config.bucketName}|${config.region}`;
  if (cachedClient && cachedKey === key) return cachedClient;

  cachedClient = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  cachedKey = key;
  return cachedClient;
}

export function getR2Bucket(config: R2Config = assertR2Configured()): string {
  return config.bucketName;
}
