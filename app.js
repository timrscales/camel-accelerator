// Camel Accelerator founder tracker (adapted from the New Ventures Tracker).
// Static page; all data and access rules live in Supabase. The publishable key below is meant
// to be public: what each person can read or write is enforced by the database's row-level
// security, not by this code. In the database, companies are stored in the "teams" table.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

const SB_URL = 'https://klsjyonuqubirepwtlxz.supabase.co';
const SB_KEY = 'sb_publishable_r9BZJbFok314jMs90u2vlQ_RyNJJoCt';
const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

// ---------- small helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const M = $('main');
let toastT;
function toast(msg, bad) { const t = $('toast'); t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', bad ? 6000 : 2500); }
const fail = (e, what) => { console.error(e); toast(`${what || 'Couldn’t save'}: ${e?.message || e}`, true); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- PULL vocabulary ----------
const F = ['Target customer', 'Project', 'Unavoidable', 'Looking', 'Lacking'];
const K = ['who', 'project', 'unavoidable', 'looking', 'lacking'];
const L = ['I believe that…', 'needs to…', 'because…', 'Their current alternatives are to…', 'but those options…'];
const H = ['Who exactly? Narrow enough that you could name 20 real people. Describe their situation or trigger, not just demographics.', 'The project already on their to-do list, in their words, not your product. Specific goal plus a deadline beats a vague concern. It should finish the phrase "needs to…"', 'Why they can\'t skip it or put it off: a deadline, a requirement, or a real cost of doing nothing.', 'How they are already trying to solve it today: tools, people, workarounds, money or time spent.', 'Why those options fall short for them: too slow, too costly, too hard, or missing something they need.'];
const STAGES = [['', 'Choose…'], ['idea', 'Idea stage'], ['pre-revenue', 'Pre-revenue'], ['first-revenue', 'First revenue']];
const SCN = ['Project', 'Unavoidable', 'Looking', 'Lacking'], SCW = { c: 'confirmed', x: 'contradicted', n: "didn't come up", '': 'not scored yet' };
const UE = [['price', 'Price per sale', '$', 'What one customer pays you for one purchase. Use the price you are testing, not a hope.'],
  ['ctd', 'Cost to deliver one sale', '$', 'Everything it takes to deliver once: team hours at a real wage, software, fees, AI calls.'],
  ['freq', 'Purchases per customer per year', '#', 'How often the same customer buys again in a year.'],
  ['life', 'Years a customer stays', '#', 'Be conservative. Under a year is fine: write 0.5.'],
  ['reach', 'Cost to reach one prospect', '$', 'Ads, events, time spent on outreach, divided by people reached.'],
  ['conv', 'Share of prospects who buy', '%', 'From a test, ideally a pay test. Interviews saying yes don\'t count.']];
const KINDS = ['Landing page', 'Pre-sale', 'Pilot offer', 'Concierge run', 'Fake door', 'Other'];

// ---------- state ----------
const S = { me: null, cohort: null, teams: [], members: [], pull: [], ivs: [], tests: [], ue: [], viewTeam: null };
let ivSel = null, exSel = null, tab = 'journal', rosterOut = null;
const isIns = () => S.me?.role === 'staff';
const T = () => isIns() ? S.viewTeam : S.me.team_id;
const team = () => S.teams.find(t => t.id === T());
const mine = arr => arr.filter(r => r.team_id === T());
const teamPull = () => mine(S.pull).sort((a, b) => a.week - b.week);
const teamIvs = () => mine(S.ivs).sort((a, b) => b.code.localeCompare(a.code, undefined, { numeric: true }));
const teamTests = () => mine(S.tests).sort((a, b) => a.week - b.week);
const teamUe = () => mine(S.ue).sort((a, b) => a.week - b.week);
const target = () => S.cohort.interviews_per_week;

// ---------- calendar ----------
// Week 1 starts the Thursday after the first Wednesday workshop. Each week runs Thursday to the
// next Wednesday workshop, where founders share their PULL statement. The weekly entry is due the
// night before (Tuesday, 11:59pm) and locks for founders at the end of the workshop day.
// Week 0 is the starting hypothesis from the first workshop; it stays open until Week 1's workshop.
const startD = () => new Date(S.cohort.start_date + 'T00:00:00');
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtD = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fmtDay = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const curWeek = () => { const n = Math.floor((Date.now() - startD()) / (7 * 864e5)) + 1; return Math.max(0, Math.min(S.cohort.weeks, n)); };
const weekStart = w => addD(startD(), (w - 1) * 7);
const weekDue = w => addD(startD(), Math.max(w, 1) * 7 - 1);          // workshop day (Wednesday)
const entryDue = w => addD(weekDue(w), -1);                             // night before the workshop (Tuesday)
const lockAt = w => { const d = weekDue(w); d.setHours(23, 59, 0, 0); return d; };
const lockedFor = w => !isIns() && Date.now() > lockAt(w);
const launched = w => Date.now() >= weekStart(w);

// ---------- domain rules (same as the prototype) ----------
const complete = v => !!v.target_match && v.scores.every(x => x) && v.scores.every((x, j) => x === 'n' || String(v.quotes[j] || '').trim());
const counts = v => v.target_match === 'Yes' && complete(v);
const whyNot = v => !v.target_match ? 'Target match not answered' : v.target_match !== 'Yes' ? 'Not the target customer' : v.scores.some(x => !x) ? 'Scorecard not finished' : 'Quote missing';
const wkIv = w => teamIvs().filter(i => i.week === w && counts(i));
const testOf = w => teamTests().find(e => e.week === w);
const tally = e => { const r = S.ivs.filter(i => i.team_id === e.team_id).filter(i => i.week === e.week && i.target_match === 'Yes'); return { reached: r.length, got: r.filter(i => i.criterion === 1).length }; };
const outcome = e => e.method === 'iv' ? tally(e) : { reached: e.reached, got: e.got };
const res = e => { if (!e) return '<span class="tag">No test</span>'; if (!launched(e.week)) return `<span class="tag">Starts ${fmtD(weekStart(e.week))}</span>`; if (!e.closed_at) return '<span class="tag warn">Running</span>'; const o = outcome(e); return o.got >= e.pass ? `<span class="tag ok">Pass · ${o.got} of ${o.reached}</span>` : `<span class="tag bad">Fail · ${o.got} of ${o.reached}</span>`; };
const lc = s => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
const pullSent = v => { const f = k => `<b>${esc(lc(String(v?.[k] || '…').trim().replace(/\.$/, '') || '…'))}</b>`; return `<p class="pullsent">I believe that ${f('who')} needs to ${f('project')} because ${f('unavoidable')}. Their current alternatives are to ${f('looking')} but those options ${f('lacking')}.</p>`; };
const omtmVal = v => v == null || v === '' ? '—' : Number(v).toLocaleString('en-US');
const latestOmtm = tid => S.pull.filter(p => p.team_id === tid && p.omtm_value != null).sort((a, b) => b.week - a.week)[0] || null;
const pullDl = v => `<dl class="pull">${K.map((k, i) => `<dt>${F[i]}</dt><dd>${esc(v[k])}</dd>`).join('')}</dl>`;
const scTag = s => ({ c: '<span class="tag ok">Confirmed</span>', x: '<span class="tag bad">Contradicted</span>', n: '<span class="tag">Didn\'t come up</span>' }[s] || '');
const dots = sc => sc.map((x, j) => `<span class="dot ${x === 'c' ? '' : x === 'x' ? 'bad' : 'idle'}" title="${SCN[j]}: ${SCW[x]}" aria-label="${SCN[j]}: ${SCW[x]}" role="img"></span>`).join('');
const usd = x => '$' + Math.round(x).toLocaleString('en-US');
const fmtU = (u, v) => v === '' || v == null ? '—' : u === '$' ? usd(v) : u === '%' ? v + '%' : String(v);

// Unit economics: data = { price: { v, m, src }, ... }
const blankUe = () => Object.fromEntries(UE.map(([k]) => [k, { v: '', m: false, src: '' }]));
const ueAt = w => { const s = teamUe().filter(u => u.week <= w).pop(); return s ? { ...blankUe(), ...structuredClone(s.data) } : blankUe(); };
function ueCalc(d) {
  const [p, c, f, l, r, cv] = ['price', 'ctd', 'freq', 'life', 'reach', 'conv'].map(k => +d[k]?.v || 0);
  const contrib = p - c, cac = cv > 0 ? r / (cv / 100) : 0, ltv = contrib * f * l, ratio = cac > 0 ? ltv / cac : 0, payback = contrib > 0 && f > 0 ? cac / (contrib * f / 12) : 0;
  return { contrib, cac, ltv, ratio, payback, margin: p ? contrib / p : 0 };
}
const measuredN = d => UE.filter(([k]) => d[k]?.m).length;

// ---------- data ----------
const IVCOLS = 'id,team_id,code,week,held_on,interviewee,location,conducted_by,target_match,scores,quotes,criterion,criterion_quote,surprises,created_at';
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
async function loadAll() {
  const [teams, members, pull, ivs, tests, ue] = await Promise.all([
    q(sb.from('teams').select('*').order('name')),
    q(sb.from('members').select('*').order('name')),
    q(sb.from('pull_entries').select('*')),
    q(sb.from('interviews').select(IVCOLS)),
    q(sb.from('tests').select('*')),
    q(sb.from('unit_econ').select('*')),
  ]);
  Object.assign(S, { teams, members, pull, ivs, tests, ue });
}
async function reload(tbl) {
  const map = { pull_entries: 'pull', interviews: 'ivs', tests: 'tests', unit_econ: 'ue', teams: 'teams', members: 'members' };
  S[map[tbl]] = await q(sb.from(tbl).select(tbl === 'interviews' ? IVCOLS : '*'));
}

// ---------- gate screens ----------
function gate(html) { $('app').hidden = true; const g = $('gate'); g.hidden = false; g.innerHTML = html; }
function loginScreen(msg) {
  gate(`<form class="box" id="loginF"><div class="brand" style="padding:0;margin-bottom:12px"><span class="mark" aria-hidden="true">CA</span><div><b>Camel Accelerator</b><small>Founder tracker</small></div></div>
  <h1 style="font-size:22px">Sign in</h1><p class="sub" style="margin-bottom:0">Use the email and temporary password the program team sent you.</p>
  <label for="le">Email</label><input id="le" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required>
  <label for="lp">Password</label><input id="lp" type="password" autocomplete="current-password" required>
  ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
  <button class="btn pri" style="width:100%;justify-content:center;margin-top:18px">Sign in</button>
  <p class="lock" style="margin-bottom:0">Forgot your password? Ask the program team to reset it.</p></form>`);
  $('loginF').onsubmit = async ev => {
    ev.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: (v => v.includes('@') ? v : v + '@example.com')($('le').value.trim().toLowerCase()), password: $('lp').value });
    if (error) return loginScreen(error.message === 'Invalid login credentials' ? 'That email and password don’t match.' : error.message);
    start();
  };
}
function changePwScreen() {
  gate(`<form class="box" id="pwF"><h1 style="font-size:22px">Choose your password</h1><p class="sub">You signed in with a temporary password. Pick your own to continue.</p>
  <label for="p1">New password</label><input id="p1" type="password" minlength="10" autocomplete="new-password" required><p class="hint" style="margin-top:4px">At least 10 characters.</p>
  <label for="p2">Repeat it</label><input id="p2" type="password" minlength="10" autocomplete="new-password" required>
  <div id="pwE"></div><button class="btn pri" style="width:100%;justify-content:center;margin-top:18px">Save and continue</button></form>`);
  $('pwF').onsubmit = async ev => {
    ev.preventDefault();
    if ($('p1').value !== $('p2').value) { $('pwE').innerHTML = '<div class="err">The two passwords don’t match.</div>'; return; }
    const { error } = await sb.auth.updateUser({ password: $('p1').value });
    if (error) { $('pwE').innerHTML = `<div class="err">${esc(error.message)}</div>`; return; }
    // The database clears must_change_password itself when the password changes.
    start();
  };
}
// One-time setup for the first staff account (only works while the program has no staff).
function setupScreen() {
  gate(`<form class="box" id="setF"><div class="brand" style="padding:0;margin-bottom:12px"><span class="mark" aria-hidden="true">CA</span><div><b>Camel Accelerator</b><small>First-time setup</small></div></div>
  <h1 style="font-size:22px">Create the first staff account</h1><p class="sub">Works once, for the program owner's email only.</p>
  <label for="se">Email</label><input id="se" type="email" autocomplete="username" required>
  <label for="sn">Your name</label><input id="sn" required>
  <div id="setOut"></div><button class="btn pri" style="width:100%;justify-content:center;margin-top:18px">Create account</button></form>`);
  $('setF').onsubmit = async ev => {
    ev.preventDefault();
    const { data, error } = await sb.functions.invoke('admin', { body: { action: 'bootstrap', email: $('se').value.trim(), name: $('sn').value.trim() } });
    if (error) { const m = (await error.context?.json?.())?.error || error.message; $('setOut').innerHTML = `<div class="err">${esc(m)}</div>`; return; }
    $('setF').innerHTML = `<h1 style="font-size:22px">Account created</h1><p>Sign in with <b>${esc(data.email)}</b> and this temporary password. You'll choose your own right after.</p><p class="mono" style="font-size:18px">${esc(data.password)}</p><p class="lock">It is shown only once.</p><a class="btn pri" href="${esc(location.pathname)}" style="width:100%;justify-content:center">Go to sign in</a>`;
  };
}

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return location.hash === '#setup' ? setupScreen() : loginScreen();
  try {
    S.me = await q(sb.from('members').select('*').eq('user_id', session.user.id).maybeSingle());
    if (!S.me) { await sb.auth.signOut(); return loginScreen('This account isn’t on the program roster. Ask the program team.'); }
    if (S.me.must_change_password) return changePwScreen();
    S.cohort = await q(sb.from('cohorts').select('*').single());
    await loadAll();
  } catch (e) { return gate(`<div class="box"><h1 style="font-size:22px">Couldn’t load the program</h1><p class="err">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`); }
  $('gate').hidden = true; $('app').hidden = false;
  $('meName').textContent = S.me.name || S.me.email;
  render();
}
$('signout').onclick = async () => { await sb.auth.signOut(); S.me = null; location.hash = ''; loginScreen(); };

