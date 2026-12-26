// The player's Veldboom account: signing in through the browser and talking to the account
// server. No Electron imports, so it can be tested with plain Node (see test/).

const http = require('node:http');
const crypto = require('node:crypto');

const SIGN_IN_MS = 10 * 60 * 1000;

const token = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('base64url');

const page = (title, text) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>` +
  '<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#0d0f14;color:#eef1f6;font:16px/1.5 system-ui}h1{margin:0 0 8px;font-size:28px}p{margin:0;color:#b3bac9}</style>' +
  `<main><h1>${title}</h1><p>${text}</p></main></html>`;

// Waits on this computer for the browser to come back with the result of a sign-in.
// Anything that doesn't carry our own `state` is ignored, whoever sends it.
async function listenForCode(state, signal) {
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let timer;
  const code = new Promise((resolve, reject) => {
    const stop = (message) => reject(new Error(message));
    timer = setTimeout(() => stop('Signing in took too long. Try again.'), SIGN_IN_MS);
    signal.addEventListener('abort', () => stop('Sign-in cancelled.'), { once: true });
    server.on('request', (req, res) => {
      const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
      if (pathname !== '/' || searchParams.get('state') !== state) {
        res.writeHead(404).end();
        return;
      }
      const result = searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      res.end(
        result
          ? page("You're signed in", 'Close this page and go back to the Veldboom Launcher.')
          : page('Not signed in', 'Close this page and try again in the Veldboom Launcher.')
      );
      if (result) resolve(result);
      else if (searchParams.get('error') === 'cancelled') stop('Sign-in cancelled.');
      else stop('Google could not sign you in. Try again.');
    });
  }).finally(() => {
    clearTimeout(timer);
    server.close();
  });
  code.catch(() => {}); // also when it fails before anyone is waiting
  return { port: server.address().port, code };
}

function createAccountApi({ base, fetch }) {
  async function call(method, path, { session, body } = {}) {
    let res;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: {
          'User-Agent': 'VeldboomLauncher',
          'Content-Type': 'application/json',
          ...(session ? { Authorization: `Bearer ${session}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new Error('The Veldboom server cannot be reached. Try again later.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const err = new Error(data.error || `The Veldboom server had a problem (HTTP ${res.status}).`);
    err.status = res.status;
    throw err;
  }

  return {
    // Google does not allow its sign-in page inside an app, so it opens in the browser.
    async signInWithGoogle({ openExternal, signal }) {
      const verifier = token();
      const state = token();
      const { port, code } = await listenForCode(state, signal);
      const query = new URLSearchParams({ challenge: sha256(verifier), state, port: String(port) });
      openExternal(`${base}/auth/google?${query}`);
      return call('POST', '/auth/token', { body: { code: await code, verifier } });
    },
    signInWithGitHub: (gitHubToken) => call('POST', '/auth/github', { body: { token: gitHubToken } }),
    signOut: (session) => call('POST', '/auth/signout', { session }),
    get: (session) => call('GET', '/account', { session }),
    update: (session, changes) => call('PATCH', '/account', { session, body: changes }),
    remove: (session) => call('DELETE', '/account', { session }),
  };
}

const needsTerms = (account) => !account || account.terms.accepted !== account.terms.current;

module.exports = { createAccountApi, needsTerms };
