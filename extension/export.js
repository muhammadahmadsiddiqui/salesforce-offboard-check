import { MANUAL } from './checks.js';

export const HEADINGS = {
  block: 'Salesforce refuses until you change these',
  break: 'These stop working',
  handover: 'Work to hand over',
  review: 'Worth a look',
};

const describeItem = (item) => [item.count === undefined ? item.label : `${item.label}: ${item.count.toLocaleString('en-US')}`, item.detail].filter(Boolean).join(' — ');

/** A checklist to paste into a ticket or a chat. */
export const toChecklist = ({ user, findings, problems }, date) => {
  const lines = [`# Offboarding ${user.Name} (${user.Username})`, `Checked on ${date}`];
  for (const [level, heading] of Object.entries(HEADINGS)) {
    const found = findings.filter((f) => f.level === level);
    if (found.length === 0) continue;
    lines.push('', `## ${heading}`);
    for (const finding of found) lines.push(`- [ ] **${finding.title}.** ${finding.fix}`, ...finding.items.map((item) => `  - ${describeItem(item)}`));
  }
  lines.push('', '## Check by hand', ...MANUAL.map((m) => `- [ ] ${m.label} (${m.where})`));
  if (problems.length > 0) lines.push('', '## Could not be checked', ...problems.map((p) => `- [ ] ${p.name}: ${p.reason.replace(/\s+/g, ' ').trim()}`));
  return `${lines.join('\n')}\n`;
};

const cell = (value) => {
  const text = String(value ?? '');
  // A spreadsheet would run these as formulas
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const toCsv = ({ findings }) =>
  [['Level', 'Finding', 'Item', 'Detail', 'Count', 'What to do'], ...findings.flatMap((f) => f.items.map((i) => [HEADINGS[f.level], f.title, i.label, i.detail, i.count ?? 1, f.fix]))].map((row) => row.map(cell).join(',')).join('\r\n');
