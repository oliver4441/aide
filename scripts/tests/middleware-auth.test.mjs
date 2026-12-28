import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('middleware protects every /dashboard route (AUTH-06/launch blocker)', () => {
  const middleware = read('src/middleware.ts');
  assert.match(middleware, /matcher:\s*\[[^\]]*dashboard/m,
    'middleware matcher must include /dashboard/:path*; an empty matcher disables all auth');

  // The dashboard layout is client-side (client components + local Dexie
  // seeding), so middleware is the only server-side gate. If the matcher is
  // disabled, an unauthenticated request can render the shell and any page.
  const layout = read('src/app/dashboard/layout.tsx');
  // The dashboard layout is client-side and only gates locally, so the
  // middleware matcher is the sole server-side gate; assert it is not pretending
  // to be one.
  assert.doesNotMatch(layout, /export default function DashboardLayout[\s\S]*?redirect\(|requireUser\(/,
    'dashboard layout must not rely on a server auth gate');
});

test('middleware matcher is not overwritten by a broad catch-all bypass', () => {
  const middleware = read('src/middleware.ts');
  const matcherMatch = middleware.match(/matcher:\s*\[([\s\S]*?)\]/);
  assert.ok(matcherMatch, 'middleware must declare a matcher array');
  const entries = matcherMatch[1]
    .split(',')
    .map((s) => s.trim().replace(/["']/g, ''))
    .filter(Boolean);
  assert.ok(entries.length > 0, 'matcher must not be empty');
  assert.ok(
    entries.some((e) => e === '/dashboard/:path*' || e.startsWith('/dashboard/:path*')),
    'matcher must cover /dashboard/:path*'
  );
});

test('login exposes no dead "Forgot password?" control (AUTH-06)', () => {
  const signIn = read('src/app/login/SignIn.tsx');
  // The control must be a real link, not a dead inline handler/span.
  assert.match(signIn, /<a\s+href="\/forgot-password"/,
    '"Forgot password?" must be a link to a real reset flow, not a non-functional span');
  assert.doesNotMatch(signIn, /Forgot password\?<\/span>/,
    'a dead "Forgot password?" span is a launch blocker');
});
