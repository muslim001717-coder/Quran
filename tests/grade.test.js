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

function setup(day = '2026-12-31', prior = {}, secureFn = () => false) {
  const ctx = {
    day,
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
    secured: secureFn,
    save: () => {},
    ask: () => {},
  };
  vm.runInNewContext(gradeSource + '\nthis.runGrade = grade;', ctx);
  return ctx;
}
function rate(c, g, day) {
  if (day) c.day = day;
  c.T.i = 0;
  c.runGrade(g);
  return c.S.chk['86:1'];
}

test('first Excellent sets a 7-day interval', () => {
  const c = setup(); const x = rate(c, 0);
  assert.equal(x.due, '2027-01-07'); assert.deepEqual(Array.from(x.ok), ['2026-12-31']);
});
test('first Good sets a 3-day interval', () => {
  const c = setup(); assert.equal(rate(c, 1).due, '2027-01-03');
});
test('first Requires repetition schedules tomorrow', () => {
  const c = setup(); assert.equal(rate(c, 2).due, '2027-01-01');
  assert.equal(c.S.st['86:1'], 3);
});
test('first Not learned schedules another check today', () => {
  const c = setup(); assert.equal(rate(c, 3).due, '2026-12-31');
  assert.equal(c.S.st['86:1'], 0);
});
test('early Excellent is journaled but does not change status, streak or due date', () => {
  const c = setup('2026-12-31', {
    st: {'86:1': 2},
    chk: {'86:1': {n:1,e:0,run:1,ok:['2026-12-30'],g:0,d:'2026-12-30',due:'2027-01-07'}},
    log: {'86:1': [{d:'2026-12-30',g:0,due:'2027-01-07'}]},
  });
  const x = rate(c, 0);
  assert.equal(x.due, '2027-01-07'); assert.equal(x.run, 1);
  assert.deepEqual(Array.from(x.ok), ['2026-12-30']);
  assert.equal(c.S.log['86:1'].length, 2);
});
test('early Good is journaled but does not shorten or extend the interval', () => {
  const c = setup('2026-12-31', {
    st: {'86:1': 2},
    chk: {'86:1': {n:1,e:0,run:2,ok:['2026-12-20','2026-12-23'],g:0,d:'2026-12-23',due:'2027-01-06'}},
    log: {'86:1': [{d:'2026-12-23',g:0,due:'2027-01-06'}]},
  });
  const x = rate(c, 1);
  assert.equal(x.due, '2027-01-06'); assert.equal(x.run, 2);
});
test('success on due date advances Excellent interval to 14 days', () => {
  const c = setup('2027-01-07', {
    st: {'86:1': 2},
    chk: {'86:1': {n:1,e:0,run:1,ok:['2026-12-31'],g:0,d:'2026-12-31',due:'2027-01-07'}},
    log: {'86:1': [{d:'2026-12-31',g:0,due:'2027-01-07'}]},
  });
  const x = rate(c, 0);
  assert.equal(x.due, '2027-01-21'); assert.equal(x.run, 2);
});
test('success after a missed due date is accepted and schedules from today', () => {
  const c = setup('2027-01-10', {
    st: {'86:1': 2},
    chk: {'86:1': {n:1,e:0,run:1,ok:['2026-12-31'],g:0,d:'2026-12-31',due:'2027-01-07'}},
    log: {'86:1': [{d:'2026-12-31',g:0,due:'2027-01-07'}]},
  });
  assert.equal(rate(c, 0).due, '2027-01-24');
});
test('repeated checks on one day do not advance the streak or move due date', () => {
  const c = setup(); rate(c, 0); const due = c.S.chk['86:1'].due;
  rate(c, 0);
  assert.equal(c.S.chk['86:1'].run, 1); assert.equal(c.S.chk['86:1'].due, due);
  assert.equal(c.S.log['86:1'].length, 2);
});
test('repeated same-day errors keep one-day recovery due and reset successes', () => {
  const c = setup(); rate(c, 0); rate(c, 3);
  const due = c.S.chk['86:1'].due;
  rate(c, 3);
  assert.equal(due, '2026-12-31'); assert.equal(c.S.chk['86:1'].due, '2027-01-01');
  assert.equal(c.S.chk['86:1'].run, 0); assert.equal(c.S.chk['86:1'].ok.length, 0);
});
test('different-day repeated errors keep resetting the success streak', () => {
  const c = setup(); rate(c, 0); rate(c, 2, '2027-01-01');
  rate(c, 3, '2027-01-02');
  assert.equal(c.S.chk['86:1'].due, '2027-01-02');
  assert.equal(c.S.chk['86:1'].ok.length, 0);
  assert.equal(c.S.chk['86:1'].e, 2);
});
test('success on the due day after an error starts recovery with a short interval', () => {
  const c = setup(); rate(c, 3);
  const x = rate(c, 0, '2027-01-01');
  assert.equal(c.S.st['86:1'], 2); assert.equal(x.run, 1);
  assert.equal(x.due, '2027-01-04'); assert.deepEqual(Array.from(x.ok), ['2027-01-01']);
});
test('second successful day after recovery uses the normal next interval', () => {
  const c = setup(); rate(c, 3);
  rate(c, 0, '2027-01-01');
  const x = rate(c, 0, '2027-01-04');
  assert.equal(x.run, 2); assert.equal(x.due, '2027-01-18');
});
test('success after error on the same day is logged but cannot count as recovery', () => {
  const c = setup(); rate(c, 3);
  const due = c.S.chk['86:1'].due;
  const x = rate(c, 0);
  assert.equal(x.due, due); assert.equal(x.run, 0);
  assert.equal(c.S.st['86:1'], 0); assert.equal(x.ok.length, 0);
  assert.deepEqual(Array.from(c.S.log['86:1'], h => h.g), [3, 0]);
});
test('a later error after recovery clears the recovery streak again', () => {
  const c = setup(); rate(c, 3); rate(c, 0, '2027-01-01');
  const x = rate(c, 2, '2027-01-02');
  assert.equal(x.run, 0); assert.equal(x.ok.length, 0);
  assert.equal(x.due, '2027-01-03'); assert.equal(c.S.st['86:1'], 3);
});

