const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../assets/alarms.js'), 'utf8');

function device() {
  let now = Date.now();
  const shown = [];
  class Storage {
    getItem(key) { return this[key] || null; }
    setItem(key, value) { this[key] = value; }
  }
  const localStorage = new Storage();
  function load() {
    let timer;
    const elements = { alarmDialog: { showModal() { shown.push(elements.alarmTitle.textContent); } } };
    const alarms = vm.runInNewContext(source + '\nyumeAlarms', {
      Storage, localStorage, sessionForStorage: { email: 'user@example.test' },
      document: { getElementById: id => elements[id] ||= {}, addEventListener() {} },
      Date: class extends Date { static now() { return now; } },
      setTimeout(run, delay) { timer = { run, at: now + delay }; },
      clearTimeout() { timer = null; }
    });
    return {
      update: alarms.update,
      dismiss: elements.alarmDialog.onclose,
      advance(ms) { now += ms; if (timer && timer.at <= now) timer.run(); }
    };
  }
  return { load, shown, item: { id: 'a', title: 'Wake up', at: now + 60000, persona: { name: 'Gojo' } } };
}

test('editing moves an alarm and cancelling removes it', () => {
  const { load, shown, item } = device();
  const tab = load();
  tab.update([item]);
  const edited = { ...item, at: item.at + 60000 };
  tab.update([edited]);
  tab.advance(60000);
  assert.deepEqual(shown, []);
  tab.update([{ ...edited, status: 'cancelled' }]);
  tab.advance(60000);
  assert.deepEqual(shown, []);
});

test('recently due alarms survive reload, queue in order and appear only once', () => {
  const { load, shown, item } = device();
  load().advance(90000);
  const items = [
    { ...item, status: 'sent', id: 'b', at: item.at + 1000, title: 'Breakfast' },
    { ...item, status: 'due' },
    { ...item, status: 'due', id: 'c', at: item.at - 3600000, title: 'Old' }
  ];
  const tab = load();
  tab.update(items, true);
  assert.deepEqual(shown, ['Wake up']);
  tab.dismiss();
  assert.deepEqual(shown, ['Wake up', 'Breakfast']);
  load().update(items, true);
  assert.equal(shown.length, 2);
});
