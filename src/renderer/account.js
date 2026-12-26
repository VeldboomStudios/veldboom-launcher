// Signing in, agreeing to the terms, and the question about emails.

const loginOverlay = document.getElementById('login-overlay');
const REPO_PAGE = 'https://github.com/VeldboomStudios/veldboom-launcher/blob/main/';
const DOCUMENTS = { privacy: 'PRIVACY.md', terms: 'TERMS.md', security: 'SECURITY.md' };
const PROVIDERS = { google: 'Google', github: 'GitHub' };

// The exact question goes along with the answer, as proof of what somebody agreed to.
const NEWS_QUESTION = 'Email me about updates to Veldboom Studios games and projects';

let afterLogin = null; // what the player was about to do when we asked them to sign in
let provider = null;

for (const link of document.querySelectorAll('[data-open]')) {
  link.addEventListener('click', () =>
    window.launcher.openExternal(REPO_PAGE + DOCUMENTS[link.dataset.open])
  );
}

// --- Sidebar ---

function renderUser() {
  const box = document.getElementById('user-box');
  if (!user) {
    box.replaceChildren(button('Sign in', 'btn-ghost btn-block', openLogin));
    return;
  }
  box.innerHTML = `
    <div class="user-row">
      <div class="user-meta">
        <div class="user-name"></div>
        <button class="link-btn">Sign out</button>
      </div>
    </div>`;
  const row = box.firstElementChild;
  if (user.avatar) {
    const img = document.createElement('img');
    img.className = 'user-avatar';
    img.alt = '';
    img.src = user.avatar;
    row.prepend(img);
  } else {
    row.prepend(el('div', 'user-avatar user-initial', user.name[0].toUpperCase()));
  }
  row.querySelector('.user-name').textContent = user.name;
  row.querySelector('.link-btn').addEventListener('click', async () => {
    await window.launcher.authLogout();
    setUser(null);
  });
}

function setUser(next) {
  user = next;
  renderUser();
  loadGames();
  loadFiles();
}

// Shows who is signed in at once, then asks the server whether that still holds.
async function loadUser() {
  user = await window.launcher.authStatus();
  renderUser();
  renderGrid();
  const latest = await window.launcher.authStatus({ refresh: true });
  if (!latest !== !user) setUser(latest);
  else {
    user = latest;
    renderUser();
  }
}

// --- Sign-in window ---

function showStep(id) {
  for (const step of ['login-choose', 'login-wait', 'login-terms']) {
    document.getElementById(step).classList.toggle('hidden', step !== id);
  }
  loginOverlay.classList.remove('hidden');
}

// Runs `action` once the player has signed in and agreed to the terms, or right away when
// that is already the case.
function withAccount(action) {
  if (user && !user.needsTerms) {
    action();
    return;
  }
  afterLogin = action;
  if (user) showTerms();
  else showStep('login-choose');
}

function openLogin() {
  afterLogin = null;
  showStep('login-choose');
}

function closeLogin() {
  afterLogin = null;
  window.launcher.signInCancel();
  loginOverlay.classList.add('hidden');
}

function finishLogin() {
  const action = afterLogin;
  afterLogin = null;
  loginOverlay.classList.add('hidden');
  if (action) action();
}

function setLoginStatus(id, text, isError) {
  const status = document.getElementById(id);
  status.textContent = text;
  status.classList.toggle('error', !!isError);
  status.classList.toggle('hidden', !text);
}

async function signIn(which) {
  provider = which;
  showStep('login-wait');
  document.getElementById('login-wait-text').textContent =
    which === 'google'
      ? 'Choose your Google account on the page that just opened. This window continues by itself.'
      : 'Enter this code on the GitHub page that opens. This window continues by itself.';
  document.getElementById('login-code').classList.add('hidden');
  document.getElementById('login-retry').classList.add('hidden');
  setLoginStatus('login-status', `Waiting for ${PROVIDERS[which]}…`);
  try {
    const signedIn = await window.launcher.signIn(which);
    setUser(signedIn);
    if (signedIn.needsTerms) showTerms();
    else finishLogin();
  } catch (err) {
    // Closing the window cancels too, and then there is nothing left to show it in.
    setLoginStatus('login-status', cleanError(err), true);
    document.getElementById('login-retry').classList.remove('hidden');
  }
}

window.launcher.onSignInCode((code) => {
  const box = document.getElementById('login-code');
  box.textContent = code;
  box.classList.remove('hidden');
  navigator.clipboard.writeText(code).catch(() => {});
});

document.getElementById('login-google').addEventListener('click', () => signIn('google'));
document.getElementById('login-github').addEventListener('click', () => signIn('github'));
document.getElementById('login-retry').addEventListener('click', () => signIn(provider));
document.getElementById('login-close').addEventListener('click', closeLogin);
document.getElementById('terms-later').addEventListener('click', closeLogin);

