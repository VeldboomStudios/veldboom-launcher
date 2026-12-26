# Privacy Policy — Veldboom Launcher

**Last updated:** 26 December 2026 (you now sign in to download, and can choose to get emails about updates)

This policy covers the **Veldboom Launcher** desktop application. Games installed through
the launcher are separate programs and may have their own policies.

## Who is responsible

**Veldboom Studios**, Amsterdam, the Netherlands — the controller for the limited
processing described below. Questions or requests: **shaquilleveldboom@gmail.com**.

Because Veldboom Studios is established in the EU, this policy follows the **GDPR**.

## The short version

You need an account to download, so we store who you are and that you agreed to our terms.
Playing games you already installed needs no account.

Everything else is your choice: **emails about updates**, **anonymous usage statistics** (both
off until you switch them on) and the **feedback form** (only sends what you type). You can see
and delete what we have under **Privacy & data** in the launcher.

## What the launcher stores on your computer

All of this lives under `%APPDATA%/veldboom-launcher/`:

| Data | Where | Why |
|---|---|---|
| Your sign-in: name, username, picture address, email address, answers about terms and emails, and the keys to your Veldboom account and (with GitHub) GitHub | `auth.bin`, encrypted with Windows DPAPI via Electron `safeStorage` | So you stay signed in, also when our server can't be reached |
| Installed games, versions, install paths | `installed.json` | So the launcher knows what is installed and when to offer updates |
| Playtime and last-played timestamp | `installed.json` | Shown to you in the launcher. Never transmitted |
| Downloaded game files | `games/` | The games themselves |
| Last loaded catalog, release details and download counts | `catalog-cache.json` | Lets you play installed games offline. Holds nothing about you |
| Which updates you have read | `Local Storage/` | Shows the badge for new updates. Never transmitted |
| Usage-stats preference and random install ID | `telemetry.json` | Remembers your yes/no choice; the ID only exists after you opt in |
| `veldboom_session.json` | Inside each game folder | Written at launch so the game knows which account is playing and which add-ons are owned. Read by the game on your machine |

You can delete all of it: **Privacy & data → Delete my data** in the launcher sidebar.
That deletes your Veldboom account, signs you out and removes the install records, the playtime
and the installed game files.

## What leaves your computer, and to whom

### Veldboom Studios — your account

When you sign in, we store on our server:

| Data | Why |
|---|---|
| Your account number at Google or GitHub | To recognise you |
| With Google: your email address. With GitHub: your username | To recognise you, and to reach you about your account |
| When you first signed in and were last active | To manage accounts |
| Which version of the terms you agreed to, and when | To show that you agreed |

With Google, the launcher also gets your name, which we do not keep on our server after you
have signed in. With GitHub, the launcher shows our server its GitHub key once, so that GitHub
can confirm who you are. We do not store that key.

### Veldboom Studios — emails about updates (off by default)

Only if you ask for them, we email you about updates to our games and projects. We then store
your email address, the question you answered and the date. If the address does not come from
Google, we first send you a link to confirm that it is yours.

You can stop at any time, with the link in every email or under **Privacy & data**. It makes no
difference to what you can download.

### Veldboom Studios — optional usage statistics (off by default)

On first start the launcher asks whether you want to share anonymous usage statistics.
**Nothing is sent unless you say yes.** If you do, the launcher reports these events to a
Veldboom Studios endpoint (hosted on Vercel, stored in a Neon Postgres database, both
acting as processors): launcher started, game install started/completed/failed, game
launched and closed (with session length), add-on downloaded, file downloaded — each with
the game id, the launcher version and a **random install ID**.

What this deliberately excludes: your **name, GitHub identity, email and IP address are
never part of these events**, and neither is your Veldboom account. The server does not store IP addresses; it records only a
country code derived from the request. The install ID is random, minted on your machine,
and linked to nothing else.

You can turn this off at any time under **Privacy & data**. Turning it off deletes the
install ID from your machine, so a later opt-in starts a fresh, unlinkable ID.

### Veldboom Studios — feedback form

If you use **Send feedback**, the text you typed, an optional contact address you choose
to include, the launcher version and a derived country code are sent to the same
Veldboom Studios endpoint and forwarded by email. This happens only when you press Send.

### Third parties the launcher talks to

