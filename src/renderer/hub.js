// The Updates and Projects pages. Both come from games.json on the main branch, so
// posting an update or moving a project along needs no launcher release.

let hub = { news: [], projects: [], social: [] };
let updatesFilter = null; // project id, or null for all
let fresh = new Set(); // posts that were new when the Updates page was last opened

// --- Reading the catalog ---

const postKey = (post) => post.id || post.title || '';
const projectOf = (post) => hub.projects.find((p) => p.id === post.project) || null;

function postImage(post) {
  const project = projectOf(post);
  return post.image || (project && project.image) || '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-26" -> "26 Dec 2026", "2026-06" -> "Jun 2026". Read as plain text, because
// a Date would shift the day for players west of Greenwich.
function fmtDay(value) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value || '');
  if (!m) return '';
  return `${m[3] ? `${Number(m[3])} ` : ''}${MONTHS[Number(m[2]) - 1] || ''} ${m[1]}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function setImage(node, url) {
  node.style.backgroundImage = url ? `url("${url.replace(/["\\\s]/g, encodeURIComponent)}")` : '';
}

// --- What this player has already seen ---
// Kept on this computer only. The first start counts everything as seen, so a new
// player is not greeted by a badge for a year of old news.

const SEEN_KEY = 'seenUpdates';

function readSeen() {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY));
    return Array.isArray(seen) ? new Set(seen) : null;
  } catch {
    return null;
  }
}

function unseenPosts() {
  const seen = readSeen();
  return seen ? hub.news.map(postKey).filter((k) => !seen.has(k)) : [];
}

function markAllSeen() {
  localStorage.setItem(SEEN_KEY, JSON.stringify(hub.news.map(postKey)));
}

function renderCount() {
  const badge = document.getElementById('updates-count');
  const count = unseenPosts().length;
  badge.textContent = count;
  badge.title = `${count} new`;
  badge.classList.toggle('hidden', count === 0);
}

// --- Updates ---

function updateCard(post) {
  const card = el('button', 'update-card');
  const image = postImage(post);
  const shot = el('span', 'update-shot');
  setImage(shot, image);
  const text = el('span', 'update-text');
  const meta = el('span', 'update-meta');
  const project = projectOf(post);
  if (project) meta.appendChild(el('span', 'update-project', project.title));
  if (post.date) meta.appendChild(el('span', '', fmtDay(post.date)));
  text.append(
    meta,
    el('span', 'update-title', post.title),
    el('span', 'update-excerpt', post.body)
  );
  card.append(shot, text);
  if (fresh.has(postKey(post))) card.appendChild(el('span', 'update-new', 'New'));
  card.addEventListener('click', () => openPost(post));
  return card;
}

function renderUpdates() {
  const filter = document.getElementById('updates-filter');
  filter.innerHTML = '';
  const withPosts = hub.projects.filter((p) => hub.news.some((n) => n.project === p.id));
  if (updatesFilter && !withPosts.some((p) => p.id === updatesFilter)) updatesFilter = null;
  const chip = (label, id) => {
    const btn = el('button', 'hub-chip', label);
    btn.setAttribute('aria-pressed', String(updatesFilter === id));
    btn.addEventListener('click', () => {
      updatesFilter = id;
      renderUpdates();
    });
    filter.appendChild(btn);
  };
  if (withPosts.length > 1) {
    chip('All', null);
    for (const p of withPosts) chip(p.title, p.id);
  }

  const list = document.getElementById('updates-list');
  list.innerHTML = '';
  const posts = hub.news.filter((n) => !updatesFilter || n.project === updatesFilter);
  if (!posts.length) list.appendChild(el('p', 'empty-state', 'No updates yet.'));
  for (const post of posts) list.appendChild(updateCard(post));
}

// Opening the page is reading it: the badge clears, the "New" labels stay for this visit.
function openUpdates() {
  fresh = new Set(unseenPosts());
  if (hub.news.length) markAllSeen();
  renderCount();
  renderUpdates();
}

// --- One update ---

const postOverlay = document.getElementById('post-overlay');

