const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createAccountApi, needsTerms } = require('../src/account');

const BASE = 'https://accounts.test/api/launcher';
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status });

// Plays the browser: gets the address the launcher opens and visits it on this computer.
function browser(visit) {
  const done = {};
  done.promise = new Promise((resolve) => (done.resolve = resolve));
  return {
    done: done.promise,
    openExternal: async (url) => {
      const query = new URL(url).searchParams;
      done.resolve(await visit(query, `http://127.0.0.1:${query.get('port')}/`));
    },
  };
}

test('Google sign-in: only the right browser visit counts, and the code goes with its secret', async () => {
  let sent;
  let challenge;
  const api = createAccountApi({
    base: BASE,
    fetch: async (url, init) => {
      assert.equal(url, `${BASE}/auth/token`);
      sent = JSON.parse(init.body);
      return answer({ session: 's', name: 'Ann', account: {} });
    },
  });
  const { openExternal, done } = browser(async (query, address) => {
    challenge = query.get('challenge');
    const wrong = await fetch(`${address}?state=guess&code=evil`);
    const other = await fetch(`${address}favicon.ico`);
    const right = await fetch(`${address}?state=${query.get('state')}&code=good`);
    return [wrong.status, other.status, right.status];
  });
  const result = await api.signInWithGoogle({ openExternal, signal: new AbortController().signal });
  assert.equal(result.session, 's');
  assert.deepEqual(await done, [404, 404, 200]);
  assert.equal(sent.code, 'good');
  assert.equal(crypto.createHash('sha256').update(sent.verifier).digest('base64url'), challenge);
});

test('Google sign-in stops when it is refused in the browser or cancelled in the launcher', async () => {
  const api = createAccountApi({ base: BASE, fetch: () => assert.fail('nothing to trade') });
  const refused = browser((query, address) =>
    fetch(`${address}?state=${query.get('state')}&error=cancelled`).then((r) => r.status)
  );
  await assert.rejects(
    api.signInWithGoogle({ openExternal: refused.openExternal, signal: new AbortController().signal }),
    /cancelled/
  );
  const stop = new AbortController();
  await assert.rejects(
    api.signInWithGoogle({ openExternal: () => stop.abort(), signal: stop.signal }),
    /cancelled/
  );
});

test('server answers become messages a player can read', async () => {
  const api = (fetch) => createAccountApi({ base: BASE, fetch });
  await assert.rejects(api(async () => answer({ error: 'Sign in again.' }, 401)).get('s'), {
    message: 'Sign in again.',
    status: 401,
  });
  await assert.rejects(api(async () => new Response('<html>', { status: 500 })).get('s'), /HTTP 500/);
  await assert.rejects(
    api(async () => {
      throw new Error('ENOTFOUND');
    }).get('s'),
    /cannot be reached/
  );
});

test('terms have to be agreed to again when they change', () => {
  assert.equal(needsTerms(null), true);
  assert.equal(needsTerms({ terms: { current: '2', accepted: null } }), true);
  assert.equal(needsTerms({ terms: { current: '2', accepted: '1' } }), true);
  assert.equal(needsTerms({ terms: { current: '2', accepted: '2' } }), false);
});
