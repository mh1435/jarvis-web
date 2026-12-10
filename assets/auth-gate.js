(function enforceGateImmediate() {
  try {
    var raw = localStorage.getItem('jarvis_google_session_v1');
    var sess = raw ? JSON.parse(raw) : null;
    var now = Math.floor(Date.now() / 1000);
    if (!sess || !sess.email || (sess.exp && sess.exp <= now + 60)) {
      document.getElementById('googleAuthGate').style.display = 'flex';
    }
  } catch (e) {
    document.getElementById('googleAuthGate').style.display = 'flex';
  }
})();