// --- Terms and emails ---

const termsAgree = document.getElementById('terms-agree');
const newsAgree = document.getElementById('news-agree');
const newsEmail = document.getElementById('news-email');
const termsContinue = document.getElementById('terms-continue');

function updateTermsForm() {
  termsContinue.disabled = !termsAgree.checked;
  const typed = !(user.account && user.account.email);
  newsEmail.classList.toggle('hidden', !typed || !newsAgree.checked);
  newsEmail.required = typed && newsAgree.checked;
}

function showTerms() {
  const { account } = user;
  // Someone who agreed before was already asked about emails, so only the terms come back.
  const again = !!(account && account.terms.accepted);
  document.getElementById('terms-title').textContent = again ? 'Our terms have changed' : 'Before you download';
  document.getElementById('terms-intro').textContent = again
    ? 'Read the new version, and agree to it to keep downloading.'
    : 'You only have to do this once.';
  document.getElementById('news-choice').classList.toggle('hidden', again || !account || !account.news.available);
  document.getElementById('news-question').textContent = NEWS_QUESTION;
  document.getElementById('news-hint').textContent =
    account && account.email
      ? `Optional. Sent to ${account.email}. Unsubscribe whenever you like.`
      : 'Optional. We first send you a link to confirm. Unsubscribe whenever you like.';
  termsAgree.checked = false;
  newsAgree.checked = false;
  newsEmail.value = '';
  setLoginStatus('terms-status', '');
  updateTermsForm();
  showStep('login-terms');
}

termsAgree.addEventListener('change', updateTermsForm);
newsAgree.addEventListener('change', updateTermsForm);

document.getElementById('login-terms').addEventListener('submit', async (e) => {
  e.preventDefault();
  termsContinue.disabled = true;
  setLoginStatus('terms-status', 'Saving…');
  const wantsNews = newsAgree.checked;
  try {
    if (!user.account) user = await window.launcher.authStatus({ refresh: true });
    if (!user || !user.account) throw new Error('The Veldboom server cannot be reached. Try again later.');
    user = await window.launcher.acceptTerms(user.account.terms.current);
  } catch (err) {
    setLoginStatus('terms-status', cleanError(err), true);
    // The text may have changed while this window was open.
    user = (await window.launcher.authStatus({ refresh: true })) || user;
    termsContinue.disabled = false;
    return;
  }
  if (wantsNews) {
    try {
      user = await window.launcher.setNews({ on: true, email: newsEmail.value, wording: NEWS_QUESTION });
      if (user.account.news.state === 'pending') {
        showStatus(statusMessage, `Check ${user.account.news.email} for a link to confirm your emails.`);
      }
    } catch (err) {
      // The emails are optional, so they never hold up the download.
      showStatus(statusMessage, `${cleanError(err)} You can switch emails on under Privacy & data.`, true);
    }
  }
  finishLogin();
});

// --- Emails, in the privacy window ---

const NEWS_STATE = {
  on: (email) => `On, sent to ${email}. `,
  pending: (email) => `Waiting for you to open the link we sent to ${email}. `,
  off: () => 'Off. ',
};

function newsRow(list, { account }) {
  const { state, email, available } = account.news;
  if (!available && state === 'off') return;
  const item = document.createElement('li');
  item.append(el('strong', '', 'Emails about updates: '), NEWS_STATE[state](email));

  const save = async (data) => {
    try {
      user = await window.launcher.setNews(data);
      renderPrivacy(await window.launcher.privacySummary());
    } catch (err) {
      setPrivacyStatus(cleanError(err));
    }
  };
  if (state !== 'off') {
    const off = el('button', 'link-btn', state === 'on' ? 'Turn off' : 'Cancel');
    off.addEventListener('click', () => save({ on: false }));
    item.append(off);
  } else if (account.email) {
    const on = el('button', 'link-btn', `Turn on for ${account.email}`);
    on.addEventListener('click', () => save({ on: true, wording: `${NEWS_QUESTION} (${account.email})` }));
    item.append(on);
  } else {
    const form = el('form', 'news-form');
    const input = el('input');
    input.type = 'email';
    input.required = true;
    input.placeholder = 'Your email address';
    input.setAttribute('aria-label', 'Your email address');
    form.append(input, el('button', 'btn btn-ghost btn-small', 'Turn on'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save({ on: true, email: input.value, wording: NEWS_QUESTION });
    });
    item.append(form);
  }
  list.appendChild(item);
}

function setPrivacyStatus(text) {
  const status = document.getElementById('privacy-delete-status');
  status.textContent = text;
  status.style.color = '#ff6b6b';
  status.classList.remove('hidden');
}