test('early first check of a planned new verse preserves its planned date', () => {
  const c = setup('2026-12-31', { plan: {'86:1':'2027-01-02'} });
  const x = rate(c, 0);
  assert.equal(c.S.plan['86:1'], '2027-01-02');
  assert.equal(x.run, 0); assert.equal(x.ok.length, 0);
  assert.equal(c.S.st['86:1'], undefined);
});

test('early Requires repetition still shortens a future interval to tomorrow', () => {
  const c = setup('2026-12-31', {
    st: {'86:1': 2},
    chk: {'86:1': {n:2,e:0,run:2,ok:['2026-12-20','2026-12-23'],g:0,d:'2026-12-23',due:'2027-01-10'}},
    log: {'86:1': [{d:'2026-12-20',g:0,due:'2026-12-23'},{d:'2026-12-23',g:0,due:'2027-01-10'}]},
  });
  const x = rate(c, 2);
  assert.equal(x.due, '2027-01-01'); assert.equal(x.run, 0);
  assert.equal(x.ok.length, 0); assert.equal(c.S.st['86:1'], 3);
});
test('early Not learned shortens a future interval to today', () => {
  const c = setup('2026-12-31', {
    st: {'86:1': 2},
    chk: {'86:1': {n:2,e:0,run:2,ok:['2026-12-20','2026-12-23'],g:0,d:'2026-12-23',due:'2027-01-10'}},
    log: {'86:1': [{d:'2026-12-20',g:0,due:'2026-12-23'},{d:'2026-12-23',g:0,due:'2027-01-10'}]},
  });
  const x = rate(c, 3);
  assert.equal(x.due, '2026-12-31'); assert.equal(x.run, 0);
  assert.equal(x.ok.length, 0); assert.equal(c.S.st['86:1'], 0);
});
test('Good recovery after an error starts with a 2-day interval', () => {
  const c = setup(); rate(c, 3);
  const x = rate(c, 1, '2027-01-01');
  assert.equal(x.run, 1); assert.equal(x.due, '2027-01-03');
  assert.equal(c.S.st['86:1'], 2);
});

