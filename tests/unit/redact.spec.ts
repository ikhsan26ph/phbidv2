import { test, expect } from '@playwright/test';
import { REDACTED, redact, redactString, redactUrl } from '../../src/safety/redact';

// All values below are synthetic.
test('connection string credentials', () => {
  expect(redactString('postgres://qa_user:S3cr3t!@db.local:5432/x')).toBe(`postgres://${REDACTED}@db.local:5432/x`);
});

test('bearer / basic / JWT', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcdefghijklmnop';
  expect(redactString(`Authorization: Bearer ${jwt}`)).not.toContain(jwt);
  expect(redactString('Basic dXNlcjpwYXNzd29yZA==')).toBe(`Basic ${REDACTED}`);
  expect(redactString(`token is ${jwt}`)).not.toContain('eyJzdWIi');
});

test('key=value and JSON secrets', () => {
  expect(redactString('password=hunter22&user=a')).toBe(`password=${REDACTED}&user=a`);
  expect(redactString('{"password":"hunter22","name":"x"}')).toBe(`{"password":"${REDACTED}","name":"x"}`);
  expect(redactString('Set-Cookie: sid=abcdef; HttpOnly')).toBe(`Set-Cookie: ${REDACTED}`);
});

test('object keys', () => {
  const out = redact({ user: 'a', password: 'p', nested: { Authorization: 'Bearer x', cookie: 'c', ok: 1 }, list: [{ token: 't' }] });
  expect(out).toEqual({ user: 'a', password: REDACTED, nested: { Authorization: REDACTED, cookie: REDACTED, ok: 1 }, list: [{ token: REDACTED }] });
});

test('secret env values are redacted by exact match', () => {
  process.env.PHBID_UNITTEST_PASSWORD = 'Zx9-synthetic-value';
  try {
    expect(redactString('login failed for Zx9-synthetic-value')).toBe(`login failed for ${REDACTED}`);
  } finally {
    delete process.env.PHBID_UNITTEST_PASSWORD;
  }
});

test('URL query values are stripped', () => {
  const u = redactUrl('http://h.test/api/x?token=abc&page=2');
  expect(u).not.toContain('abc');
  expect(u).toContain('page=');
  expect(redactUrl('http://user:pw@h.test/')).not.toContain('pw');
});