// ---------- navigation ----------
const stuNav = [['home', 'Home'], ['pull', 'Weekly entry'], ['interviews', 'Conversations'], ['experiments', 'Tests'], ['team', 'Company'], ['math', 'Unit economics']];
const insNav = [['dashboard', 'All companies'], ['roster', 'Roster'], ['settings', 'Program settings']];
function pages() { return isIns() ? (S.viewTeam ? [...insNav, ...stuNav] : insNav) : stuNav; }
function view() { const h = location.hash.slice(1), n = pages().map(x => x[0]); return n.includes(h) ? h : n[0]; }
function nav() {
  const cur = view(), w = curWeek();
  $('who').textContent = isIns() ? 'Program staff' : (team()?.name || '');
  $('wk').innerHTML = w === 0
    ? `<small><span>Week 1 starts ${fmtD(startD())}</span><span>${S.cohort.weeks} weeks</span></small>`
    : `<small><span>Week ${w} of ${S.cohort.weeks}</span><span>Workshop ${fmtD(weekDue(w))}</span></small><div class="steps" aria-hidden="true">${Array.from({ length: S.cohort.weeks }, (_, i) => `<i class="${i + 1 < w ? 'done' : i + 1 === w ? 'now' : ''}"></i>`).join('')}</div>`;
  const link = ([h, t]) => `<a href="#${h}" class="${cur === h ? 'on' : ''}">${t}</a>`;
  $('nav').innerHTML = isIns()
    ? insNav.map(link).join('') + (S.viewTeam ? `<div class="navsect">${esc(team()?.name)}</div>` + stuNav.map(link).join('') : '')
    : stuNav.map(link).join('');
}
function render() {
  nav(); const v = view(); if (v !== 'math') ueCur = null;
  M.innerHTML = (isIns() && stuNav.some(x => x[0] === v) ? `<div class="banner"><span>Viewing <b>${esc(team()?.name)}</b> as staff. Read-only.</span><a href="#dashboard">← All companies</a></div>` : '') + V[v]();
  if (isIns() && stuNav.some(x => x[0] === v)) { M.querySelectorAll('input,textarea,select,[data-ev]').forEach(el => el.disabled = true); M.querySelectorAll('[data-saveiv],[data-deliv],[data-saveex],[data-closeex],[data-submit],[data-revert],[data-new],[data-saveteam]').forEach(el => el.hidden = true); }
  after[v]?.(); window.scrollTo(0, 0);
}
addEventListener('hashchange', () => { ivSel = null; exSel = null; if (S.me) render(); });

// ---------- autosave status ----------
let saveState = 'idle';
const savedLbl = () => saveState === 'busy' ? '<span class="saved busy">Saving…</span>' : saveState === 'err' ? '<span class="saved err">Not saved</span>' : saveState === 'ok' ? '<span class="saved">Saved</span>' : '';
function setSave(s) { saveState = s; const el = $('svst'); if (el) el.innerHTML = savedLbl(); }

// ---------- PULL entry editing ----------
const pullWeek = () => curWeek();
function curEntry() {
  const w = pullWeek(), all = teamPull(), ex = all.find(p => p.week === w);
  const prev = all.filter(p => p.week < w).pop() || null;
  if (ex) return { cur: ex, prev, draft: false };
  const base = { team_id: T(), week: w, win: '', challenge: '', goal: '', omtm_value: null, learned: '', evidence: [], plan: '', decisions: '', short_reason: '', submitted_at: null };
  K.forEach(k => base[k] = prev ? prev[k] : '');
  return { cur: base, prev, draft: true };
}
const savePull = debounce(async () => {
  const { cur } = curEntry(); setSave('busy');
  const row = { team_id: T(), week: pullWeek(), win: cur.win, challenge: cur.challenge, goal: cur.goal, omtm_value: cur.omtm_value, evidence: cur.evidence, learned: cur.learned, plan: cur.plan, decisions: cur.decisions, short_reason: cur.short_reason };
  K.forEach(k => row[k] = cur[k]);
  try {
    const d = await q(sb.from('pull_entries').upsert(row, { onConflict: 'team_id,week' }).select().single());
    S.pull = S.pull.filter(p => !(p.team_id === d.team_id && p.week === d.week)).concat(d); setSave('ok');
  } catch (e) { setSave('err'); fail(e); }
}, 700);
function editPull(k, v) {
  const e = curEntry();
  if (e.draft) { S.pull.push(e.cur); }
  const c = curEntry().cur; c[k] = v; savePull();
}

