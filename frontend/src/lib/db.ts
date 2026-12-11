import { Pool } from "pg";

const globalForPg = globalThis as unknown as { pool?: Pool };

function createPool() {
  const instance = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5_000,
  });

  instance.on("error", (error: Error) => {
    const code = (error as Error & { code?: unknown }).code;
    const safeCode = typeof code === "string" && /^[A-Z0-9]{5}$/.test(code) ? code : "NON_SQL";
    console.error("Unexpected idle PostgreSQL client error", { code: safeCode });
  });

  return instance;
}

export const pool = globalForPg.pool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForPg.pool = pool;