test('calendar shows an early check as done today and keeps the unchanged due date', () => {
  const dayStart = html.indexOf('function day(d)');
  const dayEnd = html.indexOf('\nfunction cal(', dayStart);
  const ctx = {
    S: {
      log: {'86:1': [{d:'2026-12-31',g:0,due:'2027-01-07',plan:'2027-01-07'}]},
      chk: {'86:1': {g:0,d:'2026-12-31',due:'2027-01-07'}},
      plan: {},
    },
    today: () => '2026-12-31',
    dueKeys: () => [],
  };
  vm.runInNewContext(html.slice(dayStart, dayEnd) + '\nthis.runDay = day;', ctx);
  const today = ctx.runDay('2026-12-31');
  const dueDay = ctx.runDay('2027-01-07');
  assert.deepEqual(Array.from(today.done), ['86:1']);
  assert.deepEqual(Array.from(today.plan), []);
  assert.deepEqual(Array.from(dueDay.plan), ['86:1']);
});

test('calendar moves an error recovery repetition to its new due date', () => {
  const dayStart = html.indexOf('function day(d)');
  const dayEnd = html.indexOf('\nfunction cal(', dayStart);
  const ctx = {
    S: {
      log: {'86:1': [{d:'2026-12-31',g:2,due:'2027-01-01',plan:'2027-01-10'}]},
      chk: {'86:1': {g:2,d:'2026-12-31',due:'2027-01-01'}},
      plan: {},
    },
    today: () => '2026-12-31',
    dueKeys: () => ['86:1'],
  };
  vm.runInNewContext(html.slice(dayStart, dayEnd) + '\nthis.runDay = day;', ctx);
  assert.deepEqual(Array.from(ctx.runDay('2026-12-31').done), ['86:1']);
  assert.deepEqual(Array.from(ctx.runDay('2027-01-01').plan), ['86:1']);
});

test('manual change from secured to Studying clears the secure streak', () => {
  const secStart = html.indexOf('const secured=');
  const secEnd = html.indexOf('\nconst level=', secStart);
  const manStart = html.indexOf('function manual(');
  const manEnd = html.indexOf('\nconst dueKeys=', manStart);
  const ctx = {
    S: {
      st: {'86:1': 2},
      chk: {'86:1': {g:0,run:3,ok:['2026-12-01','2026-12-08','2026-12-22'],due:'2027-01-21'}},
      log: {}, plan: {}, last: {h:'86:1'},
    },
    today: () => '2026-12-31',
    save: () => {},
    schedule: () => {},
    dueDate: () => '2027-01-21',
    span: l => l.length ? (Date.parse(l.at(-1))-Date.parse(l[0]))/86400000 : 0,
  };
  vm.runInNewContext(html.slice(secStart, secEnd) + '\n' + html.slice(manStart, manEnd) +
    '\nthis.api = {secured, manual};', ctx);
  assert.equal(ctx.api.secured('86:1'), true);
  ctx.api.manual('86:1', 1);
  assert.equal(ctx.api.secured('86:1'), false);
  assert.deepEqual(Array.from(ctx.S.chk['86:1'].ok), []);
  assert.equal(ctx.S.chk['86:1'].run, 0);
  ctx.api.manual('86:1', 2);
  assert.equal(ctx.api.secured('86:1'), false);
});

function runDayPlan(state, day) {
  const start = html.indexOf('function dayPlan()');
  const end = html.indexOf('\nfunction counts()', start);
  const ctx = {
    S: state,
    today: () => day,
    dueKeys: () => Object.keys(state.chk || {}).filter(k => state.chk[k].due && state.chk[k].due <= day),
    isDue: k => { const d = state.chk?.[k]?.due || state.plan?.[k]; return !!d && d <= day; },
    isNew: k => !state.chk?.[k] && !state.plan?.[k] && (state.st[k] || 0) < 2,
    seen: k => !!state.log?.[k]?.some(h => h.d === day),
    secured: () => false,
    uniq: a => [...new Set(a)],
    save: () => {},
  };
  vm.runInNewContext(html.slice(start, end) + '\nthis.run = dayPlan;', ctx);
  return ctx.run();
}

test('daily plan keeps an early-checked scheduled verse marked done without rescheduling it today', () => {
  const state = {
    st: {'86:1': 2}, chk: {'86:1': {due:'2027-01-07'}}, plan: {},
    log: {'86:1': [{d:'2026-12-31',g:0,due:'2027-01-07'}]},
    today: {d:'2026-12-31',rev:['86:1'],hard:[],new:[],ok:[],heard:false},
  };
  const p = runDayPlan(state, '2026-12-31');
  assert.deepEqual(Array.from(p.rev), ['86:1']);
  assert.equal(p.hard.includes('86:1'), false);
});

