let games = [];
let filesData = { loggedIn: false, items: [] };
let user = null;
let selectedId = null;
const busy = new Map(); // progressId -> { phase, pct, total, bps }
const running = new Set(); // game ids with a live process

const grid = document.getElementById('game-grid');
const emptyState = document.getElementById('empty-state');
const statusMessage = document.getElementById('status-message');
const loginOverlay = document.getElementById('login-overlay');

// --- View switching ---

const VIEWS = ['library', 'game', 'updates', 'projects', 'project', 'videos', 'files'];
// Pages that belong to another page keep that one marked in the sidebar.
const PARENT_VIEW = { game: 'library', project: 'projects' };
let currentView = 'library';

function showView(view) {
  stopPageVideo();
  currentView = view;
  if (view !== 'game') selectedId = null;
  const nav = PARENT_VIEW[view] || view;
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === nav);
    if (b.dataset.view === nav) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  for (const v of VIEWS) document.getElementById(`view-${v}`).classList.toggle('hidden', v !== view);
  document.querySelector('.content').scrollTop = 0;
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    showView(btn.dataset.view);
    if (btn.dataset.view === 'files') loadFiles();
    if (btn.dataset.view === 'updates') openUpdates();
    if (btn.dataset.view === 'videos') openVideos();
  });
});

// --- Status helpers ---

function showStatus(el, msg, isError) {
  el.textContent = msg;
  el.style.color = isError ? '#ff6b6b' : '';
  el.classList.remove('hidden');
}

function cleanError(err) {
  return String(err.message || err).replace(/^.*Error: /, '');
}

// --- Auth ---

function renderUser() {
  const box = document.getElementById('user-box');
  if (user) {
    box.innerHTML = `
      <div class="user-row">
        <img class="user-avatar" src="${user.avatar}" alt="" />
        <div class="user-meta">
          <div class="user-name"></div>
          <button id="signout-btn" class="link-btn">Sign out</button>
        </div>
      </div>`;
    box.querySelector('.user-name').textContent = user.name;
    box.querySelector('#signout-btn').addEventListener('click', async () => {
      await window.launcher.authLogout();
      user = null;
      renderUser();
      loadGames();
      loadFiles();
    });
  } else {
    box.innerHTML = '<button id="signin-btn" class="btn btn-ghost btn-block">Sign in with GitHub</button>';
    box.querySelector('#signin-btn').addEventListener('click', startLogin);
  }
}

// Sign-in is two steps on purpose: the user sees what the grant actually covers before
// anything is sent to GitHub, rather than discovering it on GitHub's own consent page.
async function startLogin() {
  const consentStep = document.getElementById('login-consent');
  const codeStep = document.getElementById('login-code-step');
  consentStep.classList.remove('hidden');
  codeStep.classList.add('hidden');
  loginOverlay.classList.remove('hidden');

  const grantsEl = document.getElementById('consent-grants');
  const cannotEl = document.getElementById('consent-cannot');
  const cannotBlock = document.getElementById('consent-cannot-block');
  const warningEl = document.getElementById('consent-warning');
  grantsEl.textContent = '';
  cannotEl.textContent = '';

  const info = await window.launcher.privacyGrant();
  for (const line of info.grants) {
    const li = document.createElement('li');
    li.textContent = line;
    grantsEl.appendChild(li);
  }
  for (const line of info.cannot) {
    const li = document.createElement('li');
    li.textContent = line;
    cannotEl.appendChild(li);
  }
  cannotBlock.classList.toggle('hidden', !info.cannot.length);
  warningEl.textContent = info.warning || '';
  warningEl.classList.toggle('hidden', !info.warning);
}

async function runDeviceFlow() {
  const consentStep = document.getElementById('login-consent');
  const codeStep = document.getElementById('login-code-step');
  const codeEl = document.getElementById('login-code');
  const statusEl = document.getElementById('login-status');
  consentStep.classList.add('hidden');
  codeStep.classList.remove('hidden');
  codeEl.textContent = '····-····';
  statusEl.textContent = 'Contacting GitHub…';
  statusEl.style.color = '';
  try {
    const d = await window.launcher.authStart();
    codeEl.textContent = d.userCode;
    statusEl.textContent = 'Waiting for you to approve in the browser…';
    try { await navigator.clipboard.writeText(d.userCode); } catch {}
    user = await window.launcher.authPoll({ deviceCode: d.deviceCode, interval: d.interval });
    loginOverlay.classList.add('hidden');
    renderUser();
    loadGames();
    loadFiles();
  } catch (err) {
    statusEl.textContent = cleanError(err);
    statusEl.style.color = '#ff6b6b';
  }
}

document.getElementById('consent-continue').addEventListener('click', runDeviceFlow);
document.getElementById('consent-cancel').addEventListener('click', () => {
  loginOverlay.classList.add('hidden');
});
document.getElementById('consent-privacy-link').addEventListener('click', () => {
  loginOverlay.classList.add('hidden');
  openPrivacy();
});

document.getElementById('login-close').addEventListener('click', () => {
  loginOverlay.classList.add('hidden');
});

// --- Privacy panel ---

const privacyOverlay = document.getElementById('privacy-overlay');
const POLICY_URL = 'https://github.com/VeldboomStudios/veldboom-launcher/blob/main/PRIVACY.md';
const SECURITY_URL = 'https://github.com/VeldboomStudios/veldboom-launcher/blob/main/SECURITY.md';