// A release page in a repository the player can't open would be a "404" on GitHub.
function canOpenLink(url) {
  if (!/^https?:\/\//.test(url || '')) return false;
  const game = games.find((g) => g.repo && url.startsWith(`https://github.com/${g.repo}/`));
  return !game || !!game.latest;
}

function openPost(post) {
  const project = projectOf(post);
  const hero = document.getElementById('post-hero');
  setImage(hero, postImage(post));
  hero.classList.toggle('hidden', !postImage(post));
  document.getElementById('post-meta').textContent = [project && project.title, fmtDay(post.date)]
    .filter(Boolean)
    .join('  ·  ');
  document.getElementById('post-title').textContent = post.title || '';
  document.getElementById('post-body').textContent = post.body || '';

  const actions = document.getElementById('post-actions');
  actions.innerHTML = '';
  if (project) {
    const btn = el('button', 'btn btn-primary', 'View project');
    btn.addEventListener('click', () => {
      closePost();
      openProject(project.id);
    });
    actions.appendChild(btn);
  }
  if (canOpenLink(post.url)) {
    const btn = el('button', 'btn btn-ghost', 'Open in browser');
    btn.addEventListener('click', () => window.launcher.openExternal(post.url));
    actions.appendChild(btn);
  }
  postOverlay.classList.remove('hidden');
  postOverlay.querySelector('.detail-body').scrollTop = 0;
  document.getElementById('post-close').focus();
}

function closePost() {
  postOverlay.classList.add('hidden');
}

document.getElementById('post-close').addEventListener('click', closePost);
postOverlay.addEventListener('click', (e) => {
  if (e.target === postOverlay) closePost();
});

// --- Projects ---

// The project at the top of games.json gets the wide panel, with its road so far.
function projectLead(p) {
  const box = el('section', 'project-first');
  const top = el('div', 'project-first-top');
  const cover = el('div', 'project-cover');
  setImage(cover, p.image);
  const side = el('div', 'project-first-side');
  if (p.stage) side.appendChild(el('span', 'project-stage', p.stage));
  side.append(el('h2', '', p.title), el('p', '', p.summary));
  const actions = el('div', 'project-links');
  const more = el('button', 'btn btn-primary', 'Follow the build');
  more.addEventListener('click', () => openProject(p.id));
  actions.appendChild(more);
  const game = games.find((g) => (p.games || []).includes(g.id));
  if (game) {
    const btn = el('button', 'btn btn-ghost', game.title);
    btn.addEventListener('click', () => openDetail(game.id));
    actions.appendChild(btn);
  }
  side.appendChild(actions);
  top.append(cover, side);
  box.appendChild(top);
  const steps = (p.milestones || []).slice(-5);
  if (steps.length) {
    const line = el('ol', 'timeline');
    for (const m of steps) {
      const li = el('li');
      li.append(el('span', '', fmtDay(m.date)), el('strong', '', m.title));
      line.appendChild(li);
    }
    box.appendChild(line);
  }
  return box;
}

function renderProjects() {
  document.getElementById('nav-projects').classList.toggle('hidden', !hub.projects.length);
  const list = document.getElementById('projects-list');
  list.innerHTML = '';
  const [first, ...others] = hub.projects;
  if (first) list.appendChild(projectLead(first));
  for (const p of others) {
    const card = el('button', 'project-card');
    const cover = el('span', 'project-cover');
    setImage(cover, p.image);
    const info = el('span', 'project-info');
    if (p.stage) info.appendChild(el('span', 'project-stage', p.stage));
    info.append(el('span', 'project-title', p.title), el('span', 'project-summary', p.summary));
    const latest = hub.news.find((n) => n.project === p.id);
    if (latest) info.appendChild(el('span', 'project-latest', `Last update ${fmtDay(latest.date)}`));
    card.append(cover, info);
    card.addEventListener('click', () => openProject(p.id));
    list.appendChild(card);
  }
}

let openProjectId = null;

// The library loads on its own, so a project page opened early fills in its titles later.
function refreshProject() {
  renderProjects();
  if (openProjectId) renderProject();
}

function openProject(id) {
  openProjectId = id;
  renderProject();
  showView('project');
}

function renderProject() {
  const p = hub.projects.find((x) => x.id === openProjectId);
  const page = document.getElementById('project-page');
  page.innerHTML = '';
  if (!p) return;

  const cover = el('div', 'project-banner');
  setImage(cover, p.image);
  const head = el('div', 'project-page-head');
  if (p.stage) head.appendChild(el('span', 'project-stage', p.stage));
  head.appendChild(el('h1', '', p.title));
  page.append(cover, head, el('p', 'project-lead', p.summary));

  const section = (title) => {
    const box = el('section', 'project-section');
    box.appendChild(el('h2', '', title));
    page.appendChild(box);
    return box;
  };

  if (p.now) section('Now').appendChild(el('p', 'project-text', p.now));
  if (p.next) section('Next').appendChild(el('p', 'project-text', p.next));

  // Titles from the library that belong to this project.
  const titles = [
    ...(p.games || []).map((id) => [games.find((g) => g.id === id), openDetail]),
    ...(p.files || []).map((id) => [filesData.items.find((f) => f.id === id), openProduct]),
  ].filter(([item]) => item);
  if (titles.length) {
    const row = el('div', 'project-links');
    for (const [item, open] of titles) {
      const btn = el('button', 'btn btn-primary btn-small', item.title);
      btn.addEventListener('click', () => open(item.id));
      row.appendChild(btn);
    }
    section('In your library').appendChild(row);
  }

  if (p.milestones && p.milestones.length) {
    const list = el('ol', 'milestones');
    // Newest first, like the updates.
    for (const m of [...p.milestones].reverse()) {
      const li = el('li');
      li.append(
        el('span', 'milestone-date', fmtDay(m.date)),
        el('span', 'milestone-title', m.title),
        el('span', 'project-text', m.text)
      );
      list.appendChild(li);
    }
    section('Milestones').appendChild(list);
  }

  const posts = hub.news.filter((n) => n.project === p.id);
  if (posts.length) {
    const list = el('div', 'updates-list');
    for (const post of posts) list.appendChild(updateCard(post));
    section('Updates').appendChild(list);
  }

  const strip = el('div', 'media-strip');
  if (fillMediaStrip(strip, p.media)) section('Watch').appendChild(strip);

  const links = (p.links || []).filter((l) => /^https?:\/\//.test(l.url || ''));
  if (links.length) {
    const row = el('div', 'project-links');
    for (const l of links) {
      const btn = el('button', 'btn btn-ghost btn-small', l.label || l.url);
      btn.addEventListener('click', () => window.launcher.openExternal(l.url));
      row.appendChild(btn);
    }
    section('More').appendChild(row);
  }
}

document.getElementById('project-back').addEventListener('click', () => showView('projects'));

// --- Loading ---

async function loadHub(opts) {
  const status = document.getElementById('updates-status');
  try {
    hub = await window.launcher.listHub(opts);
    status.classList.add('hidden');
  } catch {
    showStatus(status, 'Could not load the updates. Check your internet connection.', true);
    return;
  }
  // Newest first, whatever the order in the file; posts without a date keep their place.
  hub.news = hub.news
    .map((post, i) => ({ post, i }))
    .sort((a, b) =>
      a.post.date && b.post.date && a.post.date !== b.post.date
        ? b.post.date.localeCompare(a.post.date)
        : a.i - b.i
    )
    .map(({ post }) => post);
  if (!readSeen() && hub.news.length) markAllSeen();
  renderGrid(); // the banner in the library follows the newest release
  if (selectedId) renderDetail();
  renderProjects();
  renderSocial();
  // Someone reading the Updates page sees new posts arrive there; elsewhere the badge counts.
  if (document.getElementById('view-updates').classList.contains('hidden')) renderCount();
  else openUpdates();
}

document.getElementById('updates-refresh-btn').addEventListener('click', () => loadHub({ force: true }));