// ---------- views ----------
const V = {
home() {
  const w = curWeek(), t = team(), mem = S.members.filter(m => m.team_id === T()), ivw = wkIv(w), tw = testOf(w), { cur } = curEntry(), n = target();
  const lo = latestOmtm(T()), tgt = t.omtm_target;
  const wcg = !!(String(cur.win || '').trim() && String(cur.challenge || '').trim() && String(cur.goal || '').trim());
  return `<h1>${esc(t.name)}</h1><p class="sub">${esc(t.venture || 'Add a one-line description on the Company page')} · ${mem.map(m => esc(m.name || m.email)).join(', ')}</p>
  ${w === 0 ? `<div class="banner"><span>Week 1 starts ${fmtDay(startD())}. Write your starting PULL hypothesis in the weekly entry.</span></div>` : ''}
  <div class="grid3">
   <a class="box card" href="#interviews"><div class="k">Customer conversations this week</div><div class="result">${ivw.length} <span class="of">of ${n}</span></div><div class="meter"><i style="width:${Math.min(100, ivw.length / Math.max(n, 1) * 100)}%"></i></div><div class="lock">${Math.max(0, n - ivw.length)} to go${w ? ` by ${fmtDay(entryDue(w))}` : ''}</div></a>
   <a class="box card" href="#team"><div class="k">One Metric That Matters</div>${t.omtm_metric ? `<div style="font-weight:600;font-size:15px;line-height:1.35;margin:2px 0 6px">${esc(t.omtm_metric)}</div><div class="result">${lo ? omtmVal(lo.omtm_value) : '—'}${tgt != null ? ` <span class="of">target ${omtmVal(tgt)}</span>` : ''}</div><div class="lock">${lo ? `Week ${lo.week} number` : 'No number logged yet'}</div>` : '<div style="font-weight:600;font-size:17px;margin:4px 0 10px">Not set yet</div><span class="tag warn">Set it on the Company page</span>'}</a>
   <a class="box card" href="#experiments"><div class="k">This week’s test (optional)</div><div style="font-weight:600;font-size:17px;line-height:1.35;margin:4px 0 10px">${tw ? esc(tw.name) : 'No test this week'}</div>${tw ? res(tw) : '<span class="tag">Optional</span>'}</a>
  </div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));margin-bottom:16px">
   <div class="box"><h3>This week</h3><ul class="due">
    <li><div><a href="#interviews">1. ${n} target-customer conversations</a><span class="when">Log them as you go</span></div><span class="tag ${ivw.length >= n ? 'ok' : 'warn'}">${ivw.length} of ${n}</span></li>
    <li><div><span style="font-weight:500">2. Intern check-in</span><span class="when">Tuesdays, 10am</span></div><span class="tag">Scheduled</span></li>
    <li><div><a href="#pull">3. Win, challenge and goal${t.omtm_metric ? ', plus this week’s metric' : ''}</a><span class="when">Part of the weekly entry</span></div>${wcg ? '<span class="tag ok">Done</span>' : '<span class="tag">Not yet</span>'}</li>
    <li><div><a href="#pull">4. Submit the ${w ? 'Week ' + w + ' entry' : 'starting hypothesis'}</a><span class="when">${fmtDay(entryDue(w))}, 11:59pm</span></div>${cur.submitted_at ? '<span class="tag ok">Submitted</span>' : '<span class="tag warn">Draft</span>'}</li>
    <li><div><span style="font-weight:500">5. Wednesday workshop</span><span class="when">${fmtDay(weekDue(w))}. Share your PULL statement</span></div><span class="tag">Scheduled</span></li></ul></div>
   <div class="box quote"><div class="row spread"><h3 style="margin:0">Current PULL statement</h3><span class="lock">${w ? 'Week ' + w : 'Starting'} ${cur.submitted_at ? 'entry' : 'draft'}</span></div>${pullSent(cur)}<div style="margin-top:14px"><a href="#pull" class="btn">Open weekly entry</a></div></div>
  </div>`;
},

pull() {
  const all = teamPull(), w = pullWeek();
  const t = `<div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === 'journal'}" class="${tab === 'journal' ? 'on' : ''}" data-tab="journal">This week</button><button role="tab" aria-selected="${tab === 'timeline'}" class="${tab === 'timeline' ? 'on' : ''}" data-tab="timeline">Timeline</button></div>`;
  const head = `<h1>Weekly entry</h1><p class="sub">Due Tuesday at 11:59pm, the night before the Wednesday workshop. It sets up what you share in the room: your win, challenge and goal, and your current PULL statement. Each week locks at the end of its workshop day.</p>`;
  if (tab === 'timeline') {
    if (!all.length) return head + t + '<div class="box empty">No entries yet.</div>';
    return head + t + `<div class="scroll"><table><thead><tr><th>Field</th>${all.map(p => `<th>${p.week ? 'Week ' + p.week : 'Start'}${p.submitted_at ? '' : ' (draft)'}</th>`).join('')}</tr></thead><tbody>${K.map((k, i) => `<tr><th>${F[i]}</th>${all.map((p, j) => `<td class="${j && p[k] !== all[j - 1][k] ? 'chg' : ''}">${esc(p[k])}</td>`).join('')}</tr>`).join('')}<tr><th>${esc(team()?.omtm_metric || 'OMTM')}</th>${all.map(p => `<td class="n">${omtmVal(p.omtm_value)}</td>`).join('')}</tr><tr><th>That week’s test</th>${all.map(p => { const e = testOf(p.week); return `<td>${e ? `<div style="margin-bottom:4px">${esc(e.name)}</div>${res(e)}` : '<span class="lock">No test</span>'}</td>`; }).join('')}</tr></tbody></table></div><p class="lock">Highlighted cells changed from the prior week. Read across: did the statement change after conversations that contradicted it, and hold after ones that confirmed it?</p>`;
  }
  const { cur: c, prev } = curEntry(), n = wkIv(w).length, tw = testOf(w), sub = !!c.submitted_at, lk = lockedFor(w), ro = lk, tm = team();
  const ind = k => !prev ? '' : c[k] !== prev[k] ? `<span class="tag warn">Changed from ${prev.week ? 'Week ' + prev.week : 'start'}</span> <button class="back act" style="min-height:0;padding:0 0 0 6px;font-size:13px" data-revert="${k}">Revert</button>` : `<span class="lock">Same as ${prev.week ? 'Week ' + prev.week : 'start'}</span>`;
  const evChoices = teamIvs().filter(i => i.week === w || i.week === w - 1);
  const filled = K.every(k => String(c[k] || '').trim());
  const wcg = ['win', 'challenge', 'goal'].every(k => String(c[k] || '').trim());
  const label = w ? `Week ${w} entry` : 'Starting hypothesis';
  return head + t + `<div class="two"><div><div class="box"><div class="row spread"><h2 style="margin:0">${label}</h2><div class="row"><span id="svst">${savedLbl()}</span>${sub ? '<span class="tag ok">Submitted</span>' : lk ? '<span class="tag bad">Locked</span>' : `<span class="tag warn">Due ${fmtDay(entryDue(w))}</span>`}</div></div>
  ${lk ? '<div class="err">This week is locked after its Wednesday workshop. Ask the program team if something needs fixing.</div>' : ''}
  <p class="sect">For the workshop</p>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))">
   <div><label for="pwin">Win</label><p class="hint" id="hwin">One thing you’re celebrating from the past week.</p><textarea id="pwin" data-pf="win" rows="2" aria-describedby="hwin" ${ro ? 'disabled' : ''}>${esc(c.win)}</textarea></div>
   <div><label for="pch">Challenge</label><p class="hint" id="hch">One thing that didn’t go right.</p><textarea id="pch" data-pf="challenge" rows="2" aria-describedby="hch" ${ro ? 'disabled' : ''}>${esc(c.challenge)}</textarea></div>
   <div><label for="pgo">Goal</label><p class="hint" id="hgo">One thing you’ll get done this coming week.</p><textarea id="pgo" data-pf="goal" rows="2" aria-describedby="hgo" ${ro ? 'disabled' : ''}>${esc(c.goal)}</textarea></div>
  </div>
  ${w ? (tm.omtm_metric ? `<label for="pom">${esc(tm.omtm_metric)} this week</label><p class="hint" id="hom">Your One Metric That Matters${tm.omtm_measure ? `, measured by ${esc(lc(tm.omtm_measure))}` : ''}.${tm.omtm_target != null ? ` 30-day target: ${omtmVal(tm.omtm_target)}.` : ''}</p><input id="pom" type="number" step="any" data-pn="omtm_value" aria-describedby="hom" value="${c.omtm_value ?? ''}" style="max-width:220px" ${ro ? 'disabled' : ''}>` : `<p class="hint" style="margin-top:14px">Set your One Metric That Matters on the <a href="#team">Company page</a> to log it here each week.</p>`) : ''}
  <p class="sect">PULL statement</p>
  ${prev ? `<div class="box" style="margin:14px 0 0"><b>Pre-filled from your ${prev.week ? 'Week ' + prev.week + ' entry' : 'starting hypothesis'}.</b> Change only what this week’s conversations changed. Edited fields are marked, and the timeline highlights them. If nothing changed, leave them and say why under “What we learned.”</div>` : ''}
  ${K.map((k, i) => `<div class="row spread" style="margin-top:18px"><label for="p${k}" style="margin:0">${F[i]}</label><span id="ind${k}">${ind(k)}</span></div><p class="hint" id="h${k}" style="margin-top:4px">${H[i]}</p><div class="lf"><span id="l${k}">${L[i]}</span><textarea id="p${k}" data-pk="${k}" rows="2" aria-describedby="l${k} h${k}" ${ro ? 'disabled' : ''}>${esc(c[k])}</textarea></div>`).join('')}
  ${w ? `<p class="sect">What changed</p>
  <label for="pw">What you learned this week, and why the statement changed (or didn’t)</label><p class="hint" id="hpw">Start with the conversations${tw ? ' and the Week ' + w + ' test' : ''}. Say what you dropped as well as what you added.</p><textarea id="pw" data-pf="learned" aria-describedby="hpw" ${ro ? 'disabled' : ''}>${esc(c.learned)}</textarea>
  <label>Evidence</label><p class="hint">Tap the conversations that drove a change.</p><div class="row">${evChoices.map(i => `<button class="tag ${c.evidence.includes(i.code) ? 'link' : 'off'} act" data-ev="${i.code}" aria-pressed="${c.evidence.includes(i.code)}" ${ro ? 'disabled' : ''}>${i.code}</button>`).join('') || '<span class="lock">No conversations logged for this week or last yet.</span>'}${tw ? `<a class="tag link" href="#experiments" data-e="${tw.id}">Week ${w} test · ${tw.closed_at ? (outcome(tw).got >= tw.pass ? 'Pass' : 'Fail') : 'Running'}</a>` : ''}</div>` : ''}
  <p class="sect">Next week</p>
  <label for="ppl">Plan for Week ${w + 1}</label><p class="hint" id="hppl">Who you’ll talk to (${target()} minimum) and, if you want one, a short test aimed at the weakest part of this statement.</p><textarea id="ppl" data-pf="plan" aria-describedby="hppl" ${ro ? 'disabled' : ''}>${esc(c.plan)}</textarea>
  <label for="pd">Other decisions</label><p class="hint" id="hpd">Choices about your interns, process or scope that aren’t part of the PULL statement itself.</p><textarea id="pd" data-pf="decisions" aria-describedby="hpd" ${ro ? 'disabled' : ''}>${esc(c.decisions)}</textarea>
  ${w && n < target() ? `<div class="box" style="margin:18px 0 0;background:var(--warnbg)"><b>${n} of ${target()} conversations logged.</b> You can submit short, but say why. The program team sees it.<label for="psh">Why are you short this week?</label><textarea id="psh" data-pf="short_reason" rows="2" ${ro ? 'disabled' : ''}>${esc(c.short_reason)}</textarea></div>` : ''}
  </div></div>
  <aside class="sticky"><div class="box quote"><h3>Your PULL statement</h3><div id="psent" aria-live="polite">${pullSent(c)}</div><p class="lock" style="margin-bottom:0">Updates as you type. This is what you’ll read out at the workshop. If it doesn’t read cleanly, it probably isn’t sharp yet.</p></div>
  <div class="box" id="subbox"><h3>Before you submit</h3><ul class="check">
   <li>Win, challenge and goal ${wcg ? '<span class="tag ok">Done</span>' : '<span class="tag bad">Not yet</span>'}</li>
   <li>All PULL fields filled ${filled ? '<span class="tag ok">Done</span>' : '<span class="tag bad">Not yet</span>'}</li>
   ${w ? `<li><span>${target()} target-customer conversations<span class="lock" style="display:block">Short is allowed if you give a reason</span></span><span class="tag ${n >= target() ? 'ok' : 'warn'}">${n} of ${target()}</span></li>
   ${tm.omtm_metric ? `<li>Metric number logged ${c.omtm_value != null && c.omtm_value !== '' ? '<span class="tag ok">Done</span>' : '<span class="tag warn">Not yet</span>'}</li>` : ''}
   ${tw && !tw.closed_at && launched(w) ? `<li><span>Week ${w} test<span class="lock" style="display:block">Close it out so its result can go in this entry</span></span>${res(tw)}</li>` : ''}` : ''}</ul>
   ${sub ? `<div style="margin-top:12px"><span class="tag ok">Submitted ${fmtD(new Date(c.submitted_at))}</span><p class="lock" style="margin:6px 0 0">You can still edit until the end of the workshop day. Then it locks.</p></div>` : lk ? '' : (() => { const short = w && n < target() && !String(c.short_reason || '').trim(), ok = filled && wcg && !short; return `<button class="btn pri" data-submit="1" ${ok ? '' : 'disabled'} style="width:100%;justify-content:center;margin-top:12px">Submit ${label.replace(' entry', '')}</button><p class="lock" style="margin:8px 0 0;text-align:center">${ok ? 'Ready. You can keep editing until the end of the workshop day.' : !wcg ? 'Add your win, challenge and goal first.' : !filled ? 'Fill all five PULL fields first.' : 'Say why you’re short on conversations first.'}</p>`; })()}</div></aside></div>
  <h2>Earlier weeks</h2>${all.filter(p => p.week < w).reverse().map(p => `<details><summary><b>${p.week ? 'Week ' + p.week + ' entry' : 'Starting hypothesis'}</b><span class="row" style="gap:6px">${testOf(p.week) ? res(testOf(p.week)) : ''}<span class="tag">${p.submitted_at ? 'Submitted' : 'Not submitted'}</span></span></summary><div>${p.win || p.challenge || p.goal ? `<dl class="pull" style="margin-bottom:14px"><dt>Win</dt><dd>${esc(p.win)}</dd><dt>Challenge</dt><dd>${esc(p.challenge)}</dd><dt>Goal</dt><dd>${esc(p.goal)}</dd>${p.omtm_value != null ? `<dt>${esc(team()?.omtm_metric || 'Metric')}</dt><dd>${omtmVal(p.omtm_value)}</dd>` : ''}</dl>` : ''}${(e => e ? `<div class="box" style="margin:0 0 14px"><div class="row spread"><div><div class="k">Week ${e.week} test · ${e.method === 'iv' ? 'Conversations' : 'Practical'}</div><b>${esc(e.name)}</b></div>${res(e)}</div><p class="lock" style="margin:6px 0 0">Kill line: ${e.pass} of ${e.n} (${esc(lc(e.action))}). <a href="#experiments" data-e="${e.id}">Open test</a></p></div>` : '')(testOf(p.week))}${pullDl(p)}${p.learned ? `<p><b>What I learned:</b> ${esc(p.learned)}</p>` : ''}${p.evidence?.length ? `<p><b>Evidence:</b> ${p.evidence.map(esc).join(', ')}</p>` : ''}${p.plan ? `<p><b>Plan for next week:</b> ${esc(p.plan)}</p>` : ''}${p.decisions ? `<p><b>Decisions:</b> ${esc(p.decisions)}</p>` : ''}${p.short_reason ? `<p><b>Short on conversations because:</b> ${esc(p.short_reason)}</p>` : ''}</div></details>`).join('') || '<p class="lock">Earlier entries will appear here.</p>'}`;
},

interviews() {
  if (ivSel !== null) return ivDetail();
  const w = curWeek(), list = teamIvs();
  return `<div class="row spread"><div><h1>Customer conversations</h1><p class="sub">${list.length} logged · ${wkIv(w).length} of ${target()} counted this week</p></div><button class="btn pri" data-new="iv">+ Log conversation</button></div>
  ${list.length ? `<table class="stack"><thead><tr><th>ID</th><th>Date</th><th>Who</th><th>Led by</th><th>Week</th><th>Target match</th><th>Counts toward ${target()}</th><th>Test criterion</th><th>PULL scorecard</th></tr></thead><tbody>${list.map(v => `<tr class="click" data-i="${v.id}" tabindex="0"><td>${v.code}</td><td>${v.held_on ? fmtD(new Date(v.held_on + 'T00:00:00')) : '—'}</td><td>${esc(v.interviewee)}</td><td>${esc(v.conducted_by)}</td><td>${v.week}</td><td>${v.target_match || '—'}</td><td>${counts(v) ? '<span class="tag ok">Yes</span>' : `<span class="tag warn">No</span><div class="lock">${whyNot(v)}</div>`}</td><td>${v.criterion === 1 ? '<span class="tag ok">Meets it</span>' : v.criterion === 0 ? '<span class="tag">Doesn\'t</span>' : '<span class="lock">n/a</span>'}</td><td style="white-space:nowrap">${dots(v.scores)}</td></tr>`).join('')}</tbody></table>` : '<div class="box empty">No conversations yet. Log your first one.</div>'}
  <p class="lock" style="margin-top:10px">Scorecard dots, in order: Project, Unavoidable, Looking, Lacking. <span class="dot"></span>confirmed <span class="dot bad"></span>contradicted <span class="dot idle"></span>didn’t come up. Test criterion is n/a unless that week has a conversation test. A conversation counts toward the weekly ${target()} when it’s with the target customer, all four scorecard elements are marked, and every confirmed or contradicted element has a quote.</p>`;
},

experiments() {
  if (exSel !== null) return exDetail();
  const w = curWeek(), list = teamTests(), next = !testOf(w) && w >= 1 && !lockedFor(w) ? w : (w + 1 <= S.cohort.weeks && !testOf(w + 1) ? w + 1 : null);
  return `<div class="row spread"><div><h1>Tests</h1><p class="sub">Optional. A short test, 3–4 days, with the kill line set before it starts. Start it after a Wednesday workshop and close it out before Tuesday’s entry. One per week at most.</p></div><div style="text-align:right">${next ? `<button class="btn pri" data-new="ex" data-wk="${next}">+ Set up a Week ${next} test</button><div class="lock" style="margin-top:4px">${next === w ? 'Runs this week' : 'Starts ' + fmtDay(weekStart(next))}</div>` : ''}</div></div>
  <div class="box quote"><b>How tests work.</b> A test can be a round of conversations scored against one criterion, or a practical test (landing page, pre-sale, pilot offer, concierge run). Practical tests give stronger evidence and fit best in the Growth sprint. Decide up front what result would make you change course, and write it down before you start. Your ${target()} weekly conversations are due either way.</div>
  ${list.length ? `<table class="stack"><thead><tr><th>Week</th><th>Test</th><th>Method</th><th>Tests</th><th>Kill line</th><th>Result</th></tr></thead><tbody>${list.map(e => `<tr class="click" data-e="${e.id}" tabindex="0"><td>${e.week}</td><td>${esc(e.name)}</td><td>${e.method === 'iv' ? 'Conversations' : 'Practical'}</td><td>${esc(e.element)}</td><td>${e.pass} of ${e.n}</td><td>${res(e)}</td></tr>`).join('')}</tbody></table>` : '<div class="box empty">No tests yet. They’re optional; set one up when a part of your PULL statement needs more than conversations to check.</div>'}`;
},

team() {
  const t = team(), mem = S.members.filter(m => m.team_id === T()), me = S.me;
  return `<h1>Company</h1><p class="sub">Your company profile, your One Metric That Matters, and how you work with your interns. Visible to you, any co-founders, and the program team.</p>
  <div class="box"><h3>Company</h3><div class="grid"><div><label for="tn">Company name</label><input id="tn" value="${esc(t.name)}"></div><div><label for="tv">One-line description</label><input id="tv" value="${esc(t.venture)}"></div><div><label for="tweb">Website</label><input id="tweb" type="url" value="${esc(t.website)}" placeholder="https://"></div><div><label for="tst">Stage</label><select id="tst">${STAGES.map(([v, l]) => `<option value="${v}" ${t.stage === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  <label for="tw5">Why you for this problem</label><p class="hint">The edge you have: experience, access to customers, skills. This becomes your founder-fit answer at Demo Day.</p><textarea id="tw5" rows="2">${esc(t.why_us)}</textarea></div>
  <h2>One Metric That Matters</h2><div class="box"><p class="hint">The one number that tells you you’re moving forward right now. Not a vanity metric: nights booked, not listings; messages sent, not sign-ups. You’ll log it in each weekly entry.</p>
  <div class="grid"><div><label for="om1">My OMTM is…</label><input id="om1" value="${esc(t.omtm_metric)}" placeholder="Paid pilot sign-ups"></div><div><label for="om2">I will measure it by…</label><input id="om2" value="${esc(t.omtm_measure)}" placeholder="Counting signed pilot agreements"></div><div><label for="om3">My 30-day target</label><input id="om3" type="number" step="any" value="${t.omtm_target ?? ''}"></div></div></div>
  <h2>Founders</h2><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>What they bring</th></tr></thead><tbody>${mem.map(m => m.user_id === me.user_id
    ? `<tr><td><input id="mn" value="${esc(m.name)}" aria-label="Your name"></td><td><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></td><td><input id="mp" value="${esc(m.phone)}" aria-label="Your phone"></td><td><input id="mb" value="${esc(m.brings)}" aria-label="What you bring" placeholder="Experience, access, skills"></td></tr>`
    : `<tr><td><b>${esc(m.name || '—')}</b></td><td><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></td><td style="white-space:nowrap">${esc(m.phone)}</td><td>${esc(m.brings)}</td></tr>`).join('')}</tbody></table>
  <p class="lock">You can edit your own row. The program team manages who’s on each company.</p>
  <h2>Working with your interns</h2><div class="box">
  <label for="tw1">When and where you meet them</label><p class="hint">The Tuesday 10am check-in, plus anything else you’ve agreed.</p><input id="tw1" value="${esc(t.meet)}">
  <label for="tw2">Main channel between meetings</label><input id="tw2" value="${esc(t.channel)}" placeholder="Email thread, Slack, group text…">
  <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn pri" data-saveteam="1">Save</button></div></div>`;
},

math() {
  const w = Math.max(curWeek(), 1), d = ueCur ?? (ueCur = ueAt(w)), c = ueCalc(d), first = teamUe()[0]?.data || blankUe(), mN = measuredN(d), lk = lockedFor(w), snaps = teamUe();
  return `<h1>Unit economics</h1><p class="sub">Optional. Six numbers for founders who are pricing or selling already. Every number starts as a guess; replace guesses with measured numbers from tests and sales as you get them. Each week keeps its own snapshot.</p>
  <div class="row spread" style="margin-bottom:12px"><span class="lock">Editing the Week ${w} snapshot${teamUe().some(u => u.week === w) ? '' : ' (copied from your last one until you change something)'}</span><span id="svst">${savedLbl()}</span></div>
  <div class="grid"><div class="box"><h3>LTV : CAC</h3><div class="result" id="ueR">${c.ratio.toFixed(1)}×</div><p class="lock" id="ueRn">${c.ratio >= 3 ? '3× or more is the usual rule of thumb for a healthy business.' : 'Under the usual 3× rule of thumb. Find the number that moves it most.'}</p></div>
  <div class="box"><h3>Inputs measured</h3><div class="result" id="ueM">${mN} of 6</div><p class="lock">The rest are still guesses.</p></div></div>
  <div class="box"><div class="grid" id="ueOut" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))">${ueOut(c)}</div></div>
  <h2>Inputs</h2><table class="stack"><thead><tr><th>Number</th><th>Now</th><th>Guessed or measured</th><th>Source</th><th>First guess</th></tr></thead><tbody>${UE.map(([k, l, u, h]) => `<tr><td><b>${l}</b><div class="lock">${h}</div></td><td><input type="number" step="any" data-ue="${k}" value="${esc(d[k].v)}" aria-label="${l}${u === '%' ? ' (%)' : u === '$' ? ' ($)' : ''}" ${lk ? 'disabled' : ''}></td><td><div class="seg"><label><input type="radio" name="m${k}" data-uem="${k}" value="g" ${!d[k].m ? 'checked' : ''} ${lk ? 'disabled' : ''}><span>Guessed</span></label><label><input type="radio" name="m${k}" data-uem="${k}" value="m" ${d[k].m ? 'checked' : ''} ${lk ? 'disabled' : ''}><span>Measured</span></label></div></td><td><input data-ues="${k}" placeholder="Test, conversation or source" value="${esc(d[k].src)}" ${lk ? 'disabled' : ''}></td><td class="n">${fmtU(u, first[k]?.v)}</td></tr>`).join('')}</tbody></table>
  <p class="lock" id="ueWarn">A number marked measured needs a source.</p>
  <h2>Week by week</h2>${snaps.length ? `<div class="scroll"><table><thead><tr><th>Week</th><th class="n">Price</th><th class="n">Cost to deliver</th><th class="n">LTV</th><th class="n">CAC</th><th class="n">LTV : CAC</th><th class="n">Measured</th></tr></thead><tbody>${snaps.map(s => { const v = { ...blankUe(), ...s.data }, x = ueCalc(v); return `<tr><td>${s.week}</td><td class="n">${fmtU('$', v.price.v)}</td><td class="n">${fmtU('$', v.ctd.v)}</td><td class="n">${usd(x.ltv)}</td><td class="n">${usd(x.cac)}</td><td class="n"><b>${x.ratio.toFixed(1)}×</b></td><td class="n">${measuredN(v)} of 6</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="lock">Snapshots appear here once you save numbers.</p>'}`;
},

dashboard() {
  S.viewTeam = null; nav();
  const w = curWeek(), n = target();
  const rows = S.teams.map(t => {
    const P = S.pull.filter(p => p.team_id === t.id).sort((a, b) => a.week - b.week), e = P.find(p => p.week === w);
    const ivn = S.ivs.filter(i => i.team_id === t.id && i.week === w && counts(i)).length;
    const tw = S.tests.find(x => x.team_id === t.id && x.week === w);
    let same = 0; for (let i = P.length - 1; i > 0 && K.every(k => P[i][k] === P[i - 1][k]); i--) same++;
    const lo = latestOmtm(t.id);
    const why = [!e?.submitted_at && (w || e) && ['bad', e ? 'Entry not submitted' : 'No entry yet'], w && ivn < n && ['warn', `${ivn} of ${n} conversations`], e?.short_reason && ['warn', 'Short reason given'], w && !t.omtm_metric && ['warn', 'No OMTM set'], w && t.omtm_metric && e && e.omtm_value == null && ['warn', 'No metric number'], same >= 3 && ['warn', `No PULL change in ${same} weeks`]].filter(Boolean);
    return { t, e, ivn, tw, lo, why, members: S.members.filter(m => m.team_id === t.id).length };
  }).sort((a, b) => b.why.filter(x => x[0] === 'bad').length - a.why.filter(x => x[0] === 'bad').length || b.why.length - a.why.length || a.t.name.localeCompare(b.t.name));
  const need = rows.filter(r => r.why.length).length;
  if (!S.teams.length) return `<h1>All companies</h1><div class="box empty">No companies yet. <a href="#roster">Load the roster</a> to create them.</div>`;
  return `<h1>All companies · ${w ? 'Week ' + w : 'Before Week 1'}</h1><p class="sub">Entries are due ${fmtDay(entryDue(w))} at 11:59pm, before the ${fmtDay(weekDue(w))} workshop. <b>${need} of ${rows.length} companies need attention.</b> Click a company to open its pages.</p>
  <table class="stack"><thead><tr><th>Company</th><th>Needs attention</th><th>Win · Challenge · Goal</th><th class="n">Conversations</th><th class="n">OMTM</th><th>Test</th></tr></thead><tbody>${rows.map(r => {
    const g = r.e && (r.e.win || r.e.challenge || r.e.goal) ? `<div style="font-size:14px;line-height:1.4">${r.e.win ? `<div><span class="lock">Win:</span> ${esc(r.e.win)}</div>` : ''}${r.e.challenge ? `<div><span class="lock">Challenge:</span> ${esc(r.e.challenge)}</div>` : ''}${r.e.goal ? `<div><span class="lock">Goal:</span> ${esc(r.e.goal)}</div>` : ''}</div>` : '<span class="lock">—</span>';
    return `<tr class="click" data-team="${r.t.id}" tabindex="0"><td><b>${esc(r.t.name)}</b><div class="lock">${esc(STAGES.find(x => x[0] === r.t.stage)?.[0] ? STAGES.find(x => x[0] === r.t.stage)[1] : '')}${r.t.stage ? ' · ' : ''}${r.members} founder${r.members === 1 ? '' : 's'}</div></td><td><div class="why">${r.why.length ? r.why.map(([c, x]) => `<span class="tag ${c}">${x}</span>`).join('') : '<span class="tag ok">On track</span>'}</div></td><td style="min-width:220px">${g}</td><td class="n">${r.ivn} / ${n}</td><td class="n">${r.t.omtm_metric ? `<b>${r.lo ? omtmVal(r.lo.omtm_value) : '—'}</b>${r.t.omtm_target != null ? ` <span class="lock">/ ${omtmVal(r.t.omtm_target)}</span>` : ''}<div class="lock">${esc(r.t.omtm_metric)}</div>` : '<span class="lock">Not set</span>'}</td><td>${r.tw ? res(r.tw) : '<span class="lock">—</span>'}</td></tr>`;
  }).join('')}</tbody></table>`;
},

roster() {
  S.viewTeam = null; nav();
  const byTeam = S.teams.map(t => [t, S.members.filter(m => m.team_id === t.id)]), ins = S.members.filter(m => m.role === 'staff');
  return `<h1>Roster</h1><p class="sub">Add founders and staff, reset passwords, and move people between companies.</p>
  <div class="box"><h3>Add founders</h3><p class="hint">One per line: <span class="mono">email, name, company</span>. Companies are created as needed; co-founders share one company. Existing founders are moved if their company changed. You can paste straight from a spreadsheet or the Airtable applications export.</p>
  <textarea id="rin" rows="6" class="mono" placeholder="dana@example.com, Dana Ruiz, Example Co"></textarea>
  <div class="row" style="margin-top:12px"><button class="btn pri" data-roster="1">Create accounts</button><span class="lock">Each new person gets a temporary password, shown once below. They choose their own when they first sign in.</span></div></div>
  ${rosterOut ? `<div class="box" style="border-color:var(--accent)"><div class="row spread"><h3 style="margin:0">Logins to send</h3><div class="row"><button class="btn" data-copyroster="1">Copy all</button><button class="btn" data-dlroster="1">Download CSV</button></div></div><p class="hint" style="margin-top:8px">Temporary passwords are shown only now. Send each person their own line along with the site address: <span class="mono">${esc(location.origin + location.pathname)}</span></p>
   <table class="stack"><thead><tr><th>Email</th><th>Name</th><th>Company</th><th>Result</th><th>Temporary password</th></tr></thead><tbody>${rosterOut.map(r => `<tr><td>${esc(r.email)}</td><td>${esc(r.name || '')}</td><td>${esc(r.team || (r.role === 'staff' ? 'Staff' : ''))}</td><td>${r.status === 'created' ? '<span class="tag ok">Created</span>' : r.status === 'moved' ? '<span class="tag warn">Moved</span>' : r.status === 'exists' ? '<span class="tag">Already on roster</span>' : r.status === 'reset' ? '<span class="tag warn">Password reset</span>' : `<span class="tag bad">Error</span><div class="lock">${esc(r.error)}</div>`}</td><td class="mono">${esc(r.password || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <h2>Companies</h2>${byTeam.length ? byTeam.map(([t, ms]) => `<details ${ms.length ? '' : 'open'}><summary><b>${esc(t.name)}</b><span class="lock">${ms.length} member${ms.length === 1 ? '' : 's'}</span></summary><div>${ms.length ? `<table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead><tbody>${ms.map(m => `<tr><td>${esc(m.name || '—')}</td><td>${esc(m.email)}</td><td>${m.must_change_password ? '<span class="tag warn">Hasn’t signed in yet</span>' : '<span class="tag ok">Active</span>'}</td><td><div class="row" style="gap:6px"><button class="btn" data-reset="${m.user_id}">Reset password</button><select data-move="${m.user_id}" aria-label="Move ${esc(m.name || m.email)} to another company" style="width:auto"><option value="">Move to…</option>${S.teams.filter(x => x.id !== t.id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><button class="btn danger" data-remove="${m.user_id}">Remove</button></div></td></tr>`).join('')}</tbody></table>` : '<p class="lock">No founders. Empty companies can be deleted in Supabase, or reused.</p>'}</div></details>`).join('') : '<p class="lock">No companies yet.</p>'}
  <h2>Staff</h2><div class="box"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Actions</th></tr></thead><tbody>${ins.map(m => `<tr><td>${esc(m.name || '—')}</td><td>${esc(m.email)}</td><td>${m.user_id === S.me.user_id ? '<span class="lock">You</span>' : `<div class="row" style="gap:6px"><button class="btn" data-reset="${m.user_id}">Reset password</button><button class="btn danger" data-remove="${m.user_id}">Remove</button></div>`}</td></tr>`).join('')}</tbody></table>
  <h3 style="margin-top:18px">Add a staff member</h3><div class="grid"><div><label for="ie">Email</label><input id="ie" type="email"></div><div><label for="iname">Name</label><input id="iname"></div></div>
  <div class="row" style="margin-top:12px"><button class="btn" data-addins="1">Add staff member</button><span class="lock">Staff see every company and can manage the roster.</span></div></div>`;
},

settings() {
  S.viewTeam = null; nav(); const c = S.cohort;
  return `<h1>Program settings</h1><p class="sub">Dates drive the week counter, due dates and when entries lock.</p>
  <div class="box"><div class="grid"><div><label for="cn">Program name</label><input id="cn" value="${esc(c.name)}"></div>
  <div><label for="cs">Week 1 starts</label><p class="hint" style="margin-top:0">The Thursday after the first Wednesday workshop.</p><input id="cs" type="date" value="${esc(c.start_date)}"><p class="hint" id="csh" style="margin-top:4px"></p></div>
  <div><label for="cw">Number of weeks</label><input id="cw" type="number" min="1" max="20" value="${c.weeks}"></div>
  <div><label for="ci">Customer conversations per week</label><input id="ci" type="number" min="0" value="${c.interviews_per_week}"></div></div>
  <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn pri" data-savecohort="1">Save</button></div></div>
  <div class="box"><h3>How the calendar works</h3><p style="margin:0">The first Wednesday workshop is when founders write their starting PULL statement. Week 1 starts the next day. Each week runs Thursday through the following Wednesday workshop. The weekly entry is due Tuesday at 11:59pm. Founders can keep editing a week until the end of its workshop day, then it locks for them. The starting statement stays open until Week 1's workshop. Staff can always edit.</p>
  <p class="lock" style="margin:10px 0 0">With these settings: Week 1 starts ${fmtDay(startD())}. The last workshop is ${fmtDay(weekDue(c.weeks))}.</p></div>`;
},
};

// ---------- detail screens ----------
let ivFull = null;
function ivDetail() {
  const isNew = ivSel === 'new', w = curWeek();
  const v = isNew ? (ivFull ||= { id: null, code: 'New', week: w, held_on: new Date().toISOString().slice(0, 10), interviewee: '', location: '', conducted_by: S.me.name || '', target_match: null, scores: ['', '', '', ''], quotes: ['', '', '', ''], criterion: null, criterion_quote: '', transcript: '', surprises: '', notes: '' }) : ivFull;
  if (!v) return '<p class="lock">Loading…</p>';
  const lk = lockedFor(v.week), dis = lk ? 'disabled' : '';
  const hyp = teamPull().filter(p => p.week < v.week).pop() || teamPull().pop();
  const te = testOf(v.week);
  const tbox = te && te.method === 'iv' ? `<h2>Week ${v.week} test</h2><div class="box"><p style="margin-top:0"><b>Criterion:</b> ${esc(te.action)}</p><div class="seg"><label><input type="radio" name="crit" value="1" ${v.criterion === 1 ? 'checked' : ''} ${dis}><span>Meets it</span></label><label><input type="radio" name="crit" value="0" ${v.criterion === 0 ? 'checked' : ''} ${dis}><span>Doesn’t</span></label></div><input id="ivcq" style="margin-top:8px" placeholder="Quote that shows it (required)" value="${esc(v.criterion_quote)}" ${dis}><p class="lock">This tallies into the Week ${v.week} test automatically.</p></div>`
    : `<div class="box" style="margin-top:18px">${te ? `<b>Week ${v.week} is a practical-test week.</b> This conversation counts toward your ${target()} for the week, but isn’t scored against the test.` : `<b>No conversation test in Week ${v.week}.</b> That’s fine; tests are optional. This still counts toward your ${target()} for the week.`}</div>`;
  const weeks = Array.from({ length: S.cohort.weeks + 1 }, (_, i) => i).filter(i => isIns() || !lockedFor(i) || i === v.week);
  return `<button class="back" data-back="iv">← All conversations</button><h1>${esc(v.code)}${isNew ? ' conversation' : ''}</h1><p class="sub">Week ${v.week} conversation${lk ? ' · locked' : ''}</p>
  ${hyp ? `<div class="box quote"><div class="k">The PULL statement you’re checking</div>${pullSent(hyp)}</div>` : ''}
  <div class="grid"><div><label for="ivwho">Who you talked to (role, company)</label><input id="ivwho" value="${esc(v.interviewee)}" ${dis}></div><div><label for="ivdate">Date</label><input id="ivdate" type="date" value="${esc(v.held_on || '')}" ${dis}></div><div><label for="ivwk">Counts in week</label><select id="ivwk" ${dis}>${weeks.map(i => `<option value="${i}" ${i === v.week ? 'selected' : ''}>${i ? 'Week ' + i : 'Before Week 1'}</option>`).join('')}</select></div><div><label for="ivwhere">Where</label><input id="ivwhere" value="${esc(v.location)}" ${dis}></div><div><label for="ivby">Led by</label><input id="ivby" value="${esc(v.conducted_by)}" ${dis}></div><div><label for="ivmatch">Matches the target customer?</label><select id="ivmatch" ${dis}><option value="" ${!v.target_match ? 'selected' : ''}>Choose…</option><option ${v.target_match === 'Yes' ? 'selected' : ''}>Yes</option><option ${v.target_match === 'No' ? 'selected' : ''}>No</option></select></div></div>
  ${tbox}
  <label for="ivtr">Transcript</label><textarea id="ivtr" rows="6" placeholder="Paste transcript" ${dis}>${esc(v.transcript)}</textarea>
  <h2>PULL scorecard</h2><p class="hint">Mark all four. Confirmed and contradicted each need a quote from the transcript.</p><div class="box">${SCN.map((f, j) => `<div class="sc"><b>${f}</b><div><div class="seg">${[['c', 'Confirmed'], ['x', 'Contradicted'], ['n', "Didn't come up"]].map(([k, t]) => `<label><input type="radio" name="s${j}" value="${k}" ${v.scores[j] === k ? 'checked' : ''} ${dis}><span>${t}</span></label>`).join('')}</div><input id="q${j}" style="margin-top:8px" placeholder="Supporting quote (required if confirmed or contradicted)" value="${esc(v.quotes[j])}" ${dis}></div></div>`).join('')}</div>
  <label for="ivsur">Surprises: anything outside your current PULL statement</label><textarea id="ivsur" ${dis}>${esc(v.surprises)}</textarea>
  <label for="ivnotes">Other notes</label><textarea id="ivnotes" ${dis}>${esc(v.notes)}</textarea>
  ${lk ? '' : `<div class="row" style="margin-top:14px"><button class="btn pri" data-saveiv="1">Save conversation</button>${isNew ? '' : '<button class="btn danger" data-deliv="1">Delete</button>'}<span class="lock">Saves even if incomplete. The log shows whether it counts toward your ${target()}.</span></div>`}`;
}

let newEx = null;
function exDetail() {
  const isNew = exSel === 'new';
  const e = isNew ? newEx : teamTests().find(x => x.id === exSel);
  if (!e) return '<p class="lock">Not found.</p>';
  const dis = isNew ? '' : 'disabled';
  const method = `<label for="xM">Method</label><select id="xM" ${dis}><option value="iv" ${e.method === 'iv' ? 'selected' : ''}>Customer conversations</option><option value="prac" ${e.method === 'prac' ? 'selected' : ''}>Practical test</option></select>
  ${e.method === 'prac' ? `<label for="xKind">Type of practical test</label><select id="xKind" ${dis}>${KINDS.map(k => `<option ${k === e.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
  <label for="xd">How the test works</label><p class="hint" id="hxd">What you’ll build or offer, exactly what people see (including any price), how you’ll reach them, and the dates it runs. Someone outside your company should be able to rerun it from this description.</p><textarea id="xd" aria-describedby="hxd" rows="4" ${dis}>${esc(e.design)}</textarea>
  <label>Unit economics numbers this test measures</label><p class="hint">Pick the guesses this test will replace with a measured number. Optional, but most practical tests should measure at least one.</p><div class="row">${UE.map(([k, l]) => `<label style="font-weight:400;margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" data-meas="${k}" style="width:auto" ${dis} ${(e.measures || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>`
    : `<label for="xd">Who you’ll talk to and how you’ll ask</label><p class="hint" id="hxd">Where you’ll find them, and the question that gets at the criterion without leading. Ask about the last time it happened, not whether they’d want a fix.</p><textarea id="xd" aria-describedby="hxd" rows="3" ${dis}>${esc(e.design)}</textarea>`}`;
  const kill = e.method === 'iv' ? `<h3 style="margin-top:16px">Kill line</h3><label for="xAct">What counts as a yes</label><p class="hint">Something they did, not something they said. “Spent $X or N hours on it” beats “says it’s frustrating”.</p><input id="xAct" ${dis} value="${esc(e.action)}"><div class="grid"><div><label for="xN">Target-customer conversations (3 minimum)</label><input id="xN" type="number" min="3" ${dis} value="${esc(e.n)}"></div><div><label for="xPass">Minimum yeses to pass</label><input id="xPass" type="number" min="1" ${dis} value="${esc(e.pass)}"></div></div>`
    : `<h3 style="margin-top:16px">Kill line</h3><div class="grid"><div><label for="xAct">Action measured</label><input id="xAct" ${dis} value="${esc(e.action)}"></div><div><label for="xN">People exposed</label><input id="xN" type="number" min="1" ${dis} value="${esc(e.n)}"></div><div><label for="xPass">Minimum to pass</label><input id="xPass" type="number" min="1" ${dis} value="${esc(e.pass)}"></div></div><p class="lock">Separate from the test: ${target()} target-customer conversations are still due this week.</p>`;
  const setup = `<div class="box"><div class="row spread"><h2 style="margin:0">Setup · before it starts</h2>${isNew ? '' : '<span class="lock">Locked on save</span>'}</div>
  <div class="grid"><div><label for="xName">Test name</label><input id="xName" ${dis} value="${esc(e.name)}"></div><div><label for="xEl">PULL element tested</label><select id="xEl" ${dis}>${F.map(x => `<option ${x === e.element ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
  ${method}<label for="xPred">Prediction</label><p class="hint">The result you expect and why. This is the outcome, not the setup.</p><input id="xPred" ${dis} value="${esc(e.prediction)}">${kill}
  ${isNew ? '<div id="xerr"></div><div class="row" style="margin-top:14px"><button class="btn pri" data-saveex="1">Save and lock setup</button><span class="lock">After saving, the setup can’t be changed. The program team can fix mistakes.</span></div>' : ''}</div>`;
  const top = `<button class="back" data-back="ex">← All tests</button>`;
  if (isNew) return top + `<h1>Set up Week ${e.week} test</h1><p class="sub">Runs in Week ${e.week} (${fmtDay(weekStart(e.week))} to ${fmtDay(weekDue(e.week))}). Aim for 3–4 days and close it out before your ${fmtDay(entryDue(e.week))} entry. Choose customer conversations or a practical test.</p>` + setup;
  if (!launched(e.week)) return top + `<h1>Week ${e.week}: ${esc(e.name)}</h1><p class="sub">${e.method === 'iv' ? 'Conversation test' : 'Practical test'} · set up and locked</p>` + setup + `<div class="box quote"><b>Starts ${fmtDay(weekStart(e.week))}.</b> ${e.method === 'iv' ? `Conversations logged in Week ${e.week} will be scored against the criterion and tallied automatically.` : 'Close-out opens once it’s running.'} Close it out before your ${fmtDay(entryDue(e.week))} entry.</div>`;
  const open = !e.closed_at && !lockedFor(e.week), o = outcome(e);
  const out = e.method === 'iv' ? `<div class="grid"><div><label>Target-customer conversations logged</label><input disabled value="${o.reached}"></div><div><label>Met the criterion</label><input disabled value="${o.got}"></div></div><p class="lock">Tallied from the conversation log. These numbers can’t be edited.</p>`
    : `<div class="grid"><div><label for="xr">People actually reached</label><input id="xr" type="number" min="0" value="${e.reached ?? ''}" ${open ? '' : 'disabled'}></div><div><label for="xg">Took the action</label><input id="xg" type="number" min="0" value="${e.got ?? ''}" ${open ? '' : 'disabled'}></div></div>`;
  return top + `<h1>Week ${e.week}: ${esc(e.name)}</h1><p class="sub">${e.method === 'iv' ? 'Conversation test' : 'Practical test' + (e.kind ? ' · ' + esc(e.kind) : '')}</p>` + setup + `
  <div class="box"><h2 style="margin:0 0 4px">Close-out · before your ${fmtDay(entryDue(e.week))} entry</h2>${out}
  <div id="xres" style="margin:16px 0"></div>
  ${e.method === 'prac' ? `<label for="xev">Evidence (screenshot, export or link)</label><input id="xev" value="${esc(e.evidence)}" ${open ? '' : 'disabled'}>` : ''}
  <label for="xsur">What surprised you?</label><textarea id="xsur" ${open ? '' : 'disabled'}>${esc(e.surprise)}</textarea>
  <label for="xmean">What it means for your PULL statement</label><textarea id="xmean" ${open ? '' : 'disabled'}>${esc(e.meaning)}</textarea>
  <p class="lock">This answer carries into this week’s entry, under “What you learned.”</p>
  ${e.measures?.length ? `<div class="box"><b>Update unit economics.</b> This test measures ${e.measures.map(k => UE.find(u => u[0] === k)[1].toLowerCase()).join(' and ')}. ${e.measures.includes('conv') ? (e.closed_at ? 'The measured conversion was saved to Unit economics with this test as the source.' : 'On close-out, the measured conversion replaces the guess on the Unit economics page, with this test as the source.') : ''} <a href="#math">Open unit economics</a></div>` : ''}
  ${open ? '<div class="row"><button class="btn pri" data-closeex="1">Close out test</button><span class="lock">Locks the result and adds it to this week’s entry.</span></div>' : e.closed_at ? `<p class="lock">Closed out ${fmtD(new Date(e.closed_at))}.</p>` : '<p class="lock">This week is locked.</p>'}</div>`;
}
function calc() {
  const o = $('xres'); if (!o || exSel === 'new') return; const e = teamTests().find(x => x.id === exSel); if (!e) return;
  let r, g;
  if (e.method === 'iv') ({ reached: r, got: g } = tally(e));
  else { if ($('xr').value === '' || $('xg').value === '') { o.innerHTML = '<p class="lock">Enter results to see pass or fail against the kill line.</p>'; return; } r = +$('xr').value; g = +$('xg').value; }
  const ok = g >= e.pass;
  o.innerHTML = `<div class="result">${ok ? 'Pass' : 'Fail'} · ${g} of ${r}</div><div class="meter"><i style="width:${Math.min(100, g / e.n * 100)}%"></i><b style="left:${Math.min(100, e.pass / e.n * 100)}%"></b></div><p class="lock">Kill line: ${e.pass} of ${e.n}. Marked automatically.${e.method === 'prac' && r < e.n ? ` Reached ${r} of ${e.n} planned.` : ''}</p>`;
}
function ueOut(c) { return [['Contribution per sale', usd(c.contrib), Math.round(c.margin * 100) + '% margin'], ['Customer lifetime value', usd(c.ltv), 'contribution × purchases × years'], ['Cost to acquire a customer', usd(c.cac), 'reach cost ÷ share who buy'], ['Payback', c.payback ? c.payback.toFixed(1) + ' months' : '—', 'months of contribution to earn back CAC']].map(([a, b, d]) => `<div><div class="lock">${a}</div><div style="font-size:22px;font-weight:700">${b}</div><div class="lock">${d}</div></div>`).join(''); }

// ---------- per-view hooks ----------
let ueCur = null;
const after = {
  experiments: calc,
  settings() { const h = () => { const v = $('cs').value; const d = v && new Date(v + 'T00:00:00'); $('csh').textContent = d ? (d.getDay() === 4 ? `Thursday ✓ First workshop: ${fmtDay(addD(d, -1))}.` : `That’s a ${d.toLocaleDateString('en-US', { weekday: 'long' })}. Week 1 should start on the Thursday after the first Wednesday workshop.`) : ''; }; $('cs').oninput = h; h(); },
};

// ---------- saving ----------
async function saveIv() {
  const g = id => $(id), isNew = ivSel === 'new';
  const row = {
    week: +g('ivwk').value, held_on: g('ivdate').value || null, interviewee: g('ivwho').value.trim() || 'Unnamed', location: g('ivwhere').value, conducted_by: g('ivby').value,
    target_match: g('ivmatch').value || null, scores: [0, 1, 2, 3].map(j => document.querySelector(`input[name=s${j}]:checked`)?.value || ''), quotes: [0, 1, 2, 3].map(j => g('q' + j).value),
    surprises: g('ivsur').value, notes: g('ivnotes').value, transcript: g('ivtr').value,
  };
  const cr = document.querySelector('input[name=crit]:checked'); row.criterion = cr ? +cr.value : (isNew ? null : ivFull.criterion); if (g('ivcq')) row.criterion_quote = g('ivcq').value;
  try {
    if (isNew) await q(sb.from('interviews').insert({ ...row, team_id: T(), code: 'new' }));
    else await q(sb.from('interviews').update(row).eq('id', ivSel));
    await reload('interviews'); ivSel = null; ivFull = null; toast('Conversation saved'); render();
  } catch (e) { fail(e); }
}
async function saveEx() {
  const g = id => $(id), v = id => (g(id)?.value || '').trim();
  const miss = [['xName', 'test name'], ['xd', 'how the test works'], ['xPred', 'prediction'], ['xAct', 'what counts'], ['xN', 'how many people'], ['xPass', 'minimum to pass']].filter(([id]) => !v(id)).map(x => x[1]);
  const m = g('xM').value; if (m === 'iv' && v('xN') && +v('xN') < 3) miss.push('at least 3 conversations');
  if (v('xN') && v('xPass') && +v('xPass') > +v('xN')) miss.push('a minimum no bigger than the total');
  if (miss.length) { g('xerr').innerHTML = `<div class="err"><b>Still needed:</b> ${miss.join(', ')}.</div>`; return; }
  try {
    await q(sb.from('tests').insert({ team_id: T(), week: newEx.week, method: m, kind: m === 'prac' ? g('xKind').value : '', name: v('xName'), element: g('xEl').value, design: v('xd'), prediction: v('xPred'), action: v('xAct'), n: +v('xN'), pass: +v('xPass'), measures: [...document.querySelectorAll('[data-meas]:checked')].map(c => c.dataset.meas) }));
    await reload('tests'); newEx = null; exSel = null; toast('Test saved and locked'); render();
  } catch (e) { fail(e); }
}
async function closeEx() {
  const e = teamTests().find(x => x.id === exSel), g = id => $(id), upd = { surprise: g('xsur').value, meaning: g('xmean').value, closed_at: new Date().toISOString() };
  if (e.method === 'prac') { if (g('xr').value === '' || g('xg').value === '') { g('xres').innerHTML = '<div class="err"><b>Enter both numbers</b> before closing out.</div>'; return; } upd.reached = +g('xr').value; upd.got = +g('xg').value; upd.evidence = g('xev').value; }
  if (!confirm('Close out this test? The result locks and can’t be changed.')) return;
  try {
    const d = await q(sb.from('tests').update(upd).eq('id', e.id).select().single());
    const o = outcome(d);
    if ((d.measures || []).includes('conv') && o.reached) {
      const w = Math.max(curWeek(), 1), data = ueAt(w); data.conv = { v: +(o.got / o.reached * 100).toFixed(1), m: true, src: `Week ${d.week} test: ${o.got} of ${o.reached}` };
      await q(sb.from('unit_econ').upsert({ team_id: T(), week: w, data }, { onConflict: 'team_id,week' })); await reload('unit_econ'); ueCur = null;
    }
    const cur = teamPull().find(p => p.week === d.week);
    const line = `Week ${d.week} test ${o.got >= d.pass ? 'passed' : 'failed'}: ${o.got} of ${o.reached} against a kill line of ${d.pass} of ${d.n}. ${d.meaning}`.trim();
    if (!cur || !cur.learned) { const ce = curEntry(); if (pullWeek() === d.week) { editPull('learned', line); } }
    await reload('tests'); toast('Test closed out'); render();
  } catch (err) { fail(err); }
}
const saveUe = debounce(async () => {
  const w = Math.max(curWeek(), 1); setSave('busy');
  try { await q(sb.from('unit_econ').upsert({ team_id: T(), week: w, data: ueCur }, { onConflict: 'team_id,week' })); await reload('unit_econ'); setSave('ok'); }
  catch (e) { setSave('err'); fail(e); }
}, 700);

// ---------- events ----------
M.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-tab],[data-i],[data-e],[data-new],[data-back],[data-saveiv],[data-deliv],[data-saveex],[data-closeex],[data-submit],[data-revert],[data-ev],[data-team],[data-saveteam],[data-roster],[data-copyroster],[data-dlroster],[data-reset],[data-remove],[data-addins],[data-savecohort]');
  if (!t) return; const d = t.dataset;
  if (d.saveiv) return saveIv();
  if (d.deliv) { if (!confirm('Delete this conversation?')) return; try { await q(sb.from('interviews').delete().eq('id', ivSel)); await reload('interviews'); ivSel = null; ivFull = null; render(); } catch (e) { fail(e); } return; }
  if (d.saveex) return saveEx();
  if (d.closeex) return closeEx();
  if (d.submit) { const { cur } = curEntry(); if (!confirm('Submit this entry? You can keep editing until the end of the workshop day, but it will show as submitted.')) return; try { await savePullNow(); const r = await q(sb.from('pull_entries').update({ submitted_at: new Date().toISOString() }).eq('team_id', T()).eq('week', pullWeek()).select().single()); S.pull = S.pull.filter(p => p.id !== r.id).concat(r); toast('Submitted'); render(); } catch (e) { fail(e); } return; }
  if (d.revert) { const { prev } = curEntry(); editPull(d.revert, prev[d.revert]); render(); return; }
  if (d.ev) { const { cur } = curEntry(); const ev2 = cur.evidence.includes(d.ev) ? cur.evidence.filter(x => x !== d.ev) : [...cur.evidence, d.ev]; editPull('evidence', ev2); render(); return; }
  if (d.tab) { tab = d.tab; render(); return; }
  if (d.team) { S.viewTeam = d.team; ueCur = null; location.hash = 'home'; render(); return; }
  if (d.i) { ivSel = d.i; ivFull = null; render(); try { ivFull = await q(sb.from('interviews').select('*').eq('id', d.i).single()); render(); } catch (e) { fail(e, 'Couldn’t load'); } return; }
  if (d.e) { ev.preventDefault(); exSel = d.e; if (location.hash !== '#experiments') history.replaceState(null, '', '#experiments'); render(); return; }
  if (d.new === 'iv') { ivSel = 'new'; ivFull = null; render(); return; }
  if (d.new === 'ex') { exSel = 'new'; newEx = { week: +d.wk, method: 'iv', kind: '', name: '', element: 'Target customer', design: '', prediction: '', action: '', n: '', pass: '', measures: [] }; render(); return; }
  if (d.back) { ivSel = null; exSel = null; ivFull = null; render(); return; }
  if (d.saveteam) {
    const g = id => $(id).value;
    try {
      const tgt = g('om3').trim();
      await q(sb.from('teams').update({ name: g('tn').trim() || team().name, venture: g('tv'), website: g('tweb').trim(), stage: g('tst'), meet: g('tw1'), channel: g('tw2'), why_us: g('tw5'), omtm_metric: g('om1').trim(), omtm_measure: g('om2').trim(), omtm_target: tgt === '' ? null : +tgt }).eq('id', T()));
      if ($('mn')) await q(sb.from('members').update({ name: g('mn'), phone: g('mp'), brings: g('mb') }).eq('user_id', S.me.user_id));
      await Promise.all([reload('teams'), reload('members')]); toast('Saved'); render();
    } catch (e) { fail(e); } return;
  }
  if (d.roster) {
    const rows = $('rin').value.split(/\n/).map(l => l.split(/\t|,/).map(s => s.trim())).filter(r => r[0]).map(([email, name, company]) => ({ email, name, company }));
    if (!rows.length) return toast('Paste at least one line', true);
    t.disabled = true; t.textContent = 'Creating…';
    try { const { data, error } = await sb.functions.invoke('admin', { body: { action: 'load_roster', rows } }); if (error) throw new Error((await error.context?.json?.())?.error || error.message); rosterOut = data.results; await Promise.all([reload('teams'), reload('members')]); render(); }
    catch (e) { fail(e, 'Roster not loaded'); t.disabled = false; t.textContent = 'Create accounts'; } return;
  }
  if (d.addins) {
    const email = $('ie').value.trim(); if (!email) return toast('Enter an email', true);
    try { const { data, error } = await sb.functions.invoke('admin', { body: { action: 'load_roster', rows: [{ email, name: $('iname').value.trim(), role: 'staff' }] } }); if (error) throw new Error((await error.context?.json?.())?.error || error.message); rosterOut = data.results; await reload('members'); render(); }
    catch (e) { fail(e, 'Not added'); } return;
  }
  if (d.copyroster || d.dlroster) {
    const site = location.origin + location.pathname, lines = rosterOut.filter(r => r.password);
    if (d.copyroster) { await navigator.clipboard.writeText(lines.map(r => `${r.name || r.email}: sign in to the Camel Accelerator tracker at ${site} with ${r.email} and temporary password ${r.password}`).join('\n')); toast('Copied'); }
    else { const csv = 'email,name,company,temporary_password,site\n' + lines.map(r => [r.email, r.name, r.team, r.password, site].map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'camel-logins.csv'; a.click(); }
    return;
  }
  if (d.reset) {
    const m = S.members.find(x => x.user_id === d.reset); if (!confirm(`Reset the password for ${m.name || m.email}? Their current password stops working.`)) return;
    try { const { data, error } = await sb.functions.invoke('admin', { body: { action: 'reset_password', user_id: d.reset } }); if (error) throw new Error((await error.context?.json?.())?.error || error.message); rosterOut = [{ email: data.email, name: m.name, team: S.teams.find(x => x.id === m.team_id)?.name, status: 'reset', password: data.password }]; await reload('members'); render(); }
    catch (e) { fail(e, 'Not reset'); } return;
  }
  if (d.remove) {
    const m = S.members.find(x => x.user_id === d.remove); if (!confirm(`Remove ${m.name || m.email}? Their login is deleted. Their company’s work stays.`)) return;
    try { const { error } = await sb.functions.invoke('admin', { body: { action: 'remove_member', user_id: d.remove } }); if (error) throw new Error((await error.context?.json?.())?.error || error.message); await reload('members'); toast('Removed'); render(); }
    catch (e) { fail(e, 'Not removed'); } return;
  }
  if (d.savecohort) {
    try { await q(sb.from('cohorts').update({ name: $('cn').value.trim(), start_date: $('cs').value, weeks: +$('cw').value, interviews_per_week: +$('ci').value }).eq('id', S.cohort.id)); S.cohort = await q(sb.from('cohorts').select('*').single()); toast('Saved'); render(); }
    catch (e) { fail(e); } return;
  }
});
async function savePullNow() { const { draft } = curEntry(); if (draft) editPull('who', curEntry().cur.who); await new Promise(r => setTimeout(r, 800)); }

M.addEventListener('change', async ev => {
  const el = ev.target;
  if (el.id === 'xM' && newEx) { const g = id => $(id)?.value ?? ''; Object.assign(newEx, { name: g('xName'), element: g('xEl'), prediction: g('xPred'), design: g('xd'), action: g('xAct'), n: g('xN'), pass: g('xPass'), method: el.value }); render(); return; }
  if (el.dataset.move) {
    try { const { error } = await sb.functions.invoke('admin', { body: { action: 'move_member', user_id: el.dataset.move, team_id: el.value } }); if (error) throw new Error((await error.context?.json?.())?.error || error.message); await reload('members'); toast('Moved'); render(); }
    catch (e) { fail(e, 'Not moved'); }
  }
  if (el.dataset.uem) { ueCur[el.dataset.uem].m = el.value === 'm'; uePaint(); saveUe(); }
});
M.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('tr.click')) ev.target.click(); });
const refreshSub = debounce(() => { const box = $('subbox'); if (!box || tab !== 'journal') return; const tmp = document.createElement('div'); tmp.innerHTML = V.pull(); const nb = tmp.querySelector('#subbox'); if (nb) box.innerHTML = nb.innerHTML; }, 250);
function uePaint() {
  const c = ueCalc(ueCur);
  $('ueR').textContent = c.ratio.toFixed(1) + '×'; $('ueRn').textContent = c.ratio >= 3 ? '3× or more is the usual rule of thumb for a healthy business.' : 'Under the usual 3× rule of thumb. Find the number that moves it most.';
  $('ueM').textContent = measuredN(ueCur) + ' of 6'; $('ueOut').innerHTML = ueOut(c);
  const bad = UE.filter(([k]) => ueCur[k].m && !String(ueCur[k].src).trim()).map(x => x[1]);
  $('ueWarn').innerHTML = bad.length ? `<span class="tag warn">Add a source for: ${bad.join(', ')}</span>` : 'A number marked measured needs a source.';
}
M.addEventListener('input', ev => {
  const el = ev.target, d = el.dataset;
  if (d.ue) { ueCur[d.ue].v = el.value === '' ? '' : +el.value; uePaint(); saveUe(); return; }
  if (d.ues) { ueCur[d.ues].src = el.value; uePaint(); saveUe(); return; }
  if (el.id === 'xr' || el.id === 'xg') { calc(); return; }
  if (d.pf) { editPull(d.pf, el.value); refreshSub(); return; }
  if (d.pn) { editPull(d.pn, el.value === '' ? null : +el.value); refreshSub(); return; }
  if (d.pk) {
    editPull(d.pk, el.value); const { cur, prev } = curEntry();
    if (prev) $('ind' + d.pk).innerHTML = cur[d.pk] !== prev[d.pk] ? `<span class="tag warn">Changed from ${prev.week ? 'Week ' + prev.week : 'start'}</span> <button class="back act" style="min-height:0;padding:0 0 0 6px;font-size:13px" data-revert="${d.pk}">Revert</button>` : `<span class="lock">Same as ${prev.week ? 'Week ' + prev.week : 'start'}</span>`;
    $('psent').innerHTML = pullSent(cur); refreshSub();
  }
});

sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && S.me) { S.me = null; loginScreen(); } });
start();
