/**
 * Demo reset (POST /api/sync/seed) wipes and re-seeds the database with mock data.
 * It is disabled unless explicitly enabled outside production:
 *   NODE_ENV !== 'production' AND ENABLE_DEMO_RESET === 'true'
 */
export function isDemoResetEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.ENABLE_DEMO_RESET === 'true';
}
