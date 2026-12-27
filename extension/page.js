import { MANUAL, plural } from './checks.js';
import { connect } from './client.js';
import { HEADINGS, toChecklist, toCsv } from './export.js';
import { userPicker } from './picker.js';
import { compareReplacement, LEVELS, loadUser, scan, verdict } from './scan.js';
import { contains } from './soql.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child !== undefined));
  return node;
};
const params = new URLSearchParams(location.hash.slice(1));
const host = params.get('host') ?? '';
const link = (url, textContent, props = {}) => el('a', { href: `https://${host}${url}`, target: '_blank', rel: 'noreferrer', textContent, ...props });

const send = async (request) => {
  const { data, error } = await chrome.runtime.sendMessage({ host, request });
  if (error) throw new Error(error);
  return data;
};

let connection;
const client = () => (connection ??= connect(send).catch((error) => {
  connection = undefined;
  throw error;
}));
const showError = (error) => $('result').replaceChildren(el('p', { className: 'error', textContent: error.message }));

const findUsers = async (text) =>
  (await client()).query(
    `SELECT Id, Name, Username, IsActive FROM User WHERE (Name LIKE ${contains(text)} OR Username LIKE ${contains(text)}) AND UserType != 'AutomatedProcess' ORDER BY IsActive DESC, Name LIMIT 8`
  );

const itemView = (item) =>
  el('li', {}, item.url ? link(item.url, item.label) : el('div', { textContent: item.label }), el('span', { textContent: [item.count?.toLocaleString('en-US'), item.detail].filter(Boolean).join(' · ') }));

const findingView = (finding, open) =>
  el(
    'details',
    { className: `finding ${finding.level}`, open },
    el('summary', {}, el('span', { className: 'count', textContent: finding.count.toLocaleString('en-US') }), el('div', {}, el('b', { textContent: finding.title }), el('span', { textContent: finding.fix }))),
    el('div', { className: 'body' }, el('ul', { className: 'items' }, ...finding.items.map(itemView)), finding.url ? link(finding.url, 'Open in Setup', { className: 'setup' }) : undefined)
  );

const levelView = (level, findings) => el('section', { className: 'level', id: level }, el('h3', { textContent: HEADINGS[level] }), ...findings.map((f) => findingView(f, level === 'block' || level === 'break')));

const plainSection = (id, title, intro, items) => el('section', { className: 'level', id }, el('h3', { textContent: title }), el('div', { className: 'plain' }, intro ? el('p', { textContent: intro }) : undefined, el('ul', {}, ...items)));

const replacementView = ({ other, gaps, notes }) => {
  const items = [...notes, ...gaps.map((gap) => `${gap.title}: ${gap.items.join(', ')}`)];
  return plainSection('takeover', `What ${other.Name} is missing to take over`, undefined, (items.length > 0 ? items : ['Nothing. Same profile, permission sets, licenses, queues and groups.']).map((textContent) => el('li', { textContent })));
};

const download = (name, text) => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const show = (report, replacement) => {
  const { user, findings, problems, checks } = report;
  const { state, text, detail } = verdict(report);
  const copy = el('button', { type: 'button', textContent: 'Copy as checklist' });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(toChecklist(report, new Date().toISOString().slice(0, 10)));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = "Couldn't copy";
    }
    setTimeout(() => (copy.textContent = 'Copy as checklist'), 2000);
  });
  const csv = el('button', { type: 'button', textContent: 'Download CSV' });
  csv.addEventListener('click', () => download(`offboard-${user.Username}.csv`, toCsv(report)));
  const print = el('button', { type: 'button', textContent: 'Print or save as PDF' });
  print.addEventListener('click', () => window.print());

  const groups = LEVELS.map((level) => [level, findings.filter((f) => f.level === level)]).filter(([, found]) => found.length > 0);
  const lastLogin = user.LastLoginDate ? `last login ${user.LastLoginDate.slice(0, 10)}` : 'never logged in';
  $('result').replaceChildren(
    el('div', { className: `verdict ${state}` }, el('h2', { textContent: text }), el('p', { textContent: detail })),
    el('p', { className: 'who', textContent: [user.Username, user.Profile?.Name, user.UserRole?.Name, lastLogin].filter(Boolean).join(' · ') }),
    el('div', { className: 'tools' }, copy, csv, print),
    ...groups.map(([level, found]) => levelView(level, found)),
    ...(replacement ? [replacementView(replacement)] : []),
    plainSection('manual', 'Check these by hand', "Salesforce can refuse because of these settings too, but it doesn't let any tool read them.", MANUAL.map((m) => el('li', {}, link(m.url, m.label), ` in ${m.where}`))),
    ...(problems.length > 0 ? [plainSection('problems', 'Could not be checked', `${plural(checks - new Set(problems.map((p) => p.name)).size, 'check')} finished. These didn't:`, problems.map((p) => el('li', { textContent: `${p.name}: ${p.reason.replace(/\s+/g, ' ').trim()}` })))] : [])
  );
  const jump = (id, label, count) => {
    const a = el('a', { href: `#${id}` }, label, el('b', { textContent: count }));
    a.addEventListener('click', (event) => {
      event.preventDefault();
      $(id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    return a;
  };
  $('summary').replaceChildren(...groups.map(([level, found]) => jump(level, HEADINGS[level], found.reduce((sum, f) => sum + (level === 'handover' ? 1 : f.count), 0))), jump('manual', 'Check these by hand', MANUAL.length), ...(problems.length > 0 ? [jump('problems', 'Could not be checked', problems.length)] : []));
};

const user = userPicker($('user'), $('user-list'), { findUsers, showError });
const other = userPicker($('other'), $('other-list'), { findUsers, showError });

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = event.target.querySelector('[type=submit]');
  submit.disabled = true;
  submit.textContent = 'Checking…';
  $('summary').replaceChildren();
  $('result').replaceChildren(el('p', { textContent: 'Looking everywhere this person is used…' }));
  $('progress').value = 0;
  $('progress').hidden = false;
  try {
    const [id, otherId] = [await user.value(), await other.value()];
    if (id === otherId) throw new Error('Pick two different people.');
    const org = await client();
    const report = await scan(org, id, { me: await org.whoAmI(), onProgress: (done, total) => ($('progress').value = done / total) });
    show(report, otherId && (await compareReplacement(org, report.user, otherId)));
  } catch (error) {
    showError(error);
  } finally {
    submit.disabled = false;
    submit.textContent = 'Check again';
    $('progress').hidden = true;
  }
});

if (!/\.(lightning\.force|my\.salesforce-setup)\.com$/.test(host)) {
  $('form').querySelectorAll('input, button').forEach((field) => (field.disabled = true));
  showError(new Error('Open Salesforce first, then click the Offboard Check icon from that tab.'));
} else {
  $('org').textContent = host.replace(/\.(lightning\.force|my\.salesforce-setup)\.com$/, '');
  if (params.get('user')) {
    try {
      user.pick(await loadUser(await client(), params.get('user')));
      $('form').requestSubmit();
    } catch (error) {
      showError(error);
    }
  } else $('user').focus();
}