test('daily plan carries a recovery due tomorrow into tomorrow review list', () => {
  const state = {
    st: {'86:1': 3}, chk: {'86:1': {g:2,d:'2026-12-31',due:'2027-01-01',e:1}}, plan: {},
    log: {'86:1': [{d:'2026-12-31',g:2,due:'2027-01-01'}]},
    today: {d:'2026-12-31',rev:['86:1'],hard:[],new:[],ok:[],heard:false},
  };
  const p = runDayPlan(state, '2027-01-01');
  assert.deepEqual(Array.from(p.rev), ['86:1']);
});

test('daily plan moves a due difficult verse to scheduled review instead of double-counting it', () => {
  const state = {
    st: {'86:1': 3}, chk: {'86:1': {g:2,d:'2026-12-30',due:'2026-12-31',e:2}}, plan: {},
    log: {},
    today: {d:'2026-12-31',rev:[],hard:['86:1'],new:[],ok:[],heard:false},
  };
  const p = runDayPlan(state, '2026-12-31');
  assert.deepEqual(Array.from(p.rev), ['86:1']);
  assert.equal(p.hard.includes('86:1'), false);
});

test('a previously secured verse must rebuild three-day-separated successes after an error', () => {
  const c = setup('2026-12-31', {
    st: {'86:1': 2},
    chk: {'86:1': {n:3,e:0,run:3,ok:['2026-12-01','2026-12-08','2026-12-22'],g:0,d:'2026-12-22',due:'2027-01-21'}},
    log: {'86:1': [
      {d:'2026-12-01',g:0,due:'2026-12-08'},
      {d:'2026-12-08',g:0,due:'2026-12-22'},
      {d:'2026-12-22',g:0,due:'2027-01-21'},
    ]},
  }, () => true);
  rate(c, 2);
  assert.equal(c.S.chk['86:1'].was, '2026-12-31');
  assert.equal(c.S.chk['86:1'].ok.length, 0);
  assert.equal(c.S.st['86:1'], 3);
  rate(c, 0, '2027-01-01');
  rate(c, 0, '2027-01-04');
  rate(c, 0, '2027-01-18');
  const secureSource = html.slice(html.indexOf('const plus='), html.indexOf('function migrate()'));
  const ctx = {S:c.S, span:l => l.length ? (Date.parse(l.at(-1))-Date.parse(l[0]))/86400000 : 0};
  vm.runInNewContext(secureSource + '\nthis.isSecured = secured;', ctx);
  assert.equal(ctx.isSecured('86:1'), true);
});

test('statistics use the latest journal date, including early checks', async () => {
  const start = html.indexOf('async function stats()');
  const end = html.indexOf('\nasync function pages()', start);
  const ctx = {
    S: {
      chk: {'86:1': {g:0,d:'2026-12-30',e:0,n:2,due:'2027-01-07',ok:['2026-12-30']}},
      log: {'86:1': [
        {d:'2026-12-30',g:0,due:'2027-01-07'},
        {d:'2027-01-03',g:0,due:'2027-01-07'},
      ]},
      st: {'86:1':2}, hist: [],
    },
    app: {innerHTML:''},
    stopRec: () => {},
    chapters: async () => [{id:86,n:'Ан-Наба'}],
    dueKeys: () => [],
    today: () => '2027-01-03',
    secured: () => false,
    level: () => 'Выучено',
    G: ['Отлично','Хорошо','Повторить','Не выучено'],
    M: {},
    totals: () => '',
    name: undefined,
    gradeEvents: l => (l || []).filter(h => h.type !== 'manual'),
    progressAudit: () => [],
  };
  vm.runInNewContext(html.slice(start, end), ctx);
  await ctx.stats();
  assert.match(ctx.app.innerHTML, /Проверено аятов: 1/);
  assert.match(ctx.app.innerHTML, /Всего проверок: 2/);
  assert.match(ctx.app.innerHTML, /Последняя проверка: 2027-01-03/);
});


function runRetention(logs) {
  const start = html.indexOf('function gradeEvents(');
  const end = html.indexOf('\nfunction totals()', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate retentionSummary()');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.run = retentionSummary;', ctx);
  return ctx.run(logs);
}

