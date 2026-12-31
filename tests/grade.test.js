// Run: node --test tests/grade.test.js
// Tests the real grade() function extracted from index.html.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('function grade(g)');
const end = html.indexOf('\nlet mon;', start);
if (start < 0 || end < 0) throw new Error('Cannot locate grade() in index.html');
const gradeSource = html.slice(start, end);

function setup(day = '2026-12-31', prior = {}) {
  const ctx = { day,
    S: { st: {}, chk: {}, log: {}, plan: {}, ...prior },
    T: { list: [{ k: '86:1' }], i: 0, res: [0, 0, 0, 0] },
    today: () => ctx.day,
    plus: (d, n) => {
      const x = new Date(d + 'T12:00:00');
      x.setDate(x.getDate() + n);
      return x.toLocaleDateString('sv');
    },
    slot: d => d,
    dueDate: k => ctx.S.chk?.[k]?.due || ctx.S.plan?.[k] || null,
    secured: () => false,
    save: () => {},
    ask: () => {},
  };
  vm.runInNewContext(gradeSource + '\nthis.runGrade = grade;', ctx);
  return ctx;
}

test('first Excellent check creates and persists the journal array', () => {
  const c = setup();
  c.runGrade(0);
  assert.equal(c.S.log['86:1'].length, 1);
  assert.equal(c.S.log['86:1'][0].g, 0);
  assert.equal(c.S.chk['86:1'].n, 1);
});

test('first Good check is recorded', () => {
  const c = setup();
  c.runGrade(1);
  assert.equal(c.S.log['86:1'].length, 1);
  assert.equal(c.S.log['86:1'][0].g, 1);
});

test('first Requires repetition check is recorded as an error', () => {
  const c = setup();
  c.runGrade(2);
  assert.equal(c.S.log['86:1'].length, 1);
  assert.equal(c.S.log['86:1'][0].g, 2);
  assert.equal(c.S.chk['86:1'].e, 1);
});

test('first Not learned check is recorded as an error', () => {
  const c = setup();
  c.runGrade(3);
  assert.equal(c.S.log['86:1'].length, 1);
  assert.equal(c.S.log['86:1'][0].g, 3);
  assert.equal(c.S.chk['86:1'].e, 1);
});

test('two checks on the same day both remain in the journal', () => {
  const c = setup();
  c.runGrade(3);
  c.T.i = 0;
  c.runGrade(0);
  assert.equal(c.S.log['86:1'].length, 2);
  assert.deepEqual(Array.from(c.S.log['86:1'], h => h.g), [3, 0]);
  assert.equal(c.S.chk['86:1'].n, 2);
});

test('checks on different days are both recorded in chronological order', () => {
  const c = setup('2026-12-31');
  c.runGrade(0);
  c.T.i = 0;
  c.day = '2027-01-01';
  c.runGrade(1);
  assert.deepEqual(Array.from(c.S.log['86:1'], h => h.d), ['2026-12-31', '2027-01-01']);
  assert.deepEqual(Array.from(c.S.log['86:1'], h => h.g), [0, 1]);
});

test('an error after a successful check is recorded and clears the success run', () => {
  const c = setup('2026-12-31', {
    chk: { '86:1': { n: 1, e: 0, run: 1, ok: ['2026-12-30'], g: 0, d: '2026-12-30', due: '2026-12-31' } },
    st: { '86:1': 2 },
    log: { '86:1': [{ d: '2026-12-30', g: 0, due: '2027-01-06' }] },
  });
  c.runGrade(2);
  assert.equal(c.S.log['86:1'].length, 2);
  assert.equal(c.S.log['86:1'][1].g, 2);
  assert.equal(c.S.chk['86:1'].ok.length, 0);
  assert.equal(c.S.chk['86:1'].e, 1);
});
