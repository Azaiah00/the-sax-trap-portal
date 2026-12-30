import { describe, expect, test } from 'vitest';
import { roleForPin, safeEqualStr, signToken, TOKEN_TTL_MS, verifyToken } from '../server/auth';
import { envProblem, readEnv } from '../server/env';

const SECRET = 'a-long-test-secret-for-unit-tests-only';

describe('login tokens', () => {
  test('a signed token verifies and carries the role', async () => {
    const { token, exp } = await signToken('fred', SECRET, 1000);
    expect(exp).toBe(1000 + TOKEN_TTL_MS);
    expect(await verifyToken(token, SECRET, 2000)).toEqual({ ok: true, role: 'fred', exp });
    const a = await signToken('azaiah', SECRET);
    expect((await verifyToken(a.token, SECRET) as any).role).toBe('azaiah');
  });
  test('an expired token is refused as expired', async () => {
    const { token } = await signToken('fred', SECRET, 0, 1000);
    expect(await verifyToken(token, SECRET, 1001)).toEqual({ ok: false, reason: 'expired' });
  });
  test('missing, malformed, tampered and wrong-secret tokens are refused', async () => {
    const { token } = await signToken('azaiah', SECRET);
    expect(await verifyToken(null, SECRET)).toEqual({ ok: false, reason: 'missing' });
    expect(await verifyToken('nonsense', SECRET)).toEqual({ ok: false, reason: 'invalid' });
    expect(await verifyToken(token, 'another-secret')).toEqual({ ok: false, reason: 'invalid' });
    const [body, sig] = token.split('.');
    const forged = btoa(JSON.stringify({ role: 'fred', iat: 0, exp: Date.now() + 1e9 })).replace(/=+$/, '');
    expect(await verifyToken(`${forged}.${sig}`, SECRET)).toEqual({ ok: false, reason: 'invalid' });
    expect(await verifyToken(`${body}.${sig.slice(0, -2)}xx`, SECRET)).toEqual({ ok: false, reason: 'invalid' });
  });
  test('a role outside the two members is refused even when signed', async () => {
    const { token } = await signToken('team' as any, SECRET);
    expect(await verifyToken(token, SECRET)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('PIN check', () => {
  test('each PIN maps to its person, anything else to nobody', () => {
    expect(roleForPin('111111', '111111', '222222')).toBe('fred');
    expect(roleForPin('222222', '111111', '222222')).toBe('azaiah');
    expect(roleForPin('333333', '111111', '222222')).toBeNull();
    expect(roleForPin('', '111111', '222222')).toBeNull();
    expect(roleForPin('1111', '111111', '222222')).toBeNull();
    expect(roleForPin('', '', '')).toBeNull();
  });
  test('identical PINs sign nobody in', () => expect(roleForPin('111111', '111111', '111111')).toBeNull());
  test('string comparison is exact', () => {
    expect(safeEqualStr('abc', 'abc')).toBe(true);
    expect(safeEqualStr('abc', 'abd')).toBe(false);
    expect(safeEqualStr('abc', 'abcd')).toBe(false);
  });
});

describe('configuration', () => {
  test('production refuses to start without real PINs and a secret', () => {
    const keep = { ...process.env };
    delete process.env.FRED_PIN; delete process.env.AZAIAH_PIN; delete process.env.AUTH_SECRET;
    expect(envProblem(readEnv(false))).toMatch(/FRED_PIN/);
    expect(envProblem(readEnv(true))).toBeNull(); // local falls back to the printed defaults
    Object.assign(process.env, { FRED_PIN: '123456', AZAIAH_PIN: '123456', AUTH_SECRET: 'x'.repeat(48) });
    expect(envProblem(readEnv(false))).toMatch(/different/);
    Object.assign(process.env, { FRED_PIN: '1234', AZAIAH_PIN: '654321' });
    expect(envProblem(readEnv(false))).toMatch(/6 or more/);
    Object.assign(process.env, { FRED_PIN: '123456', AUTH_SECRET: 'short' });
    expect(envProblem(readEnv(false))).toMatch(/32 or more/);
    Object.assign(process.env, { AUTH_SECRET: 'x'.repeat(48) });
    expect(envProblem(readEnv(false))).toBeNull();
    for (const k of ['FRED_PIN', 'AZAIAH_PIN', 'AUTH_SECRET']) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }
  });
});