function formatBytes(n) {
  if (!n) return '0 MB';
  const mb = n / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(mb))} MB`;
}

function renderPrivacy(s) {
  const body = document.getElementById('privacy-body');
  body.textContent = '';

  const section = (title) => {
    const h = document.createElement('h3');
    h.className = 'privacy-heading';
    h.textContent = title;
    body.appendChild(h);
    const ul = document.createElement('ul');
    ul.className = 'privacy-list';
    body.appendChild(ul);
    return ul;
  };
  const row = (ul, label, value) => {
    const li = document.createElement('li');
    const b = document.createElement('strong');
    b.textContent = `${label}: `;
    li.appendChild(b);
    li.appendChild(document.createTextNode(value));
    ul.appendChild(li);
  };

  const account = section('Account');
  if (s.signedIn && s.account) {
    row(account, 'Signed in as', `${s.account.name} (@${s.account.login})`);
    row(
      account,
      'Sign-in type',
      s.grant === 'github-app'
        ? 'GitHub App — cannot touch your own repositories'
        : 'Legacy OAuth App — grants the broad "repo" scope'
    );
  } else {
    row(account, 'Signed in', 'No — the launcher works signed out for public games');
  }

  const stored = section('Stored on this computer');
  const sl = s.storedLocally;
  row(stored, 'Sign-in token', sl.tokenFile ? `Encrypted at ${sl.tokenFile}` : 'None stored');
  row(
    stored,
    'Installed games',
    sl.gameCount ? `${sl.gameCount} game(s), ${formatBytes(sl.gamesBytes)} in ${sl.gamesDir}` : 'None'
  );
  row(
    stored,
    'Playtime',
    sl.playtimeTracked
      ? s.telemetry === true
        ? 'Recorded locally; session lengths are shared as anonymous usage stats (see below)'
        : 'Recorded locally, never sent anywhere'
      : 'Nothing recorded'
  );

  const third = section('Who else sees anything');
  for (const t of s.thirdParties) {
    const li = document.createElement('li');
    const b = document.createElement('strong');
    b.textContent = `${t.name}: `;
    li.appendChild(b);
    li.appendChild(document.createTextNode(t.why + ' '));
    const a = document.createElement('button');
    a.className = 'link-btn';
    a.textContent = 'Their policy';
    a.addEventListener('click', () => window.launcher.openExternal(t.policy));
    li.appendChild(a);
    third.appendChild(li);
  }

  const stats = section('Usage statistics (optional)');
  const statsLi = document.createElement('li');
  const statsB = document.createElement('strong');
  statsB.textContent = 'Anonymous usage stats: ';
  statsLi.appendChild(statsB);
  statsLi.appendChild(
    document.createTextNode(
      s.telemetry === true
        ? 'ON — install/launch events, playtime, launcher version and country, under a random ID. Never your name, GitHub account, IP address or files. '
        : 'OFF — nothing is sent. '
    )
  );
  const toggle = document.createElement('button');
  toggle.className = 'link-btn';
  toggle.textContent = s.telemetry === true ? 'Turn off (deletes the ID)' : 'Turn on';
  toggle.addEventListener('click', async () => {
    await window.launcher.telemetrySetConsent(s.telemetry !== true);
    renderPrivacy(await window.launcher.privacySummary());
  });
  statsLi.appendChild(toggle);
  stats.appendChild(statsLi);

  const none = section('Not collected');
  row(none, 'Browsing or personal data', 'No IP addresses stored, no file contents, no GitHub identity in usage stats');
  row(none, 'AI features', 'None — the launcher contains no AI and sends nothing to any AI service');
}

async function openPrivacy() {
  privacyOverlay.classList.remove('hidden');
  document.getElementById('privacy-delete-status').classList.add('hidden');
  document.getElementById('privacy-body').textContent = 'Loading…';
  try {
    renderPrivacy(await window.launcher.privacySummary());
  } catch (err) {
    document.getElementById('privacy-body').textContent = cleanError(err);
  }
}

document.getElementById('privacy-open').addEventListener('click', openPrivacy);
document.getElementById('privacy-close').addEventListener('click', () => {
  privacyOverlay.classList.add('hidden');
});
document.getElementById('privacy-policy-btn').addEventListener('click', () => {
  window.launcher.openExternal(POLICY_URL);
});
document.getElementById('privacy-security-btn').addEventListener('click', () => {
  window.launcher.openExternal(SECURITY_URL);
});

document.getElementById('privacy-delete-btn').addEventListener('click', async () => {
  const btn = document.getElementById('privacy-delete-btn');
  const statusEl = document.getElementById('privacy-delete-status');
  statusEl.classList.remove('hidden');
  statusEl.style.color = '';

  if (btn.dataset.confirm !== 'yes') {
    btn.dataset.confirm = 'yes';
    btn.textContent = 'Really delete everything?';
    statusEl.textContent =
      'This signs you out and deletes every installed game and its saved playtime from this computer. Click again to confirm.';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Deleting…';
  try {
    const { removed } = await window.launcher.privacyDeleteData();
    user = null;
    renderUser();
    statusEl.textContent = removed.length
      ? `Deleted: ${removed.join(', ')}.`
      : 'Nothing was stored — there was nothing to delete.';
    renderPrivacy(await window.launcher.privacySummary());
    loadGames();
    loadFiles();
  } catch (err) {
    statusEl.textContent = cleanError(err);
    statusEl.style.color = '#ff6b6b';
  } finally {
    btn.disabled = false;
    btn.dataset.confirm = '';
    btn.textContent = 'Delete my data';
  }
});

// --- Usage-stats consent (first run) + feedback ---

(async () => {
  try {
    const { consent } = await window.launcher.telemetryGet();
    if (consent === null || consent === undefined) {
      document.getElementById('consent-overlay').classList.remove('hidden');
    }
  } catch {
    // never block startup on this
  }
})();

document.getElementById('consent-yes').addEventListener('click', async () => {
  await window.launcher.telemetrySetConsent(true);
  document.getElementById('consent-overlay').classList.add('hidden');
});
document.getElementById('consent-no').addEventListener('click', async () => {
  await window.launcher.telemetrySetConsent(false);
  document.getElementById('consent-overlay').classList.add('hidden');
});

const feedbackOverlay = document.getElementById('feedback-overlay');
document.getElementById('feedback-open').addEventListener('click', () => {
  document.getElementById('feedback-status').classList.add('hidden');
  feedbackOverlay.classList.remove('hidden');
});
document.getElementById('feedback-close').addEventListener('click', () => {
  feedbackOverlay.classList.add('hidden');
});
document.getElementById('feedback-send').addEventListener('click', async () => {
  const btn = document.getElementById('feedback-send');
  const statusEl = document.getElementById('feedback-status');
  statusEl.classList.remove('hidden');
  statusEl.style.color = '';
  btn.disabled = true;
  statusEl.textContent = 'Sending…';
  try {
    await window.launcher.feedbackSend({
      message: document.getElementById('feedback-text').value,
      contact: document.getElementById('feedback-contact').value,
    });
    statusEl.textContent = 'Sent — thank you!';
    document.getElementById('feedback-text').value = '';
    setTimeout(() => feedbackOverlay.classList.add('hidden'), 1200);
  } catch (err) {
    statusEl.textContent = cleanError(err);
    statusEl.style.color = '#ff6b6b';
  } finally {
    btn.disabled = false;
  }
});

// --- Library (games) ---

// "1 download", "1,234 downloads"; empty while there is nothing to count or show.
function fmtDownloads(count, noun = 'download') {
  if (!count) return '';
  return `${count.toLocaleString('en')} ${noun}${count === 1 ? '' : 's'}`;
}

function fmtPlaytime(ms) {
  if (!ms || ms < 60000) return null;
  const h = ms / 3600000;
  return h >= 1 ? `${h.toFixed(1)} h` : `${Math.round(ms / 60000)} min`;
}

function button(label, className, onClick) {
  const btn = document.createElement('button');
  btn.className = `btn ${className}`;
  btn.textContent = label;
  if (onClick) btn.addEventListener('click', onClick);
  else btn.disabled = true;
  return btn;
}

const ICONS = {
  play: 'M7 4l13 8-13 8z',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
};

function withIcon(btn, name) {
  btn.insertAdjacentHTML(
    'afterbegin',
    `<svg class="icon-${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`
  );
  return btn;
}

