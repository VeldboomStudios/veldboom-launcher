# Veldboom Launcher

Desktop game launcher for Veldboom Studios — Epic-style library that installs, updates and launches games straight from GitHub releases. The launcher itself auto-updates from this repo's releases.

## How it works

- **Game catalog** = [`games.json`](games.json) in this repo (`main` branch). The launcher fetches it live, so adding a game to the catalog needs **no launcher update**.
- **Each game** lives in its own GitHub repo. A game version = a GitHub **release** on that repo with a **.zip asset** containing the game build.
- The launcher compares the installed version against the latest release tag → shows Install / Update / Play.
- **Launcher updates**: push a tag `v*` here → GitHub Actions builds the Windows installer and publishes a release → installed launchers auto-update via `electron-updater`.

## Publishing a game (per release)

1. Build your game (e.g. UE5 packaged build) and zip it. The zip must contain the game's `.exe` (top-level folder inside the zip is fine — the launcher finds it).
2. Create the game repo once: `gh repo create VeldboomStudios/<game-id> --public`
3. Publish a release:
   ```
   gh release create v1.0.0 MyGame.zip --repo VeldboomStudios/<game-id> --title "v1.0.0" --notes "First release"
   ```
4. For updates, repeat with a higher tag (`v1.0.1`, `v1.1.0`, …). Players see an **Update** button automatically.

> Game repos must be **public** so players can download without a GitHub account. If a game repo must stay private, keep the code private and make a separate public `<game-id>-releases` repo that only holds the release zips.

## Adding a game to the catalog

Edit `games.json` on `main` and push:

```json
{
  "id": "spiral-racer",
  "title": "Spiral Racer",
  "description": "Short pitch shown in the launcher.",
  "image": "https://raw.githubusercontent.com/VeldboomStudios/spiral-racer/main/cover.jpg",
  "repo": "VeldboomStudios/spiral-racer",
  "exe": "SpiralRacer.exe"
}
```

- `image`: portrait cover (3:4 looks best). Host it in the game repo and use the raw URL.
- `exe`: the executable filename inside the zip.

## Posting an update

The **Updates** and **Projects** pages, and the banner in the library, also come from `games.json` on `main`. A push there reaches every launcher at its next start, or within half an hour while it is open. Players see a badge next to **Updates** until they have opened the page.

Add an update at the **top** of `news`:

```json
{
  "id": "vs-lens-first-panel",
  "date": "2027-01-15",
  "project": "vs-lens",
  "title": "The first body panel is on the car",
  "body": "The full text. It opens inside the launcher.",
  "image": "https://raw.githubusercontent.com/VeldboomStudios/veldboom-launcher/main/assets/panel.jpg",
  "url": "https://www.youtube.com/watch?v=..."
}
```

- `id`: unique, and never changed afterwards, or players see the update as new again.
- `project`: the `id` of an entry in `projects`. Leave it out for studio news.
- `image`: optional; without one the project's picture is used.
- `url`: optional; adds an **Open in browser** button. A release link of a game the player can't access is hidden.

An entry in `projects` describes where a project stands: `title`, `summary`, `image`, `stage` (a short label), `now`, an optional `next`, `milestones` (oldest first, dated `2026-06` or `2026-06-15`), `media` (videos), `links`, and the ids of the `games` and `files` that belong to it. Launchers before 1.10 ignore `projects` and show the top update only.

The **Videos** page needs no posting: it lists the newest 15 videos of the YouTube channel in `youtubeChannelId`, followed by older ones named in a project's `media`. The icons in the sidebar come from `social`.

`npm test` checks the file for missing fields, unknown ids and missing pictures. Everything in it is public.

## Releasing a launcher update

```
npm version patch        # bumps package.json + creates git tag
git push && git push --tags
```

GitHub Actions builds `VeldboomLauncher-Setup.exe` and attaches it to the release. Installed launchers pick it up automatically on next start.

## Accounts, terms and emails

Players sign in with **Google** or **GitHub** and agree to [`TERMS.md`](TERMS.md) before their first download. They can also ask for emails about updates. Playing installed games needs none of this, and an account server that is down doesn't stop players who agreed before.

- The account server is in `VeldboomStudios/dream-academy`, and its setup is in `LAUNCHER-ACCOUNTS.md` there. The launcher reaches it at the address in `ACCOUNT_API` (`src/main.js`).
- **Changing the terms**: edit `TERMS.md`, including its version, and set the same version as `TERMS_VERSION` in the server's `src/lib/launcher/accounts.ts`. Every player is then asked to agree again.
- The public release repositories stay open to anyone with a direct link. See [SECURITY.md](SECURITY.md).

### Files for specific people

Release assets from **private** repos can be offered to people you choose. They sign in with GitHub, because access control = GitHub repo permissions:

1. Create a private repo, e.g. `VeldboomStudios/beta-builds` and publish releases with assets on it.
2. Add it to `games.json` under `"files"`:
   ```json
   { "id": "beta", "title": "Beta Builds", "description": "Early access builds", "repo": "VeldboomStudios/beta-builds" }
   ```
3. Grant someone access: `gh api -X PUT repos/VeldboomStudios/beta-builds/collaborators/<their-github-username> -f permission=pull`
   (or repo Settings → Collaborators → Add people). Revoke = remove collaborator.
4. Install the GitHub App (below) on the repo.

Users without access see the item locked; users with access get download buttons in the launcher's **Files** tab.

### The GitHub App

Signing in with GitHub uses a **GitHub App** (device flow), whose token can only read Veldboom repos the user already has access to. Its Client ID is `githubAppClientId` in `games.json`. In [its settings](https://github.com/settings/apps):

- **Permissions → Repository → Contents: Read-only.** Nothing else. (Do *not* grant `Administration`, see [SECURITY.md](SECURITY.md).)
- **Enable Device Flow** is on.
- **Optional Features → User-to-server token expiration** is opted out. Renewing an expiring token needs the app's client secret, which a desktop app cannot ship.
- It is installed on the `VeldboomStudios` account, with the content repos and any DLC repos.

`githubClientId` in `games.json` belongs to the old OAuth App, which only launchers before the GitHub App use. Current launchers ignore it and delete its sign-ins.

## Privacy & security

- [`TERMS.md`](TERMS.md) — what players agree to before their first download.
- [`PRIVACY.md`](PRIVACY.md) — what is stored, what reaches us, GitHub and
  Google, and what is never collected. Surfaced in-app under **Privacy & data**, which
  also has a working **Delete my data** button.
- [`SECURITY.md`](SECURITY.md) — reporting vulnerabilities and the known limitations.

All three are linked from inside the launcher, so keep them on `main`.

## Website download link

Always points to the newest installer:

```
https://github.com/VeldboomStudios/veldboom-launcher/releases/latest/download/VeldboomLauncher-Setup.exe
```

See [`website-snippet.html`](website-snippet.html) for a ready-made download button.

## Local development

```
npm install
npm start          # run the launcher in dev mode
npm test           # installer and release-parsing tests
npm run build      # build installer locally into dist/
```

## Notes

- The installer is unsigned, so Windows SmartScreen shows a "Windows protected your PC" warning — users click **More info → Run anyway**. A code-signing certificate removes this (~€300+/yr); optional later.
- GitHub API rate limit for anonymous users is 60 requests/hour/IP. Release details are cached for 10 minutes and download counts for 6 hours; when the limit is hit, or offline, the last known values are used.
- Download counts are the sum over all releases still on GitHub, so deleting a release lowers the count. A split build counts once; in a file set every file counts. A product without downloads shows no count.
- Installed games live in `%APPDATA%/veldboom-launcher/games/`.
