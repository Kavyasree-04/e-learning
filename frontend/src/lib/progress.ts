import { pool } from "@/lib/db";
import {
  MIN_PRACTICAL_TASK_LENGTH,
  computeMaxUnlockedDay,
} from "@/lib/progress-helpers";

export { MIN_PRACTICAL_TASK_LENGTH, computeMaxUnlockedDay };

export async function getStudentMaxUnlockedDay(learnerId: string): Promise<number> {
  const res = await pool.query<{ day: number; status: string }>(
    `SELECT day_number AS day, status
     FROM dataquest.dq_day_progress
     WHERE learner_id = $1`,
    [learnerId]
  );
  return computeMaxUnlockedDay(res.rows);
}