// Release notes are written for GitHub. This drops the marks around the words, and the
// first heading, which repeats the title of the page.
function plainNotes(text) {
  return text
    .replace(/\r/g, '')
    .replace(/^#+ .*\n+/, '')
    .replace(/^#+ +/gm, '')
    .replace(/^[-*] +/gm, '• ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1');
}

function progressText(b) {
  return b.phase === 'downloading' ? `Downloading ${Math.round(b.pct * 100)}%` : 'Installing…';
}

// The one thing a player most likely wants to do with a game right now. Used on the
// cards, in the banner and on the game's own page, so they always agree.
function mainAction(game) {
  const b = busy.get(game.id);
  if (b) return button(progressText(b), 'btn-ghost');
  if (running.has(game.id)) return button('Running', 'btn-play');
  if (game.status === 'installed') return withIcon(button('Play', 'btn-play', () => launchGame(game)), 'play');
  if (game.status === 'update') return withIcon(button('Update', 'btn-primary', () => installGame(game)), 'down');
  if (game.status === 'available') return withIcon(button('Install', 'btn-ghost', () => installGame(game)), 'down');
  // Early builds are only visible to signed-in testers.
  if (game.early && !user) return button('Sign in to play', 'btn-ghost', startLogin);
  return button('Coming soon', 'btn-ghost');
}

// The first sentence stands in for games whose catalog entry has no short line.
function tagline(item) {
  return item.tagline || (/^.*?[.!?](?=\s|$)/.exec(item.description || '') || [''])[0];
}

function coverImage(url) {
  const img = document.createElement('img');
  img.alt = '';
  img.addEventListener('error', () => img.classList.add('hidden'));
  if (url) img.src = url;
  else img.classList.add('hidden');
  return img;
}

// The banner shows what you played last, or else the newest game in the updates.
function featuredGame() {
  const played = games
    .filter((g) => g.installedVersion && g.lastPlayed)
    .sort((a, b) => new Date(b.lastPlayed) - new Date(a.lastPlayed))[0];
  if (played) return { game: played, label: 'Continue playing' };
  for (const post of hubNews()) {
    const game = games.find(
      (g) => g.status !== 'coming_soon' && g.repo && (post.url || '').startsWith(`https://github.com/${g.repo}/`)
    );
    if (game) return { game, label: `Newest release, ${fmtDay(post.date)}` };
  }
  const game = games.find((g) => g.status !== 'coming_soon') || games[0];
  return game ? { game, label: '' } : null;
}

// hub.js loads after this file and fills in the news on its own time.
function hubNews() {
  return typeof hub === 'undefined' ? [] : hub.news;
}

function renderFeatured(pick) {
  const box = document.getElementById('featured');
  box.innerHTML = '';
  box.classList.toggle('hidden', !pick);
  if (!pick) return;
  const { game, label } = pick;

  const cover = document.createElement('button');
  cover.className = 'cover';
  cover.setAttribute('aria-label', `About ${game.title}`);
  cover.appendChild(coverImage(game.image));
  cover.addEventListener('click', () => openDetail(game.id));

  const side = document.createElement('div');
  side.className = 'featured-side';
  side.innerHTML = `
    <div class="featured-label"></div>
    <h2></h2>
    <p></p>
    <div class="featured-action"></div>
    <div class="featured-meta"></div>`;
  side.querySelector('.featured-label').textContent = label;
  side.querySelector('h2').textContent = game.title;
  side.querySelector('p').textContent = tagline(game);
  side.querySelector('.featured-action').appendChild(mainAction(game));
  const version = game.installedVersion || (game.latest && game.latest.version);
  const played = fmtPlaytime(game.playMs);
  side.querySelector('.featured-meta').textContent = [
    version && `Version ${version}`,
    played && `played ${played}`,
    fmtDownloads(game.downloads),
  ]
    .filter(Boolean)
    .join(', ');
  box.append(cover, side);
}

function gameCard(game) {
  const card = document.createElement('article');
  card.className = 'game-card';
  card.dataset.game = game.id;
  card.innerHTML = `
    <button class="cover" tabindex="-1" aria-hidden="true"></button>
    <h3><button class="card-title"></button></h3>
    <p class="card-line"></p>
    <div class="card-actions"><span class="card-meta"></span></div>`;
  card.querySelector('.cover').appendChild(coverImage(game.image));
  card.querySelector('.card-title').textContent = game.title;
  card.querySelector('.card-line').textContent = tagline(game);
  for (const el of card.querySelectorAll('.cover, .card-title')) {
    el.addEventListener('click', () => openDetail(game.id));
  }
  card.querySelector('.card-actions').prepend(mainAction(game));
  const size = game.status === 'available' && game.latest ? fmtSize(game.latest.size) : '';
  card.querySelector('.card-meta').textContent = [size, fmtDownloads(game.downloads)]
    .filter(Boolean)
    .join(', ');
  return card;
}

function renderGrid() {
  const products = filesData.items || [];
  emptyState.classList.toggle('hidden', games.length + products.length > 0);
  const pick = featuredGame();
  renderFeatured(pick);
  const rest = games.filter((g) => !pick || g.id !== pick.game.id);
  // Downloadable products (3D part sets) sit in the same catalog as the games.
  grid.replaceChildren(...rest.map(gameCard), ...products.map(productCard));
}

// Download progress arrives many times a second: only the label changes then.
function updateProgress(game) {
  const b = busy.get(game.id);
  for (const btn of document.querySelectorAll(
    `[data-game="${game.id}"] .btn:disabled, .featured-action .btn:disabled`
  )) {
    if (btn.closest('.featured-action') && featuredGame().game.id !== game.id) continue;
    btn.textContent = progressText(b);
  }
}

// --- Products (3D file sets) in the library ---
// Cards are cached so the turntable keeps spinning across the frequent
// re-renders that download progress triggers.

const productCards = new Map(); // id -> { el, badge, thumb }

function coverUrlFor(item) {
  if (item.cover) return item.cover;
  const previews = item.previews ? Object.values(item.previews) : [];
  return previews[0] || null;
}

// Without 3D support on this computer the picture is left out; the rest still works.
function startThumb(el, url, opts) {
  try {
    return window.mountPartThumb(el, url, opts);
  } catch {
    el.classList.add('thumb-failed');
    return null;
  }
}

function mountThumb(el, url, opts) {
  if (window.mountPartThumb) return startThumb(el, url, opts);
  // viewer.js is a module, so it may still be loading on first paint.
  const handle = {
    disposed: false,
    inner: null,
    dispose() {
      this.disposed = true;
      if (this.inner) this.inner.dispose();
    },
  };
  document.addEventListener(
    'viewer-ready',
    () => {
      if (!handle.disposed) handle.inner = startThumb(el, url, opts);
    },
    { once: true }
  );
  return handle;
}

function productCard(item) {
  let entry = productCards.get(item.id);
  if (!entry) {
    const card = document.createElement('article');
    card.className = 'game-card';
    card.innerHTML = `
      <button class="cover cover-3d" tabindex="-1" aria-hidden="true"></button>
      <h3><button class="card-title"></button></h3>
      <p class="card-line"></p>
      <div class="card-actions"><span class="card-meta"></span></div>`;
    card.querySelector('.card-title').textContent = item.title;
    card.querySelector('.card-line').textContent = tagline(item);
    for (const el of card.querySelectorAll('.cover, .card-title')) {
      el.addEventListener('click', () => openProduct(item.id));
    }
    card
      .querySelector('.card-actions')
      .prepend(button('View files', 'btn-ghost', () => openProduct(item.id)));
    const url = coverUrlFor(item);
    if (url) mountThumb(card.querySelector('.cover'), url, { speed: 0.3 });
    entry = { el: card, meta: card.querySelector('.card-meta') };
    productCards.set(item.id, entry);
  }
  entry.meta.textContent = item.access
    ? fmtDownloads(item.downloads, 'file download')
    : filesData.loggedIn
      ? 'No access'
      : 'Sign in to access';
  return entry.el;
}

function openProduct(id) {
  showView('files');
  const panel = document.querySelector(`[data-product="${CSS.escape(id)}"]`);
  if (panel) panel.scrollIntoView();
}

// --- Product media (build videos / posts) ---
// Videos play inside the launcher (see videos.js); posts go out to the browser, since
// Instagram cannot be embedded at all.

function mediaThumb(item) {
  if (item.thumb) return item.thumb;
  if (item.type === 'youtube') return `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`;
  return null;
}

// Fills `list` with video and post cards; returns how many there are to show.
function fillMediaStrip(list, entries) {
  list.innerHTML = '';

  // An entry with no link yet (e.g. a post whose URL we don't have) is skipped
  // rather than rendered as a dead card.
  const media = (entries || []).filter(
    (m) => (m.type === 'youtube' && m.id) || (m.type !== 'youtube' && m.url)
  );
  for (const entry of media) {
    const card = document.createElement('button');
    card.className = `media-card media-${entry.type}`;
    card.innerHTML = `
      <span class="media-shot"><span class="media-play">&#9654;</span></span>
      <span class="media-meta">
        <span class="media-title"></span>
        <span class="media-source"></span>
      </span>`;
    const shot = card.querySelector('.media-shot');
    const thumb = mediaThumb(entry);
    if (thumb) shot.style.backgroundImage = `url('${thumb}')`;
    card.querySelector('.media-title').textContent = entry.title || '';
    card.querySelector('.media-source').textContent =
      entry.type === 'youtube' ? 'YouTube' : 'Instagram';

    card.addEventListener('click', () => {
      if (entry.type !== 'youtube') {
        window.launcher.openExternal(entry.url);
        return;
      }
      openVideo(entry);
    });

    list.appendChild(card);
  }
  return media.length;
}

let gameCameFrom = 'library';

function openDetail(id) {
  if (currentView !== 'game') gameCameFrom = currentView;
  selectedId = id;
  document.getElementById('detail-back-label').textContent =
    gameCameFrom === 'library' ? 'Library' : 'Back';
  showView('game');
  renderDetail();
  const game = games.find((g) => g.id === id);
  if (game) loadDlc(game);
}

function closeDetail() {
  showView(gameCameFrom);
}

function renderDetail() {
  const game = games.find((g) => g.id === selectedId);
  if (!game) return;

  const hero = document.getElementById('detail-hero');
  hero.classList.toggle('hidden', !game.image);
  if (game.image && hero.src !== game.image) hero.src = game.image;
  document.getElementById('detail-title').textContent = game.title;
  document.getElementById('detail-desc').textContent = game.description || '';

  const latest = game.latest;
  const facts = [
    ['Installed', game.installedVersion],
    ['Latest version', latest && latest.version],
    ['Download', latest && fmtSize(latest.size)],
    ['Downloads', game.downloads && game.downloads.toLocaleString('en')],
    ['Released', latest && latest.published && fmtDay(latest.published.slice(0, 10))],
    ['Played', fmtPlaytime(game.playMs)],
    ['Last played', game.lastPlayed && fmtDay(localDay(game.lastPlayed))],
  ].filter(([, value]) => value);
  const list = document.getElementById('detail-facts');
  list.innerHTML = '';
  for (const [label, value] of facts) {
    const cell = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    cell.append(dt, dd);
    list.appendChild(cell);
  }

  // Release notes from the game's GitHub release.
  const notes = latest && (latest.notes || '').trim();
  document.getElementById('detail-notes').classList.toggle('hidden', !notes);
  if (notes) {
    document.getElementById('detail-notes-title').textContent = `What's new in ${latest.version}`;
    document.getElementById('detail-notes-body').textContent = plainNotes(notes);
  }

  renderDetailProgress(game);

  const actions = document.getElementById('detail-actions');
  const buttons = [mainAction(game)];
  if (!busy.has(game.id) && !running.has(game.id)) {
    if (game.status === 'update') {
      buttons.push(withIcon(button('Play', 'btn-play', () => launchGame(game)), 'play'));
    }
    if (game.status === 'installed') {
      buttons.push(button('Uninstall', 'btn-ghost', () => uninstallGame(game)));
    }
  }
  actions.replaceChildren(...buttons);

  const links = document.getElementById('detail-links');
  links.innerHTML = '';
  for (const p of hub.projects.filter((x) => (x.games || []).includes(game.id))) {
    const link = document.createElement('button');
    link.className = 'text-link';
    link.textContent = `Project: ${p.title}`;
    link.addEventListener('click', () => openProject(p.id));
    links.appendChild(link);
  }
}

// The day on this computer's clock, as "2026-12-26".
function localDay(value) {
  const d = new Date(value);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function renderDetailProgress(game) {
  const wrap = document.getElementById('detail-progress');
  const b = busy.get(game.id);
  wrap.classList.toggle('hidden', !b);
  if (!b) return;
  document.getElementById('detail-progress-fill').style.width = `${b.pct * 100}%`;
  let label = '';
  if (b.phase === 'downloading' && b.total) {
    label = `${fmtSize(b.pct * b.total)} of ${fmtSize(b.total)}`;
    if (b.bps > 0) label += `, ${fmtSize(b.bps)}/s`;
  }
  document.getElementById('detail-progress-label').textContent = label;
}

// --- DLC ---

const dlcBusy = new Set();

async function loadDlc(game) {
  const wrap = document.getElementById('detail-dlc');
  const list = document.getElementById('dlc-list');
  if (!game.dlc || !game.dlc.length) { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  list.innerHTML = '<div class="dlc-loading">Checking add-ons…</div>';
  let data;
  try {
    data = await window.launcher.dlcList(game.id);
  } catch {
    list.innerHTML = '<div class="dlc-loading">Could not load add-ons.</div>';
    return;
  }
  if (selectedId !== game.id) return; // user moved on
  list.innerHTML = '';
  for (const d of data.items) {
    const row = document.createElement('div');
    row.className = 'dlc-row';
    row.innerHTML = `
      <div class="dlc-meta">
        <div class="dlc-title"></div>
        <div class="dlc-desc"></div>
      </div>
      <div class="dlc-action"></div>`;
    row.querySelector('.dlc-title').textContent = d.title;
    row.querySelector('.dlc-desc').textContent = d.description || '';
    const action = row.querySelector('.dlc-action');

    const btn = document.createElement('button');
    btn.className = 'btn btn-small';
    if (dlcBusy.has(d.id)) {
      btn.className += ' btn-ghost';
      btn.textContent = 'Working…';
      btn.disabled = true;
    } else if (d.status === 'installed') {
      btn.className += ' btn-ghost';
      btn.textContent = '✓ Installed';
      btn.disabled = true;
    } else if (d.status === 'update') {
      btn.className += ' btn-primary';
      btn.textContent = 'Update';
      btn.addEventListener('click', () => installDlc(game, d, btn));
    } else if (d.status === 'available') {
      btn.className += ' btn-primary';
      btn.textContent = 'Install';
      btn.addEventListener('click', () => installDlc(game, d, btn));
    } else if (!data.loggedIn) {
      btn.className += ' btn-ghost';
      btn.textContent = 'Sign in to buy';
      btn.addEventListener('click', startLogin);
    } else {
      btn.className += ' btn-buy';
      btn.textContent = d.price ? `Buy ${d.price}` : 'Buy';
      btn.addEventListener('click', async () => {
        try {
          await window.launcher.dlcBuy({ buyUrl: d.buyUrl });
          action.innerHTML = '<button class="btn btn-small btn-ghost" id="dlc-paid-refresh">I\'ve paid — refresh</button>';
          action.querySelector('#dlc-paid-refresh').addEventListener('click', () => loadDlc(game));
        } catch (err) {
          showStatus(statusMessage, cleanError(err), true);
        }
      });
    }
    action.appendChild(btn);
    list.appendChild(row);
  }
}

async function installDlc(game, d, btn) {
  dlcBusy.add(d.id);
  btn.disabled = true;
  const progressId = `dlc:${d.id}`;
  fileProgressHandlers.set(progressId, (pct) => {
    btn.textContent = `Downloading ${Math.round(pct * 100)}%`;
  });
  try {
    await window.launcher.dlcInstall({ gameId: game.id, dlcId: d.id });
  } catch (err) {
    showStatus(statusMessage, `DLC install failed: ${cleanError(err)}`, true);
  } finally {
    dlcBusy.delete(d.id);
    fileProgressHandlers.delete(progressId);
    loadDlc(game);
  }
}

async function installGame(game) {
  busy.set(game.id, { phase: 'downloading', pct: 0 });
  renderGrid();
  renderDetail();
  try {
    await window.launcher.install(game.id);
    busy.delete(game.id);
    await loadGames();
  } catch (err) {
    busy.delete(game.id);
    showStatus(statusMessage, `Install failed: ${cleanError(err)}`, true);
    renderGrid();
    renderDetail();
  }
}

async function launchGame(game) {
  try {
    await window.launcher.launch(game.id);
  } catch (err) {
    showStatus(statusMessage, `Could not start game: ${cleanError(err)}`, true);
  }
}

async function uninstallGame(game) {
  try {
    await window.launcher.uninstall(game.id);
    await loadGames();
  } catch (err) {
    showStatus(statusMessage, `Uninstall failed: ${cleanError(err)}`, true);
  }
}

async function loadGames(opts) {
  try {
    const res = await window.launcher.listGames(opts);
    games = res.games;
    if (res.offline) {
      showStatus(statusMessage, "You're offline. Installed games still work.");
    } else {
      statusMessage.classList.add('hidden');
    }
    renderGrid();
    refreshProject();
    if (selectedId) renderDetail();
  } catch (err) {
    showStatus(
      statusMessage,
      'Could not load the game catalog. Check your internet connection and try Refresh.',
      true
    );
  }
}

// --- Files ---

function fmtSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

// A part is one physical thing that may ship in several formats (STEP, STL, …).
// Release assets are flat, so group them by filename stem: Towerv3.STEP and
// Towerv3.stl are one row with two download buttons, not two rows.
const FORMAT_ORDER = ['STEP', 'STL', '3MF', 'OBJ'];

function fileExt(name) {
  const m = /\.([^.]+)$/.exec(name);
  return m ? m[1].toUpperCase() : '';
}

function fileStem(name) {
  return name.replace(/\.[^.]+$/, '');
}

function groupParts(item) {
  const groups = new Map(); // lowercased stem -> group
  for (const asset of item.assets) {
    const stem = fileStem(asset.name);
    const key = stem.toLowerCase();
    if (!groups.has(key)) groups.set(key, { key, stem, formats: new Map() });
    groups.get(key).formats.set(fileExt(asset.name) || '?', asset);
  }
  return [...groups.values()];
}

// Formats present across the whole product, in a stable column order.
function formatColumns(item) {
  const seen = new Set(item.assets.map((a) => fileExt(a.name) || '?'));
  const known = FORMAT_ORDER.filter((f) => seen.has(f));
  const rest = [...seen].filter((f) => !FORMAT_ORDER.includes(f)).sort();
  return [...known, ...rest];
}

// Turn a CAD filename into something readable. The manifest can override any of
// these with a `parts` map, keyed by stem ({ "Towerv3": "Tower body" }) or by
// full filename.
function prettyPart(filename) {
  let n = filename
    .replace(/\.[^.]+$/, '')
    .replace(/^de[\s_-]?veldboom/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-uw-zA-UW-Z])(\d)/g, '$1 $2')
    .replace(/([a-z])v(\d)/gi, '$1 v$2')
    .trim();
  if (!n) n = filename;
  n = n
    .split(' ')
    .map((w) => (w.length > 1 && /^[A-Z0-9]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w))
    .join(' ');
  return n[0].toUpperCase() + n.slice(1);
}

function partLabel(item, group) {
  const map = item.parts || {};
  if (map[group.stem]) return map[group.stem];
  for (const asset of group.formats.values()) {
    if (map[asset.name]) return map[asset.name];
  }
  return prettyPart(group.stem);
}

function partPreview(item, group) {
  const previews = item.previews || {};
  for (const asset of group.formats.values()) {
    if (previews[asset.name]) return previews[asset.name];
  }
  return previews[group.stem] || null;
}

// Every button for one file, on the list and under the preview, shows the same state.
function markDownload(asset, text, done) {
  for (const b of document.querySelectorAll(`[data-asset-btn="${asset.id}"]`)) {
    b.disabled = text !== null;
    b.textContent = text === null ? b.dataset.label : text;
    b.classList.toggle('downloaded', !!done);
  }
}

async function downloadPart(asset) {
  const progressId = `file:${asset.id}`;
  if (fileProgressHandlers.has(progressId)) return;
  markDownload(asset, 'Saving…');
  fileProgressHandlers.set(progressId, (pct) => markDownload(asset, `${Math.round(pct * 100)}%`));
  let saved = false;
  try {
    saved = await window.launcher.fileDownload({
      url: asset.url,
      name: asset.name,
      size: asset.size,
      sha256: asset.sha256,
      progressId,
    });
  } catch (err) {
    showStatus(document.getElementById('files-status'), `Download failed: ${cleanError(err)}`, true);
  } finally {
    fileProgressHandlers.delete(progressId);
    markDownload(asset, saved ? 'Saved' : null, saved);
  }
}

function downloadButton(asset, label, className, spoken) {
  const btn = button(label, className, () => downloadPart(asset));
  btn.dataset.assetBtn = asset.id;
  btn.dataset.label = label;
  btn.setAttribute('aria-label', `Download ${spoken} as ${fileExt(asset.name)}`);
  if (fileProgressHandlers.has(`file:${asset.id}`)) {
    btn.disabled = true;
    btn.textContent = 'Saving…';
  }
  return btn;
}

const selectedPart = new Map(); // product id -> key of the part in the preview
let previewThumbs = [];

function lockedNote(item) {
  const box = document.createElement('div');
  box.className = 'parts-locked';
  if (item.access) box.textContent = 'No files in the latest release.';
  else if (filesData.loggedIn) box.textContent = 'You have no access to these files. Contact Veldboom Studios.';
  else {
    box.append('These files are private.', button('Sign in with GitHub', 'btn-primary btn-small', startLogin));
  }
  return box;
}

// One large preview of the chosen part, with the full list beside it.
function partBrowser(item) {
  const groups = groupParts(item);
  const columns = formatColumns(item);
  const wrap = document.createElement('div');
  wrap.className = 'part-browser';
  wrap.innerHTML = `
    <div class="part-preview">
      <div class="part-stage"></div>
      <h2></h2>
      <p class="part-hint"></p>
      <div class="part-downloads"></div>
    </div>
    <ul class="part-list"></ul>`;
  const stage = wrap.querySelector('.part-stage');
  const list = wrap.querySelector('.part-list');
  let thumb = null;

  const select = (group) => {
    selectedPart.set(item.id, group.key);
    const label = partLabel(item, group);
    const url = partPreview(item, group);
    wrap.querySelector('h2').textContent = label;
    const hint = wrap.querySelector('.part-hint');
    hint.textContent = url ? 'Drag to turn it around. ' : 'No 3D preview for this part.';
    if (url) {
      const enlarge = document.createElement('button');
      enlarge.className = 'link-btn';
      enlarge.textContent = 'Enlarge';
      enlarge.addEventListener('click', () => window.openPartPreview(url, label));
      hint.appendChild(enlarge);
    }
    wrap
      .querySelector('.part-downloads')
      .replaceChildren(
        ...columns
          .filter((f) => group.formats.has(f))
          .map((f, i) =>
            downloadButton(group.formats.get(f), `Download ${f}`, i ? 'btn-ghost' : 'btn-primary', label)
          )
      );
    for (const row of list.children) {
      const on = row.dataset.part === group.key;
      row.classList.toggle('selected', on);
      row.querySelector('.part-pick').setAttribute('aria-pressed', String(on));
    }
    if (thumb) thumb.dispose();
    stage.className = 'part-stage';
    thumb = url ? mountThumb(stage, url, { speed: 0.25, drag: true }) : null;
    previewThumbs = previewThumbs.filter((t) => t.item !== item.id);
    if (thumb) previewThumbs.push({ item: item.id, thumb });
  };

  for (const group of groups) {
    const label = partLabel(item, group);
    const row = document.createElement('li');
    row.dataset.part = group.key;
    row.innerHTML = '<button class="part-pick"><img alt="" /><span></span></button>';
    row.querySelector('span').textContent = label;
    const picture = (item.thumbs || {})[group.stem];
    const img = row.querySelector('img');
    img.addEventListener('error', () => img.classList.add('blank'));
    if (picture) img.src = picture;
    else img.classList.add('blank');
    row.querySelector('.part-pick').addEventListener('click', () => select(group));
    for (const f of columns) {
      const asset = group.formats.get(f);
      const cell = document.createElement('span');
      cell.className = 'part-format';
      if (asset) {
        const size = asset.size ? `${f}, ${fmtFileSize(asset.size)}` : f;
        cell.appendChild(downloadButton(asset, size, 'btn-text', label));
      }
      row.appendChild(cell);
    }
    list.appendChild(row);
  }
  select(groups.find((g) => g.key === selectedPart.get(item.id)) || groups[0]);
  return wrap;
}

function fmtFileSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : fmtSize(bytes);
}

function renderFiles() {
  const list = document.getElementById('files-list');
  for (const { thumb } of previewThumbs) thumb.dispose();
  previewThumbs = [];
  list.innerHTML = '';
  document.getElementById('files-empty').classList.toggle('hidden', filesData.items.length > 0);

  for (const item of filesData.items) {
    const panel = document.createElement('section');
    panel.className = 'file-panel';
    panel.dataset.product = item.id;
    panel.innerHTML = `
      <header class="file-head">
        <div><h2></h2><p></p></div>
        <span class="file-meta"></span>
      </header>`;
    panel.querySelector('h2').textContent = item.title;
    panel.querySelector('p').textContent = tagline(item);
    panel.querySelector('.file-meta').textContent = [
      item.version && `Version ${item.version}`,
      fmtDownloads(item.downloads, 'file download'),
    ]
      .filter(Boolean)
      .join(', ');
    list.appendChild(panel);
    panel.appendChild(item.access && item.assets.length ? partBrowser(item) : lockedNote(item));

    const strip = document.createElement('div');
    strip.className = 'media-strip';
    if (fillMediaStrip(strip, item.media)) {
      const title = document.createElement('h3');
      title.textContent = 'Watch';
      panel.append(title, strip);
    }
  }
}

const fileProgressHandlers = new Map();

async function loadFiles(opts) {
  try {
    document.getElementById('files-status').classList.add('hidden');
    filesData = await window.launcher.filesList(opts);
    renderFiles();
    renderGrid(); // products show up in the library too
    refreshProject();
  } catch (err) {
    showStatus(document.getElementById('files-status'), 'Could not load files list.', true);
  }
}

// --- Global progress events ---

window.launcher.onProgress(({ id, phase, pct, total, bps }) => {
  const fileHandler = fileProgressHandlers.get(id);
  if (fileHandler) {
    if (phase === 'downloading') fileHandler(pct);
    return;
  }
  if (phase === 'done') {
    busy.delete(id);
  } else {
    const before = busy.get(id);
    busy.set(id, { phase, pct, total, bps });
    const game = games.find((g) => g.id === id);
    if (game && before && before.phase === phase) {
      updateProgress(game);
      if (selectedId === id) {
        renderDetailProgress(game);
        document.querySelector('#detail-actions .btn').textContent = progressText(busy.get(id));
      }
      return;
    }
  }
  renderGrid();
  if (selectedId === id) renderDetail();
});

window.launcher.onRunning(({ id, running: isRunning }) => {
  if (isRunning) running.add(id);
  else running.delete(id);
  renderGrid();
  if (selectedId === id) renderDetail();
  if (!isRunning) loadGames(); // refresh playtime after a session
});

// --- Wire up ---

document.getElementById('refresh-btn').addEventListener('click', () => {
  loadGames({ force: true });
  loadHub();
});
document.getElementById('files-refresh-btn').addEventListener('click', () => loadFiles({ force: true }));
document.getElementById('detail-back').addEventListener('click', closeDetail);

// Escape closes the window on top, or else goes back from a game to where you came from.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = [...document.querySelectorAll('.overlay:not(.hidden)')].pop();
  if (open) {
    const close = open.querySelector('.detail-close, #video-close');
    if (close) close.click();
  } else if (currentView === 'game') closeDetail();
});

