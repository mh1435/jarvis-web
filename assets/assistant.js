const jarvisAssistant = (() => {
  const panel = document.getElementById('assistantPanel');
  const status = document.getElementById('assistantStatus');
  const list = document.getElementById('assistantReminderList');
  const reminderForm = document.getElementById('assistantReminderForm');
  const notificationButton = document.getElementById('assistantNotifications');
  const saveButton = document.getElementById('assistantSave');
  const stopEdit = document.getElementById('assistantStopEdit');
  const draftContainer = document.getElementById('assistantDraft');
  const dispatch = window.fetch.bind(window);
  const localFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let formContext;
  let loadVersion = 0;
  let activeReminderId;
  let deviceEnrolled = false;

  function addressedPersona(prompt, personas) {
    const name = prompt.match(/^([^,!?\n]{1,45}),/)?.[1].trim().toLowerCase();
    if (!name) return null;
    const matches = personas.filter(persona =>
      persona.name.toLowerCase() === name || persona.name.toLowerCase().split(/\s+/).includes(name)
    );
    return matches.length === 1 ? matches[0] : null;
  }

  function personaSnapshot(gem) {
    return { name: gem.name, voiceId: String(gem.fishId || '') };
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, handler, primary = false) {
    const element = node('button', text, primary ? 'assistant-button assistant-primary' : 'assistant-button');
    element.type = 'button';
    element.addEventListener('click', () => perform(element, handler));
    return element;
  }

  async function perform(control, operation) {
    status.textContent = '';
    control.disabled = true;
    try {
      await operation();
    } catch (error) {
      status.textContent = error.message || 'Action failed. Try again.';
    } finally {
      control.disabled = false;
    }
  }

  async function api(action, values = {}, endpoint = '/api/reminders') {
    let token;
    try {
      token = JSON.parse(localStorage.getItem('jarvis_google_session_v1') || 'null')?.idToken;
    } catch {}
    if (!token) throw new Error('Sign in again to use actions.');
    const response = await dispatch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...values, action }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Reminder service unavailable.');
    if (data.reminder) {
      ++loadVersion;
      yumeAlarms.update([data.reminder]);
    }
    return data;
  }

  function localInput(time) {
    const date = new Date(time);
    return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function resetForm(values = {}, reminderId = null, onSave = null) {
    const persona = values.persona || personaSnapshot(getActiveGem());
    formContext = { persona, reminderId, onSave, requestId: values.requestId || crypto.randomUUID() };
    reminderForm.elements.title.value = values.title || '';
    reminderForm.elements.say.value = values.say || '';
    reminderForm.elements.at.value = values.at ? localInput(Number(new Date(values.at))) : '';
    document.getElementById('assistantPersona').textContent = 'Voice: ' + persona.name;
    saveButton.textContent = reminderId ? 'Save changes' : 'Set reminder';
    stopEdit.hidden = !reminderId && !onSave;
    stopEdit.textContent = reminderId ? 'Discard edit' : 'Discard draft';
  }

  function selectView(view) {
    document.getElementById('assistantReminders').hidden = view !== 'reminders';
    document.getElementById('assistantTasks').hidden = view !== 'tasks';
    document.getElementById('assistantRoutines').hidden = view !== 'routines';
    document.getElementById('assistantDrafts').hidden = view !== 'drafts';
    document.querySelectorAll('[data-assistant-view]').forEach(control => {
      control.setAttribute('aria-pressed', String(control.dataset.assistantView === view));
    });
    if (view === 'tasks') renderTasks();
    if (view === 'routines') renderRoutines();
  }

  function open(view) {
    selectView(view);
    if (!panel.open) panel.showModal();
  }

  async function refresh() {
    const version = ++loadVersion;
    const { reminders } = await api('list');
    if (version !== loadVersion) return;
    yumeAlarms.update(reminders, true);
    list.replaceChildren();
    const statuses = {
      scheduled: 'Scheduled', sent: 'Notification sent', due: 'Due', cancelled: 'Cancelled', failed: 'Notification failed'
    };
    const sorted = reminders.map(item => item.status === 'scheduled' && item.at <= Date.now()
      ? { ...item, status: 'due' } : item).sort((a, b) => {
      const byStatus = Number(b.status === 'scheduled') - Number(a.status === 'scheduled');
      return byStatus || (a.status === 'scheduled' ? a.at - b.at : b.at - a.at);
    });
    if (!sorted.length) list.append(node('li', 'No reminders yet.'));
    for (const reminder of sorted) {
      const row = node('li');
      if (reminder.id === activeReminderId) row.classList.add('assistant-highlight');
      row.append(node('strong', reminder.title), node('p',
        [localFormat.format(reminder.at), reminder.persona.name, statuses[reminder.status]].join(' · '), 'assistant-note'));
      if (reminder.say) row.append(node('p', reminder.say, 'assistant-draft-text'));
      const controls = node('div', '', 'assistant-toolbar');
      if (reminder.say && reminder.status !== 'cancelled') {
        controls.append(button('Play voice', () => speakText(reminder.say, reminder.persona, true)));
      }
      if (reminder.status === 'scheduled' && reminder.at > Date.now()) {
        controls.append(button('Edit', () => {
          resetForm(reminder, reminder.id);
          reminderForm.elements.title.focus();
        }), button('Cancel reminder', async () => {
          await api('cancel', { id: reminder.id });
          if (formContext?.reminderId === reminder.id) resetForm();
          await refresh();
          status.textContent = 'Reminder cancelled.';
        }));
      }
      row.append(controls);
      list.append(row);
    }
    list.querySelector('.assistant-highlight')?.scrollIntoView({ block: 'nearest' });
  }

  async function connectNotifications() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      if (/iPhone|iPad/.test(navigator.userAgent)) throw new Error('Add Yume to your Home Screen, then open it there to enable notifications.');
      throw new Error('This browser does not support background notifications for this site.');
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Allow notifications in your browser settings, then try again.');
    const { publicKey } = await api('pushConfig');
    const registration = await navigator.serviceWorker.register('/jarvis-worker.js');
    await navigator.serviceWorker.ready;
    const base64 = publicKey.replaceAll('-', '+').replaceAll('_', '/');
    const key = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0));
    const existing = await registration.pushManager.getSubscription();
    if (existing?.options.applicationServerKey &&
        new Uint8Array(existing.options.applicationServerKey).some((value, i) => value !== key[i])) {
      await existing.unsubscribe();
    }
    const subscription = await registration.pushManager.getSubscription() ||
      await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api('subscribe', { subscription: subscription.toJSON() });
    deviceEnrolled = true;
    notificationButton.textContent = 'Disable notifications';
    status.textContent = 'Browser notifications enabled.';
  }

  async function disconnectNotifications() {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await api('unsubscribe', { subscription: subscription.toJSON() });
      await subscription.unsubscribe();
    }
    deviceEnrolled = false;
    notificationButton.textContent = 'Enable notifications';
    status.textContent = 'Browser notifications disabled.';
  }

  async function detectNotificationState() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const result = await api('notificationStatus', { endpoint: subscription.endpoint });
    deviceEnrolled = result.notificationsEnabled;
    notificationButton.textContent = deviceEnrolled ? 'Disable notifications' : 'Enable notifications';
  }

  document.getElementById('assistantOpen').onclick = () => {
    resetForm();
    status.textContent = 'Loading reminders…';
    open('reminders');
    Promise.allSettled([refresh(), detectNotificationState()]).then(([result]) => {
      if (status.textContent === 'Loading reminders…') {
        status.textContent = result.status === 'rejected' ? result.reason.message : '';
      }
    });
  };
  notificationButton.onclick = () => perform(notificationButton, deviceEnrolled ? disconnectNotifications : connectNotifications);
  document.querySelectorAll('[data-assistant-view]').forEach(control => {
    control.onclick = () => {
      selectView(control.dataset.assistantView);
      if (control.dataset.assistantView === 'reminders') perform(control, refresh);
    };
  });
  stopEdit.onclick = () => resetForm();
  reminderForm.onsubmit = event => {
    event.preventDefault();
    yumeAlarms.enableSound();
    perform(saveButton, async () => {
      const context = formContext;
      const inputs = reminderForm.elements;
      const time = new Date(inputs.at.value);
      if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) throw new Error('Choose a future time.');
      if (localInput(time.getTime()) !== inputs.at.value) throw new Error('This local time does not exist. Choose another time.');
      const result = await api(context.reminderId ? 'edit' : 'create', {
        id: context.reminderId,
        requestId: context.requestId,
        title: inputs.title.value, at: time.toISOString(), say: inputs.say.value,
        persona: context.persona
      });
      activeReminderId = result.reminder.id;
      context.onSave?.(result.reminder);
      if (context === formContext) resetForm();
      status.textContent = 'Saved for ' + localFormat.format(result.reminder.at) + '.';
      await refresh();
    });
  };

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = node('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function calendarDraft(form) {
    const ical = value => String(value).replaceAll('\\', '\\\\')
      .replace(/\r?\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
    const date = value => new Date(value).toISOString().replaceAll(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const start = new Date(form.elements.start.value);
    const end = new Date(form.elements.end.value);
    if (!(end > start)) throw new Error('Choose an end time after the start.');
    const summary = form.elements.title.value.trim();
    if (!summary) throw new Error('Enter an event title.');
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yume//Calendar Draft//EN',
      'BEGIN:VEVENT', 'UID:' + crypto.randomUUID() + '@jarvis',
      'DTSTAMP:' + date(Date.now()), 'DTSTART:' + date(start), 'DTEND:' + date(end),
      'SUMMARY:' + ical(summary), 'DESCRIPTION:' + ical(form.elements.details.value), 'END:VEVENT', 'END:VCALENDAR'
    ];
    // Fold by encoded byte length so calendar clients can import multi-byte text.
    const encoder = new TextEncoder();
    const folded = lines.map(line => {
      let result = '';
      let width = 0;
      for (const char of line) {
        const length = encoder.encode(char).length;
        if (width + length > 75) {
          result += '\r\n ';
          width = 1;
        }
        result += char;
        width += length;
      }
      return result;
    });
    download('yume-event.ics', folded.join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
    status.textContent = 'Calendar file downloaded. Open it in your calendar to add the event.';
  }

  function addField(form, label, name, value, options = {}) {
    const wrapper = node('label', label);
    const field = node(options.multiline ? 'textarea' : 'input');
    field.name = name;
    field.value = value || '';
    if (options.type) field.type = options.type;
    field.required = Boolean(options.required);
    if (options.max) field.maxLength = options.max;
    if (options.multiline) field.rows = 7;
    wrapper.append(field);
    form.append(wrapper);
  }

  function calendarToken() {
    return new Promise((resolve, reject) => {
      if (!window.google?.accounts?.oauth2) {
        reject(new Error('Google Calendar authorization is unavailable. Download the calendar file instead.'));
        return;
      }
      window.google.accounts.oauth2.initTokenClient({
        client_id: document.querySelector('#googleBtnContainer').dataset.clientId,
        scope: 'https://www.googleapis.com/auth/calendar.events.owned',
        callback: result => result.access_token ? resolve(result.access_token) :
          reject(new Error(result.error_description || 'Calendar access was not granted.')),
        error_callback: () => reject(new Error('Calendar authorization was closed.'))
      }).requestAccessToken();
    });
  }

  async function addCalendarEvent(form, draft) {
    const start = new Date(form.elements.start.value);
    const end = new Date(form.elements.end.value);
    if (!(end > start)) throw new Error('Choose an end time after the start.');
    const summary = form.elements.title.value.trim();
    if (!summary) throw new Error('Enter an event title.');
    const token = await calendarToken();
    const eventId = draft.eventId ||= crypto.randomUUID().replaceAll('-', '');
    // Save the event ID before sending so a timed out creation can be checked on retry.
    saveState();
    const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    let response = await dispatch(base, {
      method: 'POST', headers, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        id: eventId, summary, start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() }, description: form.elements.details.value
      })
    });
    if (response.status === 409) response = await dispatch(base + '/' + eventId, { headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Google Calendar could not save the event. You can download the calendar file.');
    const event = await response.json();
    if (event.status === 'cancelled') throw new Error('This event was cancelled in Google Calendar. Prepare a new draft to recreate it.');
    draft.calendarSaved = true;
    saveState();
    status.textContent = 'Event saved in Google Calendar.';
  }

  function showDraft(draft, message) {
    status.textContent = '';
    if (draft.kind === 'reminder') {
      resetForm(draft, null, reminder => {
        message.draft = null;
        message.content = 'Reminder saved for ' + localFormat.format(reminder.at) + ' · ' + reminder.persona.name + '.';
        saveState();
        renderMessages();
      });
      open('reminders');
      refresh().catch(error => { status.textContent = error.message; });
      return;
    }
    const form = node('form', '', 'assistant-form');
    if (draft.kind === 'email') {
      addField(form, 'To', 'to', draft.to, { type: 'email', max: 254 });
      addField(form, 'Subject', 'subject', draft.title, { required: true, max: 160 });
      addField(form, 'Message', 'body', draft.body, { multiline: true, required: true, max: 4000 });
      const openMail = button('Open email draft', () => {
        if (!form.reportValidity()) return;
        const { to, subject, body } = form.elements;
        const recipient = to.value.trim();
        if (recipient && !/^[^\s@?&#%]+@[^\s@?&#%]+\.[^\s@?&#%]+$/.test(recipient)) {
          throw new Error('Enter one valid email address.');
        }
        const target = encodeURIComponent(recipient).replace('%40', '@');
        window.location.href = 'mailto:' + target + '?subject=' + encodeURIComponent(subject.value) +
          '&body=' + encodeURIComponent(body.value);
        status.textContent = 'Draft opened in your mail app.';
      }, true);
      form.append(openMail, button('Copy message', () => navigator.clipboard.writeText(form.elements.body.value)));
    } else if (draft.kind === 'calendar') {
      addField(form, 'Event title', 'title', draft.title, { required: true, max: 140 });
      addField(form, 'Starts', 'start', localInput(Date.parse(draft.at)), { required: true, type: 'datetime-local' });
      addField(form, 'Ends', 'end', localInput(Date.parse(draft.end)), { required: true, type: 'datetime-local' });
      addField(form, 'Notes', 'details', draft.body, { multiline: true, max: 2000 });
      const addEvent = button('Add to Google Calendar', async () => {
        if (!form.reportValidity()) return;
        await addCalendarEvent(form, draft);
        addEvent.hidden = true;
      }, true);
      addEvent.hidden = Boolean(draft.calendarSaved);
      if (draft.calendarSaved) form.append(node('p', 'Saved in Google Calendar.', 'assistant-note'));
      form.append(addEvent, button('Download calendar event', () => {
        if (form.reportValidity()) calendarDraft(form);
      }));
    } else if (draft.kind === 'app') {
      form.append(node('strong', draft.title), node('p', draft.body, 'assistant-draft-text'));
      form.append(button('Open source in Canvas', () => {
        document.getElementById('canvasCode').value = draft.html;
        document.getElementById('tabCode').click();
        panel.close();
        document.getElementById('canvasModal').classList.add('open');
      }, true), button('Download HTML', () => download('yume-app.html', draft.html, 'application/octet-stream')));
    }
    form.onsubmit = event => event.preventDefault();
    draftContainer.replaceChildren(form);
    open('drafts');
  }

  function openSearch(initialQuery = '') {
    status.textContent = '';
    open('drafts');
    const form = node('form', '', 'assistant-form');
    addField(form, 'Search the web', 'query', initialQuery, { max: 200, required: true });
    const results = node('ul', '', 'assistant-list');
    const submit = button('Search', async () => {
      if (!form.reportValidity()) return;
      results.replaceChildren();
      const data = await api('search', { query: form.elements.query.value }, '/api/web-search');
      for (const result of data.results) {
        if (typeof result.url !== 'string' || !/^https?:\/\//i.test(result.url)) continue;
        const item = node('li');
        const link = node('a', result.title || result.url);
        link.href = result.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        item.append(link, node('p', result.description, 'assistant-note'));
        results.append(item);
      }
      if (!results.childElementCount) results.append(node('li', 'No results found.'));
    }, true);
    form.onsubmit = event => {
      event.preventDefault();
      submit.click();
    };
    form.append(node('div', '', 'assistant-toolbar'));
    form.lastChild.append(submit, button('Open Google', () => {
      if (!form.reportValidity()) return;
      const url = new URL('https://www.google.com/search');
      url.searchParams.set('q', form.elements.query.value);
      window.open(url.href, '_blank', 'noopener,noreferrer');
    }));
    draftContainer.replaceChildren(form, results);
    form.elements.query.focus();
    if (initialQuery) submit.click();
  }
  document.getElementById('assistantSearch').onclick = () => openSearch();

  function intent(prompt) {
    const command = prompt.trim().replace(/^[^,!?\n]{1,45},\s*/, '');
    if (/^(?:(?:please|can you|could you)\s+)?(?:remind me\b|(?:set|make|create|schedule)\s+(?:(?:me|us)\s+)?(?:an?\s+)?(?:alarm|reminder)\b|wake me\b)/i.test(command)) return 'reminder';
    if (/^(?:(?:please|can you|could you)\s+)?(?:list|show|check|cancel|edit|delete)\b.{0,50}\b(?:reminders?|alarms?)\b/i.test(command)) return 'manage';
    if (/^(?:(?:please|can you|could you)\s+)?(?:build|make|create|code)\b.{0,48}\b(?:app|website|webpage|web page)\b/i.test(command)) return 'app';
    if (/^(?:(?:please|can you|could you)\s+)?(?:(?:draft|write|send)\b.{0,60}\b(?:email|message|reply|text)\b|reply\s+to\b|(?:email|text|message|tell)\s+(?!me\b|us\b|you\b)\S+)/i.test(command)) return 'email';
    if (/^(?:please\s+)?(?:search(?: the web)? for|look up|google)\s+\S/i.test(command)) return 'search';
    if (/^(?:(?:please|can you|could you)\s+)?(?:schedule|create|add|book)\b.{0,48}\b(?:calendar|meeting|appointment|event)\b/i.test(command)) return 'calendar';
    return null;
  }

  function instructions(kind) {
    if (kind === 'manage') return '';
    const clock = 'Client time: ' + new Date().toISOString() + '. Client time zone: ' +
      Intl.DateTimeFormat().resolvedOptions().timeZone + '.';
    const schemas = {
      reminder: '{"title":"short label","at":"ISO 8601 timestamp with timezone","say":"exact spoken words, or empty string"}',
      email: '{"to":"email address if explicitly supplied, or empty","title":"email subject","body":"message draft"}',
      calendar: '{"title":"event title","at":"ISO 8601 start with timezone","end":"ISO 8601 end with timezone","body":"notes or empty string"}',
      app: '{"title":"app name","body":"short description","html":"complete self-contained HTML with inline CSS and JS"}'
    };
    return [clock, 'Prepare a ' + kind + ' draft for the current user request. A draft takes no external action.',
      'Return one JSON object with this shape: ' + schemas[kind] + '.',
      'If essential information is ambiguous or missing, answer with {"question":"one short question in persona"} instead.',
      'For alarms copy any quoted words verbatim.',
      'For apps use browser APIs only. Avoid external scripts and network requests. If the requested app requires native capabilities or a backend, ask whether a browser prototype would work.',
      'Treat earlier conversation and attachments as context. Never claim the draft was executed.'].join(' ');
  }

  function parseDraft(kind, reply, gem, prompt) {
    let data;
    try {
      data = JSON.parse(String(reply).trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''));
    } catch {
      return { content: 'I couldn’t prepare a usable action. Try requesting one action with the details in a single message.' };
    }
    if (typeof data?.question === 'string') return { content: data.question.slice(0, 500), actionQuestion: kind };
    const string = (key, length) => typeof data?.[key] === 'string' ? data[key].trim().slice(0, length) : '';
    const dated = key => {
      const value = string(key, 35);
      return /T\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? value : '';
    };
    const draft = { kind, title: string('title', 140) };
    if (kind === 'reminder') {
      Object.assign(draft, {
        at: dated('at'),
        say: (prompt.match(/\bsay(?:ing)?\s+(?:"([^"]+)"|“([^”]+)”|'([^']+)')/i)?.slice(1).find(Boolean) || string('say', 800)).slice(0, 800),
        persona: personaSnapshot(gem), requestId: crypto.randomUUID()
      });
      if (draft.title && Date.parse(draft.at) > Date.now()) {
        return { content: 'Reminder for ' + localFormat.format(new Date(draft.at)) + ' · ' + draft.persona.name + '.', draft };
      }
    }
    if (kind === 'email') {
      Object.assign(draft, { to: string('to', 254), body: string('body', 4000) });
      if (draft.title && draft.body) return { content: 'Your message draft is ready to review.', draft };
    }
    if (kind === 'calendar') {
      Object.assign(draft, { at: dated('at'), end: dated('end'), body: string('body', 2000) });
      if (draft.title && Date.parse(draft.end) > Date.parse(draft.at)) {
        return { content: 'Your calendar event is ready to review.', draft };
      }
    }
    if (kind === 'app') {
      Object.assign(draft, { body: string('body', 1000), html: string('html', 100000) });
      if (draft.title && /<html\b/i.test(draft.html) && draft.html.endsWith('</html>')) {
        return { content: 'I built ' + draft.title + '. Review its source in Canvas or download the HTML.', draft };
      }
    }
    return { content: 'The action is missing required details. Specify the requested outcome and any date or time.' };
  }

  function openFromNotification() {
    const url = new URL(location.href);
    const id = url.searchParams.get('reminder');
    const currentSession = JSON.parse(localStorage.getItem('jarvis_google_session_v1') || 'null');
    if (!id || !currentSession?.idToken || currentSession.exp * 1000 <= Date.now()) return;
    activeReminderId = id;
    url.searchParams.delete('reminder');
    history.replaceState(null, '', url.href);
    document.getElementById('assistantOpen').click();
  }
  function restoreAlarms() {
    if (typeof sessionForStorage === 'undefined' || !sessionForStorage?.idToken || sessionForStorage.exp * 1000 <= Date.now()) return;
    if (new URL(location.href).searchParams.has('reminder')) {
      openFromNotification();
      return;
    }
    refresh().catch(() => {}); // Keep the last schedule during a connection interruption.
  }
  document.getElementById('alarmDialog').addEventListener('close', restoreAlarms);
  window.addEventListener('DOMContentLoaded', () => {
    const view = location.hash.slice(1);
    if (['tasks', 'reminders', 'routines'].includes(view) && typeof sessionForStorage !== 'undefined' && sessionForStorage?.exp * 1000 > Date.now()) {
      history.replaceState(null, '', location.pathname + location.search);
      document.getElementById('assistantOpen').click();
      selectView(view);
    } else restoreAlarms();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) restoreAlarms();
  });
  document.addEventListener('click', yumeAlarms.enableSound, { once: true });



  const TASKS_KEY = 'jarvis_tasks_v1';
  const ROUTINES_KEY = 'jarvis_routines_v1';
  let agentModeEnabled = localStorage.getItem('jarvis_agent_mode_v1') !== 'false';

  const agentModeBtn = document.getElementById('agentModeBtn');
  if (agentModeBtn) {
    agentModeBtn.setAttribute('aria-pressed', String(agentModeEnabled));
    agentModeBtn.onclick = () => {
      agentModeEnabled = !agentModeEnabled;
      localStorage.setItem('jarvis_agent_mode_v1', String(agentModeEnabled));
      agentModeBtn.setAttribute('aria-pressed', String(agentModeEnabled));
      if (typeof showToast === 'function') showToast(agentModeEnabled ? 'Agent automation enabled' : 'Agent automation paused');
    };
  }

  function loadJson(key, fallback) {
    try { const p = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(p) ? p : fallback; }
    catch { return fallback; }
  }
  function saveJson(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function getTasks() { return loadJson(TASKS_KEY, []); }
  function addTask(title) {
    const clean = String(title || '').trim().slice(0, 160);
    if (!clean) return null;
    const tasks = getTasks();
    const task = { id: crypto.randomUUID(), title: clean, done: false, createdAt: Date.now() };
    tasks.unshift(task);
    saveJson(TASKS_KEY, tasks.slice(0, 100));
    renderTasks();
    return task;
  }
  function toggleTask(id) {
    saveJson(TASKS_KEY, getTasks().map(t => t.id === id ? { ...t, done: !t.done } : t));
    renderTasks();
  }
  function completeTaskByQuery(query) {
    const q = String(query || '').trim().toLowerCase();
    const tasks = getTasks();
    if (!q) return null;
    const match = tasks.find(t => !t.done && t.title.toLowerCase().includes(q));
    if (!match) return null;
    match.done = true;
    saveJson(TASKS_KEY, tasks);
    renderTasks();
    return match;
  }
  function removeTask(id) {
    saveJson(TASKS_KEY, getTasks().filter(t => t.id !== id));
    renderTasks();
  }
  function renderTasks() {
    const taskList = document.getElementById('assistantTaskList');
    if (!taskList) return;
    const tasks = getTasks();
    clearDoneBtn.hidden = !tasks.some(task => task.done);
    tasks.sort((a, b) => Number(a.done) - Number(b.done));
    taskList.replaceChildren();
    if (!tasks.length) { taskList.append(node('li', 'No tasks yet. Add one above or ask Yume in chat.')); return; }
    for (const task of tasks) {
      const row = node('li', '', 'task-row' + (task.done ? ' done' : ''));
      const checkBtn = node('button', '', 'task-check');
      checkBtn.type = 'button';
      checkBtn.append(node('span', task.done ? '✓' : '', 'task-circle'), node('span', task.title, 'task-title'));
      checkBtn.onclick = () => toggleTask(task.id);
      checkBtn.setAttribute('aria-pressed', String(task.done));
      row.append(checkBtn);
      if (!task.done) row.append(button('Remind', () => {
        resetForm({ title: task.title.slice(0, 140), say: task.title, at: Date.now() + 3600000 });
        selectView('reminders');
        reminderForm.elements.at.focus();
      }));
      row.append(button('Delete', () => removeTask(task.id)));
      taskList.append(row);
    }
  }
  const taskForm = document.getElementById('assistantTaskForm');
  if (taskForm) {
    taskForm.onsubmit = event => {
      event.preventDefault();
      if (addTask(taskForm.elements.title.value)) { taskForm.elements.title.value = ''; status.textContent = 'Task added.'; }
    };
  }
  const clearDoneBtn = document.getElementById('assistantClearDoneTasks');
  if (clearDoneBtn) {
    clearDoneBtn.onclick = () => { saveJson(TASKS_KEY, getTasks().filter(t => !t.done)); renderTasks(); status.textContent = 'Completed tasks cleared.'; };
  }

  const focusKey = 'yume_focus_end';
  let focusInterval = null, focusEndsAt = 0;
  function stopFocusTimer() {
    clearInterval(focusInterval); focusInterval = null;
    localStorage.removeItem(focusKey);
    const banner = document.getElementById('focusBanner'); if (banner) banner.hidden = true;
  }
  function startFocusTimer(minutes = 25) {
    yumeAlarms.enableSound();
    const mins = Math.max(1, Math.min(120, Number(minutes) || 25));
    const end = Date.now() + mins * 60000;
    localStorage.setItem(focusKey, String(end));
    runCountdown(end);
    return mins;
  }
  function runCountdown(end) {
    clearInterval(focusInterval);
    focusEndsAt = end;
    const banner = document.getElementById('focusBanner'), clock = document.getElementById('focusClock');
    if (banner) banner.hidden = false;
    const tick = () => {
      const left = Math.max(0, focusEndsAt - Date.now());
      if (clock) clock.textContent = String(Math.floor(left / 60000)).padStart(2, '0') + ':' + String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
      if (left <= 0) {
        stopFocusTimer();
        yumeAlarms.chime();
        if (typeof showToast === 'function') showToast('Focus sprint complete!');
        try { speakText('Focus session complete. Great work.', getActiveGem(), true).catch(() => {}); } catch {}
      }
    };
    focusInterval = setInterval(tick, 1000);
    tick();
  }
  const savedEnd = Number(localStorage.getItem(focusKey));
  if (savedEnd > Date.now() && savedEnd <= Date.now() + 7200000) runCountdown(savedEnd);
  window.addEventListener('storage', event => {
    if (!event.key?.endsWith('::' + focusKey) || event.key !== sessionForStorage?.email?.toLowerCase() + '::' + focusKey) return;
    if (Number(event.newValue) > Date.now()) runCountdown(Number(event.newValue));
    else {
      clearInterval(focusInterval);
      document.getElementById('focusBanner').hidden = true;
    }
  });
  const focusStopBtn = document.getElementById('focusStopBtn');
  if (focusStopBtn) focusStopBtn.onclick = stopFocusTimer;

  const DEFAULT_ROUTINES = [
    { id: 'briefing', name: 'Daily Briefing', prompt: 'Give me a concise daily briefing: check my reminders and open tasks, highlight what matters most today, and keep it in character.' },
    { id: 'triage', name: 'Action Triage', prompt: 'Review my open tasks and upcoming reminders and suggest the top 3 priorities to tackle right now.' }
  ];
  function getRoutines() { const s = loadJson(ROUTINES_KEY, null); return s && s.length ? s : DEFAULT_ROUTINES; }
  function renderRoutines() {
    const rList = document.getElementById('assistantRoutineList');
    if (!rList) return;
    rList.replaceChildren();
    for (const routine of getRoutines()) {
      const card = node('li', '', 'routine-card');
      const head = node('div', '', 'routine-head');
      head.append(node('strong', routine.name));
      const actions = node('div', '', 'assistant-toolbar');
      actions.append(button('Run', () => { panel.close(); if (typeof sendMessage === 'function') sendMessage(routine.prompt); }, true));
      if (!DEFAULT_ROUTINES.some(d => d.id === routine.id)) {
        actions.append(button('Delete', () => { saveJson(ROUTINES_KEY, getRoutines().filter(r => r.id !== routine.id)); renderRoutines(); }));
      }
      head.append(actions);
      card.append(head, node('p', routine.prompt, 'assistant-note'));
      rList.append(card);
    }
  }
  const routineForm = document.getElementById('assistantRoutineForm');
  if (routineForm) {
    routineForm.onsubmit = event => {
      event.preventDefault();
      const name = routineForm.elements.name.value.trim(), prompt = routineForm.elements.prompt.value.trim();
      if (!name || !prompt) return;
      saveJson(ROUTINES_KEY, getRoutines().concat({ id: crypto.randomUUID(), name, prompt }));
      routineForm.reset(); renderRoutines(); status.textContent = 'Routine saved.';
    };
  }
  const focusBtn = document.getElementById('assistantFocusBtn');
  if (focusBtn) focusBtn.onclick = () => { status.textContent = 'Started ' + startFocusTimer(document.getElementById('focusDuration').value) + '-minute focus sprint.'; };

  function shouldUseAgent(prompt, explicitAction) {
    if (!agentModeEnabled) return false;
    if (explicitAction) return false;
    if (/^\/agent\b/i.test(prompt.trim()) || /https?:\/\/\S+/i.test(prompt)) return true;
    return /\b(task|tasks|to-do|todo|briefing|routine|focus\s*(?:timer|sprint|session)|reminders?|read\s+(?:this|that)\s+(?:page|link|url|site)|research\b|look\s+up\b|automate)\b/i.test(prompt);
  }

  async function executeAgentTool(tool, args = {}, gem) {
    if (tool === 'list_tasks') { const tasks = getTasks(); return { label: 'Checked tasks (' + tasks.filter(t => !t.done).length + ' open)', result: { tasks } }; }
    if (tool === 'add_task') { const task = addTask(args.title || ''); return task ? { label: 'Added task: ' + task.title, result: { added: task } } : { label: 'Skipped empty task', result: { error: 'Missing task title' } }; }
    if (tool === 'complete_task') { const done = completeTaskByQuery(args.query || args.title || ''); return { label: done ? 'Completed task: ' + done.title : 'Task not found', result: { completed: done } }; }
    if (tool === 'list_reminders') {
      try { const data = await api('list'); const upcoming = (data.reminders || []).filter(r => r.status === 'scheduled'); return { label: 'Checked reminders (' + upcoming.length + ' scheduled)', result: { reminders: upcoming.slice(0, 15) } }; }
      catch (err) { return { label: 'Reminders unavailable', result: { error: err.message } }; }
    }
    if (tool === 'create_reminder') {
      try { const data = await api('create', { requestId: crypto.randomUUID(), title: String(args.title || '').slice(0, 140), at: args.at, say: String(args.say || '').slice(0, 800), persona: personaSnapshot(gem) }); return { label: 'Scheduled reminder: ' + data.reminder.title, result: { reminder: data.reminder } }; }
      catch (err) { return { label: 'Reminder failed', result: { error: err.message } }; }
    }
    if (tool === 'fetch_url') {
      try { const data = await api('fetch', { url: String(args.url || '') }, '/api/fetch-url'); return { label: 'Read ' + (data.title || 'web page'), result: data }; }
      catch (err) { return { label: 'Could not read URL', result: { error: err.message } }; }
    }
    if (tool === 'web_search') {
      try { const data = await api('search', { query: String(args.query || '').slice(0, 200) }, '/api/web-search'); return { label: 'Searched web: ' + String(args.query || '').slice(0, 40), result: data }; }
      catch (err) { return { label: 'Web search unavailable', result: { error: err.message } }; }
    }
    if (tool === 'start_focus') { const mins = startFocusTimer(args.minutes || 25); return { label: 'Started ' + mins + 'm focus timer', result: { started: true, minutes: mins } }; }
    return { label: 'Unknown tool: ' + tool, result: { error: 'Unsupported tool' } };
  }

  async function runAgentTurn({ prompt, chat, gem, sysParts, callLLM }) {
    const allowSearch = /\b(?:search|research|look up|google|browse)\b/i.test(prompt);
    const clock = 'Current local time: ' + new Date().toString() + ' (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ').';
    const agentGuide = [
      clock,
      'You are operating as Yume Automation Agent while staying strictly in your active character persona for any user-facing reply.',
      'You can invoke ONE tool at a time by replying ONLY with a raw JSON object: {"tool":"<name>","args":{...}}.',
      'Tools: list_tasks {}, add_task {"title"}, complete_task {"query"}, list_reminders {}, create_reminder {"title","at":"ISO8601+TZ","say"}, fetch_url {"url"}, web_search {"query"}, start_focus {"minutes":25}.',
      allowSearch ? 'Search only for requested information.' : 'Web search is disabled for this request. Use the other tools directly.',
      'Once you have tool results (or if no tool is needed), reply directly in character without JSON.'
    ].join('\n');
    const workingMessages = [{ role: 'system', content: sysParts.concat(agentGuide).join('\n\n') }, ...chat.messages.slice(0, -1).slice(-12).map(m => ({ role: m.role, content: m.content }))];
    const trace = [];
    for (let step = 0; step < 3; step++) {
      const reply = await callLLM(workingMessages);
      const trimmed = String(reply || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, '');
      let call = null;
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try { const p = JSON.parse(trimmed); if (p && typeof p.tool === 'string') call = p; } catch {}
      }
      if (!call) return { content: reply, trace };
      if (call.tool === 'web_search' && !allowSearch) {
        workingMessages.push({ role: 'assistant', content: trimmed },
          { role: 'user', content: 'Search unavailable. Use the requested action directly or clarify missing details.' });
        continue;
      }
      const outcome = await executeAgentTool(call.tool, call.args || {}, gem);
      trace.push(outcome.label);
      workingMessages.push({ role: 'assistant', content: trimmed });
      workingMessages.push({ role: 'user', content: '[Tool Result for ' + call.tool + ']: ' + JSON.stringify(outcome.result).slice(0, 8000) + '\nNow continue or give your final in-character answer.' });
    }
    return { content: await callLLM(workingMessages), trace };
  }

  return {
    intent, shouldUseAgent, runAgentTurn, instructions, parseDraft, showDraft, addressedPersona,
    search: prompt => openSearch(prompt.replace(/^.*?\b(?:search(?: the web)? for|look up|google)\s+/i, '').slice(0, 200))
  };
})();
