import { Pool } from "pg";

/**
 * `weekly_study_plans.plan_format` kolonunu ekler.
 *
 * Yalnızca additive (ekleme) DDL çalıştırır; hiçbir sütun/veri silinmez.
 * Mevcut satırlar `hourly` varsayılanı ile doldurulur.
 */
async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL tanımlı değil.");
  }

  const pool = new Pool({ connectionString });
  try {
    await pool.query(
      "ALTER TABLE weekly_study_plans ADD COLUMN IF NOT EXISTS plan_format text NOT NULL DEFAULT 'hourly'",
    );
    const result = await pool.query<{ column_name: string }>(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_name = 'weekly_study_plans'
          AND column_name = 'plan_format'`,
    );
    if (result.rows.length === 0) {
      throw new Error("plan_format kolonu eklenemedi.");
    }
    console.log("OK: weekly_study_plans.plan_format hazır.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