test('retention excludes initial and early checks, and counts only scheduled or overdue review days', () => {
  const r = runRetention({
    '86:1': [
      {d:'2026-12-01',g:0,plan:null},
      {d:'2026-12-03',g:0,plan:'2026-12-07'},
      {d:'2026-12-07',g:0,plan:'2026-12-07'},
      {d:'2026-12-20',g:1,plan:'2026-12-14'},
    ],
    '86:2': [
      {d:'2026-12-01',g:0,plan:null},
      {d:'2026-12-04',g:1,plan:'2026-12-10'},
    ],
  });
  assert.equal(r.votes.length, 1);
  assert.equal(r.votes[0].g, 1);
  assert.equal(r.early, 2);
});

test('retention uses the first attempt of a scheduled day when timestamps are available', () => {
  const r = runRetention({
    '86:1': [
      {d:'2026-12-07',g:0,plan:'2026-12-07',at:200},
      {d:'2026-12-07',g:3,plan:'2026-12-07',at:100},
    ],
  });
  assert.equal(r.votes.length, 1);
  assert.equal(r.votes[0].g, 3);
});

test('retention reflects the latest scheduled recovery after an error', () => {
  const r = runRetention({
    '86:1': [
      {d:'2026-12-01',g:0,plan:null},
      {d:'2026-12-08',g:3,plan:'2026-12-08'},
      {d:'2026-12-09',g:0,plan:'2026-12-09'},
      {d:'2026-12-12',g:0,plan:'2026-12-12'},
      {d:'2026-12-26',g:0,plan:'2026-12-26'},
    ],
  });
  assert.equal(r.votes.length, 1);
  assert.equal(r.votes[0].d, '2026-12-26');
  assert.equal(r.votes[0].g, 0);
});


test('import merge preserves same-day attempt order when timestamps are available', () => {
  const start = html.indexOf('function orderedLog(');
  const end = html.indexOf('\nlet inLes=', start);
  const ctx = {
    S: {log:{'86:1':[{d:'2026-12-07',g:0,plan:'2026-12-07',at:200}]},
        chk:{},plan:{},st:{}},
  };
  vm.runInNewContext(html.slice(start, end) + '\nthis.merge = mergeData;', ctx);
  const merged = ctx.merge({log:{'86:1':[{d:'2026-12-07',g:3,plan:'2026-12-07',at:100}]},chk:{},plan:{},st:{}});
  assert.deepEqual(Array.from(merged.log['86:1'], h => h.g), [3,0]);
});


test('early-check count is per verse and day, not collapsed across verses', () => {
  const r = runRetention({
    '86:1': [{d:'2026-12-03',g:0,plan:'2026-12-07'}],
    '86:2': [{d:'2026-12-03',g:0,plan:'2026-12-07'}],
  });
  assert.equal(r.early, 2);
  assert.equal(r.votes.length, 0);
});


function runAudit(logs, chk, st) {
  const start = html.indexOf('function gradeEvents(');
  const end = html.indexOf('\nfunction retentionSummary(', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate progress audit helpers');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.run = progressAudit;', ctx);
  return ctx.run(logs, chk, st);
}

test('progress audit detects journal and counter/status inconsistencies without mutating data', () => {
  const logs = {'85:2': [{type:'grade',d:'2026-12-29',g:3,plan:null}]};
  const chk = {'85:2': {n:2,e:0,g:0,d:'2026-12-28'}};
  const st = {'85:2': 2};
  const before = JSON.stringify({logs,chk,st});
  const issues = runAudit(logs, chk, st);
  assert.ok(issues.some(x => x.field === 'Проверки'));
  assert.ok(issues.some(x => x.field === 'Ошибки'));
  assert.ok(issues.some(x => x.field === 'Последняя оценка'));
  assert.ok(issues.some(x => x.field === 'Статус'));
  assert.equal(JSON.stringify({logs,chk,st}), before);
});

test('manual status event is distinguished from a grading event in integrity audit', () => {
  const logs = {'86:1': [
    {type:'grade',d:'2026-12-01',g:0,plan:null,at:1},
    {type:'manual',st:1,d:'2026-12-02',at:2},
  ]};
  const issues = runAudit(logs, {'86:1':{n:1,e:0,g:0,d:'2026-12-01'}}, {'86:1':1});
  assert.equal(issues.length, 0);
});

