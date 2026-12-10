const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const webPush = require('web-push');

const POLL_INTERVAL = 15_000;
const DELIVERY_WINDOW = 24 * 60 * 60_000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function parseReminder(input, now) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const say = typeof input.say === 'string' ? input.say.trim() : '';
  const at = Date.parse(input.at);
  if (!title || title.length > 140) throw invalid('Enter a title of 1–140 characters.');
  if (say.length > 800) throw invalid('Keep the spoken message under 800 characters.');
  if (typeof input.at !== 'string' || !Number.isFinite(at) || at <= now ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(input.at)) {
    throw invalid('Choose a future time with a time zone.');
  }
  const persona = input.persona;
  if (!persona || typeof persona.name !== 'string' || !persona.name.trim() || persona.name.length > 100 ||
      typeof persona.voiceId !== 'string' || !/^[\w-]{0,100}$/.test(persona.voiceId)) {
    throw invalid('Choose a valid persona.');
  }
  return { title, say, at, persona: { name: persona.name, voiceId: persona.voiceId } };
}

function parseSubscription(input) {
  let endpoint;
  try {
    endpoint = new URL(input?.endpoint);
  } catch {
    throw invalid('Invalid notification subscription.');
  }
  const allowed = [
    'fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com',
    'notify.windows.com', 'wns.windows.com'
  ];
  if (endpoint.protocol !== 'https:' || endpoint.port || endpoint.username || endpoint.password ||
      !allowed.some(host => endpoint.hostname === host || endpoint.hostname.endsWith('.' + host)) ||
      endpoint.href.length > 2048) {
    throw invalid('This browser notification provider is unsupported.');
  }
  const { p256dh, auth } = input.keys || {};
  if (typeof p256dh !== 'string' || !/^[\w-]{87}$/.test(p256dh) ||
      typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth)) {
    throw invalid('Invalid notification keys.');
  }
  return { endpoint: endpoint.href, keys: { p256dh, auth } };
}

