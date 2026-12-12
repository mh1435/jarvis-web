(function startSignIn() {
  const gate = document.getElementById('googleAuthGate');
  const container = document.getElementById('googleBtnContainer');
  const status = document.getElementById('googleAuthStatus');
  const retry = document.getElementById('googleRetry');
  const sessionKey = 'jarvis_google_session_v1';
  const request = window.fetch.bind(window);
  let timer;
  let script;
  let signingIn = false;

  function showError(message) {
    clearTimeout(timer);
    status.textContent = message;
    retry.hidden = false;
  }

  function hasSession() {
    try {
      const session = JSON.parse(localStorage.getItem(sessionKey));
      return session && session.email && session.idToken && session.exp > Date.now() / 1000 + 60;
    } catch {
      return false;
    }
  }

  async function onCredential(response) {
    if (signingIn) return;
    signingIn = true;
    clearTimeout(timer);
    status.textContent = 'Signing in…';
    retry.hidden = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const token = response.credential;
      const result = await request('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: 'load' }),
        signal: controller.signal
      });
      if (!result.ok) throw new Error('Verification failed');
      const data = await result.json();
      const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(atob(encoded));
      const email = claims.email.toLowerCase();
      if (!claims.exp || claims.exp <= Date.now() / 1000 + 60 || (data.user && data.user.email !== email)) {
        throw new Error('Invalid session');
      }
      const session = {
        idToken: token, exp: claims.exp, email,
        name: data.user?.name || email.split('@')[0],
        picture: data.user?.picture || ''
      };
      // The chat app scopes its own writes. Restore the account before it starts.
      for (const [key, value] of Object.entries(data.payload?.payload || {})) {
        Storage.prototype.setItem.call(localStorage, email + '::' + key, value);
      }
      Storage.prototype.setItem.call(localStorage, sessionKey, JSON.stringify(session));
      location.reload();
    } catch (error) {
      signingIn = false;
      showError(['SecurityError', 'QuotaExceededError'].includes(error.name)
        ? 'Allow site storage in your browser and try again.'
        : 'Couldn’t finish Google sign-in. Please try again.');
    } finally {
      clearTimeout(timeout);
    }
  }

  function renderButton() {
    try {
      const id = window.google.accounts.id;
      id.initialize({ client_id: container.dataset.clientId, callback: onCredential });
      id.renderButton(container, {
        theme: 'outline', size: 'large', shape: 'pill',
        width: Math.min(280, container.parentElement.clientWidth)
      });
    } catch {
      showError('Google couldn’t show the sign-in button. Try opening this page in Safari or Chrome.');
    }
  }

  const signedIn = hasSession();

  function loadGoogle() {
    if (!signedIn) {
      clearTimeout(timer);
      container.replaceChildren();
      retry.hidden = true;
      status.textContent = 'Loading Google sign-in…';
      timer = setTimeout(() => {
        showError('Google sign-in is taking longer than usual. Check your connection or open this page in Safari or Chrome.');
      }, 10000);
      if (window.google?.accounts?.id) return renderButton();
    }
    if (script) script.remove();
    script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    if (!signedIn) {
      script.onload = renderButton;
      script.onerror = () => showError('Couldn’t load Google sign-in. Check your connection and allow accounts.google.com.');
    }
    document.head.appendChild(script);
  }

  // Start independently of chat initialization. Calendar also needs Google's library.
  if (!signedIn) {
    gate.style.display = 'flex';
    retry.onclick = loadGoogle;
    new MutationObserver(() => {
      const button = container.querySelector('button, [role="button"], iframe');
      if (!signingIn && button && button.getBoundingClientRect().height > 0) {
        clearTimeout(timer);
        status.textContent = '';
        retry.hidden = true;
      }
    }).observe(container, { childList: true, subtree: true, attributes: true });
  }
  loadGoogle();
})();