test('retention statistics ignore manual status events', () => {
  const r = runRetention({'86:1':[
    {type:'grade',d:'2026-12-01',g:0,plan:null},
    {type:'manual',st:2,d:'2026-12-02',at:2},
    {type:'grade',d:'2026-12-07',g:0,plan:'2026-12-07',at:3},
  ]});
  assert.equal(r.votes.length, 1);
  assert.equal(r.votes[0].d, '2026-12-07');
  assert.equal(r.early, 0);
});


function runRebuild(log, fallback = {}) {
  const start = html.indexOf('function orderedLog(');
  const end = html.indexOf('function mergeData(', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate journal reconstruction helpers');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.run = rebuildProgress; this.complete = completeJournal;', ctx);
  return { ...ctx.run(log, fallback), complete: ctx.complete(log) };
}

test('complete journal rebuilds counters and spaced-repetition streak from effective grades only', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'grade',d:'2026-12-02',g:0,effective:false,due:'2026-12-08',at:2},
    {type:'grade',d:'2026-12-08',g:0,effective:true,due:'2026-12-22',at:3},
    {type:'grade',d:'2026-12-22',g:0,effective:true,due:'2027-01-21',at:4},
  ];
  const r = runRebuild(log);
  assert.equal(r.complete, true);
  assert.equal(r.chk.n, 4);
  assert.equal(r.chk.e, 0);
  assert.deepEqual(Array.from(r.chk.ok), ['2026-12-01','2026-12-08','2026-12-22']);
  assert.equal(r.chk.run, 3);
  assert.equal(r.chk.due, '2027-01-21');
  assert.equal(r.st, 2);
});

test('an error clears the streak and the next effective successes rebuild it', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'grade',d:'2026-12-08',g:3,effective:true,due:'2026-12-08',at:2},
    {type:'grade',d:'2026-12-09',g:0,effective:true,due:'2026-12-12',at:3},
    {type:'grade',d:'2026-12-12',g:0,effective:true,due:'2026-12-26',at:4},
  ];
  const r = runRebuild(log);
  assert.deepEqual(Array.from(r.chk.ok), ['2026-12-09','2026-12-12']);
  assert.equal(r.chk.run, 2);
  assert.equal(r.st, 2);
});

test('latest manual status event takes precedence without counting as a review', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'manual',st:1,d:'2026-12-02',at:2},
  ];
  const r = runRebuild(log);
  assert.equal(r.chk.n, 1);
  assert.equal(r.st, 1);
  assert.equal(r.manual, true);
});

test('legacy journal without explicit effective markers is not treated as authoritative', () => {
  const log = [{d:'2026-12-01',g:0,plan:null,at:1}];
  assert.equal(runRebuild(log).complete, false);
});


test('manual status remains authoritative after a later early success', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'manual',st:1,d:'2026-12-02',at:2},
    {type:'grade',d:'2026-12-03',g:0,effective:false,due:'2026-12-08',plan:'2026-12-08',at:3},
  ];
  const r = runRebuild(log);
  assert.equal(r.st, 1);
  assert.equal(r.chk.n, 2);
  assert.equal(r.manual, true);
});

test('manual demotion clears a prior consolidation streak even after manual promotion back to Learned', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'grade',d:'2026-12-08',g:0,effective:true,due:'2026-12-22',at:2},
    {type:'grade',d:'2026-12-22',g:0,effective:true,due:'2027-01-21',at:3},
    {type:'manual',st:1,d:'2026-12-23',g:0,gradeDate:'2026-12-22',run:0,ok:[],due:'2027-01-21',at:4},
    {type:'manual',st:2,d:'2026-12-24',g:0,gradeDate:'2026-12-22',run:0,ok:[],due:'2027-01-21',at:5},
  ];
  const r = runRebuild(log);
  assert.equal(r.st, 2);
  assert.equal(r.chk.g, 0);
  assert.equal(r.chk.run, 0);
  assert.deepEqual(Array.from(r.chk.ok), []);
  assert.equal(r.chk.ok.length >= 3, false);
});

