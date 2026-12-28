# Security — Veldboom Launcher

## Reporting a vulnerability

Email **shaquilleveldboom@gmail.com** with "Veldboom Launcher security" in the subject.
Please do not open a public issue for anything exploitable. Expect a first reply within
a few working days.

## How the launcher is built

- The renderer runs with `contextIsolation: true` and `nodeIntegration: false`; it
  reaches the main process only through the fixed IPC surface in `src/preload.js`.
- A CSP in `index.html` restricts what the renderer may load.
- `open:external` only hands `http(s)` addresses to the shell.
- The only outside page inside the window is YouTube's player (`frame-src` in the CSP). It
  has no access to the launcher, and links in it open in the browser.
- The sign-in is encrypted at rest with Windows DPAPI via Electron `safeStorage`.
- Signing in with Google happens in the player's own browser. The result comes back to
  `127.0.0.1` with a code that works once, and only together with a secret that never leaves
  the launcher (PKCE).
- The account server is part of the public `VeldboomStudios/dream-academy` repository
  (`src/app/api/launcher`). It stores only hashes of the keys that launchers use to reach it, and
  asks GitHub whether a GitHub sign-in was really made for this launcher. The same server
  receives optional usage statistics and feedback. See [PRIVACY.md](PRIVACY.md).

## Known limitations

### 1. The installer is unsigned

Windows SmartScreen warns on first run ("Windows protected your PC" → **More info** →
**Run anyway**). Code signing (~€300+/yr) would remove this. Until then, **only download
the launcher from the official releases page**:
<https://github.com/VeldboomStudios/veldboom-launcher/releases>

### 2. Signing in is a rule of the launcher, not a lock on the files

The launcher asks for an account and agreement to the terms before it downloads anything. The
public release repositories on GitHub stay open, so someone with a direct link can still get a
file without the launcher. Anything that has to stay private belongs in a private repository.

### 3. GitHub App user tokens must not expire

A GitHub App created today has *user-to-server token expiration* on by default: tokens
last 8 hours and are renewed with a refresh token. Renewal requires the app's
**client secret** — which a desktop application cannot hold, since anything shipped in
the installer is readable by anyone who has it.

So the launcher does **not** implement refresh, and expiry must be turned off in the app
registration (**Optional Features → User-to-server token expiration → Opt-out**). If it
is left on, the launcher detects the `expires_in` field, stores the expiry, and cleanly
drops the token once it passes so the user is asked to sign in again instead of hitting
silent API failures.

### 4. Add-on invitations are not auto-accepted under the GitHub App

Entitlements are GitHub repository collaborator invitations. The launcher's
`acceptPendingInvites()` used to accept them automatically, which the `repo` scope
allowed. Under the GitHub App, `/user/repository_invitations` sits behind the
**Administration** permission, which the launcher deliberately does **not** request —
accepting an invitation is not worth holding a permission that can also reconfigure or
delete repositories.

The call remains as best-effort and returns `0` when the permission is absent. Buyers
accept the invitation from GitHub's own email or notifications instead — one extra click,
and no dangerous permission in the app.

### 5. Games run with your user's privileges

Installed games are ordinary executables launched by the launcher and are not sandboxed.
Only install games from catalogs you trust; the default catalog is Veldboom Studios'.