**Our service providers** work for us and only on our instructions: **Vercel** (runs our
server), **Neon** (its database) and **Brevo** (sends our emails, and only gets your address
when you ask for emails). They can process data outside the EU under the safeguards that the
GDPR requires.

The companies below decide for themselves what they do with your data. They see your
**IP address**, because that is how the internet works.

### GitHub, Inc.

GitHub hosts the catalog, every game and file download, the launcher's own updates, and
signing in with GitHub. GitHub receives:

- Your **IP address** and a `VeldboomLauncher` user agent whenever the launcher fetches
  the catalog, checks for releases or downloads a file — this happens whether or not you
  are signed in.
- If you sign in with GitHub, your **GitHub identity** (username, display name, avatar) and the
  API requests made with your token.

GitHub processes this under its own
[privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).
The launcher reads your GitHub username, display name and avatar only to show who is
signed in and to check which Veldboom repositories you may download from.

### Google

**Signing in with Google** happens in your own browser, on Google's page. Google then knows that
you use the launcher, and tells us your account number, name and email address. We ask for
nothing else and can't see your mail, files or contacts.

**YouTube.** Only if you open the **Videos** page, or a project or product that has videos. The list of
newest videos then comes from `youtube.com` and the pictures from `i.ytimg.com`, so Google
receives your IP address. A video plays inside the launcher through YouTube's
privacy-enhanced player (`youtube-nocookie.com`). Once you press play, that player can store
data on this computer; **Delete my data** removes it.
See [Google's privacy policy](https://policies.google.com/privacy).

If you never open those pages, YouTube receives nothing.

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

With **Google**: your account number, name and email address. With **GitHub**: your username,
display name and picture, and reading the Veldboom Studios repositories that you already have
access to. The launcher **cannot read, write or delete your own repositories**.

Launchers before 1.5 could hold an older GitHub sign-in with far wider access. The launcher now
deletes that from your computer. You can also withdraw it yourself in
[GitHub's settings](https://github.com/settings/applications).

## Legal bases (GDPR art. 6)

- **Contract (art. 6(1)(b))** — your account, your agreement to the terms, your installed games
  and your entitlements are necessary to provide the downloads you ask for.
- **Legitimate interest (art. 6(1)(f))** — contacting GitHub to fetch the catalog and
  updates, which is the only way to deliver the software, and keeping proof that you allowed
  emails, which we have to be able to show.
- **Consent (art. 6(1)(a))** — emails about updates and the anonymous usage statistics. Off by default, asked
  explicitly, revocable at any time in **Privacy & data**, and revoking deletes the
  install ID. The feedback form is likewise sent only on your own action.

Opening a page with YouTube videos, and playing one, is your own action.

## Retention

Data stays on your computer until you delete it — via **Delete my data**, by signing
out (token only), by uninstalling a game, or by removing
`%APPDATA%/veldboom-launcher/`. **Delete my data** also removes the usage-stats
preference and install ID.

We keep your account until you delete it. If you ever allowed emails, we keep the proof of that
(your address, the question, and the dates you switched them on and off) for up to **five years
after the last email**, also when you delete your account, because
[Dutch rules](https://www.acm.nl/nl/onderwerpen/telecommunicatie/internet/regels-voor-verzenders-van-e-mailberichten/)
require us to be able to prove it. We use it for nothing else.

Other server data: usage events are kept for at most **24 months**, then deleted. Feedback is
kept as long as it is useful for development. To have server-side data erased, email the
address above — include your install ID (shown in `telemetry.json`) if you want specific
usage events removed; without it, anonymous events cannot be linked back to you at all.

## Your rights

Under the GDPR you have the right of access, rectification, erasure, restriction,
objection and data portability. You can see your account and delete it under
**Privacy & data**, or email us. For data on your
own machine: everything is in `%APPDATA%/veldboom-launcher/` in plain JSON (except the
encrypted token), and **Delete my data** erases it.

For the data GitHub or Google hold about you, contact them — they are the controllers
for their own processing.

You may also lodge a complaint with the Dutch DPA, the
[Autoriteit Persoonsgegevens](https://autoriteitpersoonsgegevens.nl).

## Children

The launcher is not directed at children under 13. If you are under 16, a parent or guardian has
to agree to the [terms](TERMS.md) and to any emails for you. Google and GitHub set their own age
requirements.

## Changes

Changes are published in this file in the launcher's public repository, with the date at
the top updated. Material changes will be noted in the launcher's news feed.