window.launcher.version().then((v) => {
  document.getElementById('launcher-version').textContent = `Launcher v${v}`;
});

const updateBanner = document.getElementById('update-banner');
const updateLabel = document.getElementById('update-banner-label');
const updateBar = updateBanner.querySelector('.update-banner-bar');
const updateFill = document.getElementById('update-banner-fill');
const updateRestartBtn = document.getElementById('update-restart-btn');

window.launcher.onUpdaterStatus((data) => {
  if (data.state === 'hidden') {
    updateBanner.classList.add('hidden');
    return;
  }
  updateBanner.classList.remove('hidden');
  if (data.state === 'downloading') {
    updateLabel.textContent = data.version
      ? `Downloading update v${data.version}…`
      : updateLabel.textContent;
    if (typeof data.pct === 'number') {
      updateBar.classList.remove('hidden');
      updateFill.style.width = `${Math.round(data.pct)}%`;
    }
    updateRestartBtn.classList.add('hidden');
  } else if (data.state === 'ready') {
    updateLabel.textContent = `Update v${data.version} ready`;
    updateBar.classList.add('hidden');
    updateRestartBtn.classList.remove('hidden');
  }
});

updateRestartBtn.addEventListener('click', () => {
  updateRestartBtn.disabled = true;
  window.launcher.updaterInstall();
});

// Wait for hub.js, videos.js and viewer.js: a catalog that is already on disk can arrive
// before they have run, and the pages they build need it.
document.addEventListener('DOMContentLoaded', () => {
  window.launcher.authStatus().then((u) => {
    user = u;
    renderUser();
    renderGrid();
  });
  renderUser();
  loadGames();
  loadFiles(); // products are part of the library, so load them at start
});
