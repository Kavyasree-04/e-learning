import { Pool } from "pg";

const globalForPg = globalThis as unknown as { pool?: Pool };

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function resolvePoolSsl(
  connectionString: string | undefined,
): { rejectUnauthorized: boolean } | undefined {
  const raw = connectionString?.trim();
  if (!raw) return undefined;

  try {
    const parsed = new URL(raw);
    const sslmode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslmode === "disable") return undefined;
    if (sslmode === "no-verify") return { rejectUnauthorized: false };
    if (
      parsed.hostname.endsWith(".render.com") ||
      sslmode === "require" ||
      sslmode === "verify-ca" ||
      sslmode === "verify-full"
    ) {
      return { rejectUnauthorized: true };
    }
    return isLoopbackHost(parsed.hostname)
      ? undefined
      : { rejectUnauthorized: true };
  } catch {
    return raw.includes("render.com") ? { rejectUnauthorized: true } : undefined;
  }
}

function createPool() {
  const connectionString = process.env.DATABASE_URL?.trim();
  const instance = new Pool({
    connectionString,
    ssl: resolvePoolSsl(connectionString),
    max: 5,
    connectionTimeoutMillis: 5_000,
  });

  instance.on("error", (error: Error) => {
    const code = (error as Error & { code?: unknown }).code;
    const safeCode =
      typeof code === "string" && /^[A-Z0-9]{5}$/.test(code) ? code : "NON_SQL";
    console.error("Unexpected idle PostgreSQL client error", { code: safeCode });
  });

  return instance;
}

export const pool = globalForPg.pool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForPg.pool = pool;