function createReminderService({ directory, contact, sendNotification = webPush.sendNotification, clock = Date.now }) {
  const filename = path.join(directory, 'reminders.json');
  let database;
  try {
    database = JSON.parse(fs.readFileSync(filename, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    database = { accounts: {}, keys: webPush.generateVAPIDKeys() };
  }

  function update(mutator) {
    const next = structuredClone(database);
    const result = mutator(next);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = filename + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(temporary, filename);
    database = next;
    return result;
  }

  function accountFor(draft, email) {
    return draft.accounts[email] ??= { reminders: [], subscriptions: [] };
  }

  function dispatch(email, input) {
    const account = database.accounts[email];
    if (input.action === 'list') return { reminders: account?.reminders ?? [] };
    if (input.action === 'notificationStatus') {
      return { notificationsEnabled: Boolean(account?.subscriptions.some(item => item.endpoint === input.endpoint)) };
    }
    if (input.action === 'pushConfig') {
      // Persist VAPID keys before handing the public key to a device.
      if (!fs.existsSync(filename)) update(() => {});
      return { publicKey: database.keys.publicKey };
    }
    if (input.action === 'subscribe' || input.action === 'unsubscribe') {
      const subscription = parseSubscription(input.subscription);
      return update(draft => {
        const owner = accountFor(draft, email);
        if (input.action === 'subscribe') {
          const index = owner.subscriptions.findIndex(item => item.endpoint === subscription.endpoint);
          if (index >= 0) owner.subscriptions[index] = subscription;
          else {
            if (owner.subscriptions.length >= 10) throw invalid('Device limit reached.', 409);
            owner.subscriptions.push(subscription);
          }
          // A shared browser subscription belongs to the most recently enrolled account.
          for (const [otherEmail, otherAccount] of Object.entries(draft.accounts)) {
            if (otherEmail !== email) {
              otherAccount.subscriptions = otherAccount.subscriptions.filter(item => item.endpoint !== subscription.endpoint);
            }
          }
        } else {
          owner.subscriptions = owner.subscriptions.filter(item => item.endpoint !== subscription.endpoint);
        }
        return { notificationsEnabled: owner.subscriptions.some(item => item.endpoint === subscription.endpoint) };
      });
    }
    if (!['create', 'edit', 'cancel'].includes(input.action)) throw invalid('Unknown reminder action.');
    const now = clock();
    return update(draft => {
      const owner = accountFor(draft, email);
      if (input.action === 'create') {
        if (typeof input.requestId !== 'string' || !/^[\w-]{1,80}$/.test(input.requestId)) throw invalid('Missing request ID.');
        const existing = owner.reminders.find(item => item.requestId === input.requestId);
        if (existing) return { reminder: existing };
        if (owner.reminders.filter(item => item.status === 'scheduled').length >= 100) {
          throw invalid('Cancel an upcoming reminder before adding another.', 409);
        }
        const reminder = {
          id: randomUUID(), requestId: input.requestId, ...parseReminder(input, now),
          status: 'scheduled', attempts: 0, nextAttempt: 0
        };
        owner.reminders = owner.reminders.filter(item => item.status === 'scheduled' || now - item.at < 90 * DELIVERY_WINDOW);
        owner.reminders.push(reminder);
        return { reminder };
      }
      const reminder = owner.reminders.find(item => item.id === input.id);
      if (!reminder) throw invalid('Reminder not found.', 404);
      if (reminder.status !== 'scheduled' || reminder.at <= now) throw invalid('This reminder is already due or closed.', 409);
      if (input.action === 'cancel') reminder.status = 'cancelled';
      else Object.assign(reminder, parseReminder({ ...input, persona: reminder.persona }, now));
      return { reminder };
    });
  }

  let delivering = false;
  async function deliverDue() {
    if (delivering) return;
    delivering = true;
    try {
      const now = clock();
      for (const email of Object.keys(database.accounts)) {
        const ids = database.accounts[email].reminders
          .filter(item => item.status === 'scheduled' && item.at <= now && item.nextAttempt <= now)
          .map(item => item.id);
        for (const id of ids) {
          const account = database.accounts[email];
          const reminder = account.reminders.find(item => item.id === id);
          const invalidEndpoints = new Set();
          let accepted = false;
          let retry = false;
          const expired = now - reminder.at >= DELIVERY_WINDOW;
          if (!expired) {
            for (const subscription of account.subscriptions) {
              if (!database.accounts[email].subscriptions.some(item => item.endpoint === subscription.endpoint)) continue;
              try {
                await sendNotification(subscription, JSON.stringify({ id: reminder.id }), {
                  TTL: 3600,
                  topic: reminder.id.replaceAll('-', ''),
                  timeout: 5000,
                  vapidDetails: { subject: contact, ...database.keys }
                });
                accepted = true;
              } catch (error) {
                if (error.statusCode === 404 || error.statusCode === 410) invalidEndpoints.add(subscription.endpoint);
                else retry ||= !error.statusCode || error.statusCode === 429 || error.statusCode >= 500;
              }
            }
          }
          update(draft => {
            const owner = accountFor(draft, email);
            const item = owner.reminders.find(entry => entry.id === id);
            owner.subscriptions = owner.subscriptions.filter(subscription => !invalidEndpoints.has(subscription.endpoint));
            item.attempts++;
            if (accepted) item.status = 'sent';
            else if (retry && item.attempts < 5) item.nextAttempt = clock() + item.attempts * 60_000;
            else item.status = expired || !owner.subscriptions.length ? 'due' : 'failed';
          });
        }
      }
    } finally {
      delivering = false;
    }
  }

  function start() {
    const run = () => deliverDue().catch(error => console.error('Reminder scheduler:', error.code || error.name));
    run();
    const timer = setInterval(run, POLL_INTERVAL);
    timer.unref();
    return () => clearInterval(timer);
  }

  return { dispatch, deliverDue, start };
}

module.exports = { createReminderService };
