/** Environment for the server. Values are never logged or returned; only which drivers are active. */
export interface Env { FRED_PIN: string; AZAIAH_PIN: string; AUTH_SECRET: string; STORAGE_WARN_GB: number; local: boolean; usingDefaultPins: boolean }

export function readEnv(local: boolean): Env {
  const e = process.env;
  const usingDefaultPins = local && (!e.FRED_PIN || !e.AZAIAH_PIN);
  return {
    FRED_PIN: e.FRED_PIN || (local ? '1111' : ''),
    AZAIAH_PIN: e.AZAIAH_PIN || (local ? '2222' : ''),
    AUTH_SECRET: e.AUTH_SECRET || (local ? 'local-dev-secret-not-for-production' : ''),
    STORAGE_WARN_GB: Number(e.STORAGE_WARN_GB) || 40,
    local,
    usingDefaultPins,
  };
}

/** Production refuses to start without real, distinct PINs and a long secret. */
export function envProblem(env: Env): string | null {
  if (!env.FRED_PIN || !env.AZAIAH_PIN || !env.AUTH_SECRET) return 'Set FRED_PIN, AZAIAH_PIN and AUTH_SECRET.';
  if (env.FRED_PIN === env.AZAIAH_PIN) return 'FRED_PIN and AZAIAH_PIN must be different.';
  if (!env.local && (env.FRED_PIN.length < 6 || env.AZAIAH_PIN.length < 6)) return 'Each PIN needs 6 or more digits.';
  if (!env.local && env.AUTH_SECRET.length < 32) return 'AUTH_SECRET needs 32 or more characters.';
  return null;
}
