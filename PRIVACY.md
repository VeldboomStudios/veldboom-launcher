# Privacy Policy — Veldboom Launcher

**Last updated:** 26 December 2026 (v1.10.0: videos play inside the launcher, and it remembers which updates you have read)

This policy covers the **Veldboom Launcher** desktop application. Games installed through
the launcher are separate programs and may have their own policies.

## Who is responsible

**Veldboom Studios**, Amsterdam, the Netherlands — the controller for the limited
processing described below. Questions or requests: **shaquilleveldboom@gmail.com**.

Because Veldboom Studios is established in the EU, this policy follows the **GDPR**.

## The short version

By default the launcher sends **nothing** to Veldboom Studios. Everything it knows about
you is stored on your own computer, and you can erase it from inside the app at any time.

There are exactly two ways data reaches Veldboom Studios, and both are your choice:
**anonymous usage statistics** (off until you switch them on) and the **feedback form**
(only sends what you type). What follows explains those, plus GitHub, which hosts the
downloads and the sign-in.

## What the launcher stores on your computer

All of this lives under `%APPDATA%/veldboom-launcher/` and never leaves your machine:

| Data | Where | Why |
|---|---|---|
| GitHub sign-in token | `auth.bin`, encrypted with Windows DPAPI via Electron `safeStorage` | So you stay signed in and can download files you have access to |
| Installed games, versions, install paths | `installed.json` | So the launcher knows what is installed and when to offer updates |
| Playtime and last-played timestamp | `installed.json` | Shown to you in the launcher. Never transmitted |
| Downloaded game files | `games/` | The games themselves |
| Last loaded catalog, release details and download counts | `catalog-cache.json` | Lets you play installed games offline. Holds nothing about you |
| Which updates you have read | `Local Storage/` | Shows the badge for new updates. Never transmitted |
| Usage-stats preference and random install ID | `telemetry.json` | Remembers your yes/no choice; the ID only exists after you opt in |
| `veldboom_session.json` | Inside each game folder | Written at launch so the game knows which account is playing and which add-ons are owned. Read by the game on your machine |

You can delete all of it: **Privacy & data → Delete my data** in the launcher sidebar.
That signs you out and removes the token, the install records, the playtime and the
installed game files.

## What leaves your computer, and to whom

### Veldboom Studios — optional usage statistics (off by default)

On first start the launcher asks whether you want to share anonymous usage statistics.
**Nothing is sent unless you say yes.** If you do, the launcher reports these events to a
Veldboom Studios endpoint (hosted on Vercel, stored in a Neon Postgres database, both
acting as processors): launcher started, game install started/completed/failed, game
launched and closed (with session length), add-on downloaded, file downloaded — each with
the game id, the launcher version and a **random install ID**.

What this deliberately excludes: your **name, GitHub identity, email and IP address are
never part of these events**. The server does not store IP addresses; it records only a
country code derived from the request. The install ID is random, minted on your machine,
and linked to nothing else.

You can turn this off at any time under **Privacy & data**. Turning it off deletes the
install ID from your machine, so a later opt-in starts a fresh, unlinkable ID.

### Veldboom Studios — feedback form

If you use **Send feedback**, the text you typed, an optional contact address you choose
to include, the launcher version and a derived country code are sent to the same
Veldboom Studios endpoint and forwarded by email. This happens only when you press Send.

### Third parties the launcher talks to

Two third parties necessarily see your **IP address**, because that is how the internet
works:

### GitHub, Inc.

GitHub hosts the catalog, every game and file download, the launcher's own updates, and
the sign-in. GitHub receives:

- Your **IP address** and a `VeldboomLauncher` user agent whenever the launcher fetches
  the catalog, checks for releases or downloads a file — this happens whether or not you
  are signed in.
- Once you sign in, your **GitHub identity** (username, display name, avatar) and the
  API requests made with your token.

GitHub processes this under its own
[privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).
The launcher reads your GitHub username, display name and avatar only to show who is
signed in and to check which Veldboom repositories you may download from.

### Google (YouTube)

Only if you open the **Videos** page, or a project or product that has videos. The list of
newest videos then comes from `youtube.com` and the pictures from `i.ytimg.com`, so Google
receives your IP address. A video plays inside the launcher through YouTube's
privacy-enhanced player (`youtube-nocookie.com`). Once you press play, that player can store
data on this computer; **Delete my data** removes it.
See [Google's privacy policy](https://policies.google.com/privacy).

If you never open those pages, this does not happen.

### Payments (add-ons)

The launcher does not process payments. If you buy an add-on, it opens the store page in
your normal browser and passes your **GitHub username** so the purchase can be linked to
your account. The payment itself, including all card details, happens at the payment
provider — the launcher never sees or stores payment data.

## What the launcher does *not* do

- **No usage tracking without your explicit opt-in**, and none of it identifies you when
  you do opt in (random ID, no IP stored, no GitHub identity). No crash reporting.
- **No advertising, no profiling, no automated decision-making, no selling of data.**
- **No AI.** The launcher contains no AI features and sends nothing to any AI service.
- **No access to your files** beyond its own folder and the games it installs.

## What signing in grants

Signing in is **optional**. Public games install and play without it. Sign-in exists so
you can download files and add-ons that are restricted to specific people.

The launcher shows you the exact grant before you sign in. With the **GitHub App**
sign-in, the token can only read Veldboom Studios repositories you already have access
to, and **cannot read, write or delete your own repositories**.

> **Transition note.** Until the GitHub App is live, the launcher falls back to an older
> OAuth App sign-in that requests GitHub's `repo` scope — which grants read *and write*
> access to every repository your account can see. That is far more than the launcher
> needs or uses, and it is why the app is being migrated. The sign-in screen warns you
> when this legacy path is in use. See [SECURITY.md](SECURITY.md).

## Legal bases (GDPR art. 6)

- **Contract (art. 6(1)(b))** — storing your token, your installed games and your
  entitlements is necessary to provide the launcher you asked for.
- **Legitimate interest (art. 6(1)(f))** — contacting GitHub to fetch the catalog and
  updates, which is the only way to deliver the software.
- **Consent (art. 6(1)(a))** — the anonymous usage statistics. Off by default, asked
  explicitly, revocable at any time in **Privacy & data**, and revoking deletes the
  install ID. The feedback form is likewise sent only on your own action.

Opening a page with YouTube videos, and playing one, is your own action.

## Retention

Data stays on your computer until you delete it — via **Delete my data**, by signing
out (token only), by uninstalling a game, or by removing
`%APPDATA%/veldboom-launcher/`. **Delete my data** also removes the usage-stats
preference and install ID.

Server side: usage events are kept for at most **24 months**, then deleted. Feedback is
kept as long as it is useful for development. To have server-side data erased, email the
address above — include your install ID (shown in `telemetry.json`) if you want specific
usage events removed; without it, anonymous events cannot be linked back to you at all.

## Your rights

Under the GDPR you have the right of access, rectification, erasure, restriction,
objection and data portability. For launcher data these are exercised directly on your
own machine: everything is in `%APPDATA%/veldboom-launcher/` in plain JSON (except the
encrypted token), and **Delete my data** erases it.

For the data GitHub or Google hold about you, contact them — they are the controllers
for their own processing.

You may also lodge a complaint with the Dutch DPA, the
[Autoriteit Persoonsgegevens](https://autoriteitpersoonsgegevens.nl).

## Children

The launcher is not directed at children under 13 and collects nothing from them. A
GitHub account is required to sign in, and GitHub sets its own age requirements.

## Changes

Changes are published in this file in the launcher's public repository, with the date at
the top updated. Material changes will be noted in the launcher's news feed.
