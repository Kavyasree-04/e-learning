/**
 * Current release policy: Journey exposes quiz days 1 through 16 to every
 * enrolled learner. Later days are a fixed release boundary, not a
 * per-learner completion gate; the progress API currently saves work as
 * in_progress and does not unlock later quiz days.
 */
export const LAST_RELEASED_QUIZ_DAY = 16;
