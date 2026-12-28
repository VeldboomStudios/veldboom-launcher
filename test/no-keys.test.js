const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Everything in these places reaches players, so no key may ever be in it. The release
// workflow runs the tests first, so a key stops the release. The GitHub client ids in
// games.json are public by design and are not keys.
const root = path.join(__dirname, '..');
const SHIPPED = ['src', 'games.json', 'package.json'];

const KEYS = {
  'OpenAI, Anthropic or Stripe key': /\b[sr]k[-_](?:proj|svcacct|ant|live|test)[-_][\w-]{16,}|\bsk-[A-Za-z0-9]{32,}/,
  'Google key': /\bAIza[\w-]{35}/,
  'Google client secret': /\bGOCSPX-[\w-]{20,}/,
  'Brevo key': /\bxkeysib-[\w-]{20,}/,
  'GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/,
  'AWS key': /\bAKIA[0-9A-Z]{16}\b/,
  'Slack token': /\bxox[abprs]-[\w-]{10,}/,
  'webhook secret': /\bwhsec_\w{16,}/,
  'npm token': /\bnpm_[A-Za-z0-9]{36}/,
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY/,
  'database address with a password': /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/]+:[^\s@]+@/,
};

const findKeys = (text) => Object.keys(KEYS).filter((name) => KEYS[name].test(text));

function filesIn(p) {
  if (!fs.statSync(p).isDirectory()) return [p];
  return fs.readdirSync(p).flatMap((name) => filesIn(path.join(p, name)));
}

test('nothing that ships contains a key', () => {
  for (const file of SHIPPED.flatMap((p) => filesIn(path.join(root, p)))) {
    // Only the kind and the file: the key itself must not end up in a public build log.
    const found = findKeys(fs.readFileSync(file, 'latin1'));
    assert.equal(found.length, 0, `${path.relative(root, file)}: ${found.join(', ')}`);
  }
});

test('the check recognises keys', () => {
  // Put together here, so that this file does not look like it holds keys.
  const fake = 'aB3'.repeat(16);
  for (const text of [
    `sk-${'proj'}-${fake}`,
    `AI${'za'}${fake.slice(0, 35)}`,
    `GOC${'SPX'}-${fake.slice(0, 28)}`,
    `xkey${'sib'}-${fake}`,
    `gh${'p'}_${fake.slice(0, 36)}`,
    `-----${'BEGIN'} RSA PRIVATE KEY-----`,
    `postgres${'://'}user:${fake}@host/db`,
  ]) {
    assert.equal(findKeys(text).length, 1, text.slice(0, 12));
  }
});