test('manual reset to Not learned restores its manual grade and due date from the journal', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'manual',st:0,d:'2026-12-09',g:3,gradeDate:'2026-12-01',run:0,ok:[],due:'2026-12-09',at:2},
  ];
  const r = runRebuild(log);
  assert.equal(r.st, 0);
  assert.equal(r.chk.g, 3);
  assert.equal(r.chk.d, '2026-12-01');
  assert.equal(r.chk.due, '2026-12-09');
  assert.equal(r.chk.run, 0);
  assert.deepEqual(Array.from(r.chk.ok), []);
});

test('rebuild preserves grade() run semantics when consecutive successful grades differ', () => {
  const log = [
    {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
    {type:'grade',d:'2026-12-08',g:1,effective:true,due:'2026-12-11',at:2},
  ];
  const r = runRebuild(log);
  assert.equal(r.chk.run, 1);
  assert.deepEqual(Array.from(r.chk.ok), ['2026-12-01','2026-12-08']);
});


function runMerge(current, imported) {
  const start = html.indexOf('function orderedLog(');
  const end = html.indexOf('\nlet inLes=', start);
  const ctx = {S: current};
  vm.runInNewContext(html.slice(start, end) + '\nthis.run = mergeData;', ctx);
  return ctx.run(imported);
}

test('complete imported journal overrides stale secured snapshot after a later error', () => {
  const current = {
    st:{'86:1':2},
    chk:{'86:1':{n:3,e:0,run:3,ok:['2026-11-01','2026-11-15','2026-11-29'],g:0,d:'2026-11-29',due:'2026-12-29'}},
    log:{},plan:{'86:1':'2026-12-29'},
  };
  const imported = {
    st:{'86:1':2},
    chk:{'86:1':{n:4,e:1,g:3,d:'2026-12-01'}},
    log:{'86:1':[
      {type:'grade',d:'2026-11-01',g:0,effective:true,due:'2026-11-08',at:1},
      {type:'grade',d:'2026-11-08',g:0,effective:true,due:'2026-11-22',at:2},
      {type:'grade',d:'2026-11-22',g:0,effective:true,due:'2026-12-01',at:3},
      {type:'grade',d:'2026-12-01',g:3,effective:true,due:'2026-12-01',at:4},
    ]},
    plan:{},
  };
  const merged = runMerge(current, imported);
  assert.equal(merged.st['86:1'], 0);
  assert.equal(merged.chk['86:1'].g, 3);
  assert.deepEqual(Array.from(merged.chk['86:1'].ok), []);
  assert.equal(merged.plan['86:1'], undefined);
});

test('import does not restore a cleared consolidation streak after manual status changes', () => {
  const current = {
    st:{'86:1':2},
    chk:{'86:1':{n:3,e:0,run:3,ok:['2026-12-01','2026-12-08','2026-12-22'],g:0,d:'2026-12-22',due:'2027-01-21'}},
    log:{},plan:{},
  };
  const imported = {
    st:{'86:1':2},
    chk:{'86:1':{n:3,e:0,run:3,ok:['2026-12-01','2026-12-08','2026-12-22'],g:0,d:'2026-12-22',due:'2027-01-21'}},
    log:{'86:1':[
      {type:'grade',d:'2026-12-01',g:0,effective:true,due:'2026-12-08',at:1},
      {type:'grade',d:'2026-12-08',g:0,effective:true,due:'2026-12-22',at:2},
      {type:'grade',d:'2026-12-22',g:0,effective:true,due:'2027-01-21',at:3},
      {type:'manual',st:1,d:'2026-12-23',g:0,gradeDate:'2026-12-22',run:0,ok:[],due:'2027-01-21',at:4},
      {type:'manual',st:2,d:'2026-12-24',g:0,gradeDate:'2026-12-22',run:0,ok:[],due:'2027-01-21',at:5},
    ]},
    plan:{},
  };
  const merged = runMerge(current, imported);
  assert.equal(merged.st['86:1'], 2);
  assert.equal(merged.chk['86:1'].run, 0);
  assert.deepEqual(Array.from(merged.chk['86:1'].ok), []);
});

test('incomplete legacy journal does not erase an existing progress snapshot', () => {
  const current = {
    st:{'86:1':2},
    chk:{'86:1':{n:2,e:0,run:2,ok:['2026-12-01','2026-12-08'],g:0,d:'2026-12-08',due:'2026-12-22'}},
    log:{'86:1':[{d:'2026-12-01',g:0,plan:null}]},
    plan:{},
  };
  const merged = runMerge(current,{st:{},chk:{},log:{},plan:{}});
  assert.equal(merged.st['86:1'],2);
  assert.equal(merged.chk['86:1'].n,2);
  assert.deepEqual(Array.from(merged.chk['86:1'].ok),['2026-12-01','2026-12-08']);
});


function dailyHardLimit(reviewCount, dailyMinutes = 20) {
  const start = html.indexOf('function dailyHardLimit(');
  const end = html.indexOf('\nfunction dayPlan()', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate dailyHardLimit() in index.html');
  const ctx = { S: { settings: { dailyMinutes: 20 } } };
  vm.runInNewContext(html.slice(start, end) + '\nthis.limit = dailyHardLimit;', ctx);
  ctx.S.settings.dailyMinutes = dailyMinutes;
  return ctx.limit(reviewCount);
}

test('daily plan keeps up to five hard verses on light review days', () => {
  assert.equal(dailyHardLimit(0), 5);
  assert.equal(dailyHardLimit(8), 5);
});

test('daily plan reduces optional hard verses as scheduled reviews increase', () => {
  assert.equal(dailyHardLimit(9), 4);
  assert.equal(dailyHardLimit(12), 3);
  assert.equal(dailyHardLimit(16), 1);
  assert.equal(dailyHardLimit(18), 0);
});

test('daily hard-verse limit never postpones scheduled reviews', () => {
  assert.equal(dailyHardLimit(30), 0);
});


test('daily plan adjusts optional hard verses to the selected session duration', () => {
  assert.equal(dailyHardLimit(0, 15), 2);
  assert.equal(dailyHardLimit(0, 20), 5);
  assert.equal(dailyHardLimit(0, 30), 8);
  assert.equal(dailyHardLimit(12, 15), 0);
  assert.equal(dailyHardLimit(12, 30), 6);
});


test('new hifz practice modes are wired into the sura screen', () => {
  assert.match(html, /Повторить всю суру/);
  assert.match(html, /Связки аятов/);
  assert.match(html, /function startFullSura\(/);
  assert.match(html, /function startLinks\(/);
  assert.match(html, /linkContext/);
});

test('progress map, monthly goal and weekly report are available', () => {
  assert.match(html, /function progressMap\(/);
  assert.match(html, /function monthlyProgress\(/);
  assert.match(html, /function weeklyReport\(/);
  assert.match(html, /function insights\(/);
  assert.match(html, /Цели и отчёты/);
});

function extractedFunction(name, nextName, context) {
  const start = html.indexOf('function ' + name + '(');
  const end = html.indexOf('\nfunction ' + nextName + '(', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate ' + name);
  const ctx = context || {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.fn = ' + name + ';', ctx);
  return { fn: ctx.fn, ctx };
}

test('monthly goal counts unique verses with effective successful planned reviews only', () => {
  const { fn } = extractedFunction('monthlyProgress', 'weeklyReport', {
    today: () => '2027-01-02',
    S: { log: {
      '86:1': [{ type: 'grade', d: '2027-01-01', g: 0, effective: true }],
      '86:2': [{ type: 'grade', d: '2027-01-01', g: 0, plan: '2027-01-03' }],
      '86:3': [{ type: 'grade', d: '2027-01-01', g: 2, effective: true }],
      '86:4': [{ type: 'grade', d: '2026-12-31', g: 0, effective: true }]
    } },
    gradeEvents: l => l.filter(x => x.type !== 'manual')
  });
  assert.equal(fn(), 1);
});

test('weekly report counts distinct verses and active days', () => {
  const { fn } = extractedFunction('weeklyReport', 'progressMap', {
    today: n => {
      const d = new Date('2027-01-07T12:00:00');
      d.setDate(d.getDate() + n);
      return d.toLocaleDateString('sv');
    },
    S: { log: {
      '86:1': [{ type: 'grade', d: '2027-01-02', g: 0 }],
      '86:2': [{ type: 'grade', d: '2027-01-02', g: 1 }],
      '86:3': [{ type: 'grade', d: '2027-01-05', g: 2 }]
    } },
    gradeEvents: l => l.filter(x => x.type !== 'manual')
  });
  const report = fn();
  assert.equal(report.sessions, 2);
  assert.equal(report.total, 3);
  assert.equal(report.ok, 2);
});
