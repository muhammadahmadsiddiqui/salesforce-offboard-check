import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHECKS } from '../extension/checks.js';
import { compareReplacement, scan, verdict } from '../extension/scan.js';

const USER = { Id: '005000000000001AAA', Name: 'Priya Nair', Username: 'priya@acme.example', IsActive: true, ProfileId: 'p1', Profile: { Name: 'Sales' } };

/** An org where nothing mentions the user. Each test adds what it needs. */
const org = ({ metadata = {}, rows = {}, tooling = {}, counts = {}, search = [], childRelationships = [], fields = [], objects = [], fail } = {}) => {
  const from = (soql) => soql.match(/ FROM (\w+)/)[1];
  const answer = (source, soql) => {
    if (fail === from(soql)) throw new Error('No access');
    const value = source[from(soql)];
    return (typeof value === 'function' ? value(soql) : value) ?? [];
  };
  return {
    query: async (soql) => (/SELECT Id, Name, Username, IsActive, LastLoginDate/.test(soql) ? [USER] : answer(rows, soql)),
    toolingQuery: async (soql) => answer(tooling, soql),
    count: async (soql) => counts[from(soql)] ?? 0,
    toolingSearch: async () => search,
    describeGlobal: async () => objects.map((name) => ({ name, labelPlural: `${name}s`, queryable: true, layoutable: true })),
    describe: async () => ({ fields, childRelationships }),
    recordCounts: async () => Object.entries(counts).map(([name, count]) => ({ name, count })),
    metadata: async (type) => metadata[type] ?? [],
  };
};
const run = async (setup, options) => scan(org(setup), USER.Id, options);
const find = (report, title) => report.findings.find((f) => f.title.includes(title));

test('a user nothing depends on gets a clean result', async () => {
  const report = await run();
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.problems, []);
  assert.equal(verdict(report).state, 'ok');
});

test('email alerts, field updates and workflow tasks block, outbound messages only break', async () => {
  const report = await run({
    metadata: {
      Workflow: [
        {
          fullName: ['Case'],
          alerts: [{ fullName: ['Escalated'], description: ['Escalated'], recipients: [{ recipient: [USER.Username], type: ['user'] }] }],
          fieldUpdates: [{ fullName: ['Owner'], name: ['Set owner'], lookupValue: [USER.Username] }],
          tasks: [{ fullName: ['Call'], assignedTo: [USER.Username] }],
          outboundMessages: [{ fullName: ['ERP'], name: ['ERP'], integrationUser: [USER.Username] }],
        },
      ],
    },
  });
  assert.equal(find(report, 'Email alerts').level, 'block');
  assert.equal(find(report, 'field updates').level, 'block');
  assert.equal(find(report, 'tasks are assigned').level, 'block');
  assert.equal(find(report, 'Outbound').level, 'break');
  assert.equal(find(report, 'Email alerts').items[0].label, 'Case › Escalated');
  assert.equal(verdict(report).state, 'no');
  assert.equal(verdict(report).detail, '3 things to change first.');
});

test('an inactive approval process is only worth a look', async () => {
  const process = (active) => ({ fullName: ['Opportunity.Discount'], label: ['Discount'], active: [active], approvalStep: [{ label: ['Director'], assignedApprover: [{ approver: [{ name: [USER.Username], type: ['user'] }] }] }] });
  const active = await run({ metadata: { ApprovalProcess: [process('true')] } });
  assert.equal(active.findings[0].level, 'break');
  assert.equal(active.findings[0].items[0].label, 'Discount › Director');
  const inactive = await run({ metadata: { ApprovalProcess: [process('false')] } });
  assert.equal(inactive.findings[0].level, 'review');
  assert.match(inactive.findings[0].title, /^Inactive: approval/);
});

test('assignment and escalation rules block even when they are inactive', async () => {
  const report = await run({
    metadata: {
      AssignmentRules: [{ fullName: ['Lead'], assignmentRule: [{ fullName: ['Web leads'], active: ['false'], ruleEntry: [{ assignedTo: [USER.Username] }] }] }],
      EscalationRules: [{ fullName: ['Case'], escalationRule: [{ fullName: ['Urgent'], active: ['false'], ruleEntry: [{ escalationAction: [{ assignedTo: [USER.Username] }] }] }] }],
    },
  });
  assert.deepEqual(report.findings.map((f) => [f.level, f.items[0].label]), [['block', 'Lead › Web leads'], ['block', 'Case › Urgent']]);
});

test('case settings block', async () => {
  const report = await run({ tooling: { CaseSettings: [{ Metadata: { defaultCaseOwner: USER.Username, defaultCaseUser: 'other@acme.example', emailToCase: null } }] } });
  assert.deepEqual(find(report, 'Support settings').items, [{ label: 'Default case owner' }]);
});

test('flows are read one by one and installed ones are skipped', async () => {
  const report = await run({
    tooling: {
      Flow: (soql) =>
        soql.includes('Status')
          ? [{ Id: 'f1', MasterLabel: 'Route lead' }, { Id: 'f2', MasterLabel: 'Installed', ManageableState: 'installed' }]
          : [{ Metadata: { label: 'Route lead', assignments: [{ label: 'Set owner', value: { stringValue: USER.Id } }] } }],
    },
  });
  assert.equal(find(report, 'Flows').items.length, 1);
  assert.equal(find(report, 'Flows').items[0].detail, 'Set owner');
});

test('integrations are separated from personal apps, and failed logins and browsers are ignored', async () => {
  const login = (Application, LoginType, logins, Status = 'Success') => ({ Application, LoginType, logins, Status, latest: '2026-12-01T00:00:00Z' });
  const report = await run({
    rows: {
      LoginHistory: [login('MuleSoft', 'Remote Access 2.0', 900), login('MuleSoft', 'Other Apex API', 100), login('Browser', 'Application', 40), login('Hacker', 'Other Apex API', 5, 'Invalid Password'), login('Salesforce for iOS', 'Remote Access 2.0', 3)],
      OauthToken: [{ AppName: 'MuleSoft', LastUsedDate: '2026-12-02T00:00:00Z' }, { AppName: 'Zapier', LastUsedDate: '2026-11-02T00:00:00Z' }],
    },
  });
  assert.deepEqual(find(report, 'integrations log in').items.map((i) => `${i.label}: ${i.detail}`), ['MuleSoft: 1,000 logins in 90 days, last used 2026-12-01', 'Zapier: last used 2026-11-02']);
  assert.deepEqual(find(report, 'Personal apps').items.map((i) => i.label), ['Salesforce for iOS']);
});

test('a queue is only a problem when nobody else is in it', async () => {
  const member = (GroupId, Name, Type) => ({ GroupId, Group: { Name, Type } });
  const report = await run({
    rows: { GroupMember: (soql) => (soql.includes('COUNT') ? [{ GroupId: 'q1', members: 1 }, { GroupId: 'q2', members: 4 }, { GroupId: 'g1', members: 1 }] : [member('q1', 'Refunds', 'Queue'), member('q2', 'Support', 'Queue'), member('g1', 'Sales', 'Regular')]) },
  });
  assert.deepEqual(find(report, 'Nobody else').items, [{ label: 'Refunds' }]);
  assert.deepEqual(find(report, 'queues with other people').items, [{ label: 'Support' }]);
  assert.deepEqual(find(report, 'public groups').items, [{ label: 'Sales' }]);
});

test('a custom hierarchy field blocks, a manager does not', async () => {
  const report = await run({
    fields: [{ name: 'Buddy__c', label: 'Buddy', custom: true, referenceTo: ['User'] }],
    rows: { User: [{ Id: 'u2', Name: 'Mia', ManagerId: USER.Id, Buddy__c: USER.Id }] },
  });
  assert.equal(find(report, 'custom hierarchy').level, 'block');
  assert.equal(find(report, 'Manager').level, 'break');
});

test('the last admin and your own user are called out', async () => {
  const report = await run({ rows: { PermissionSetAssignment: [{ AssigneeId: USER.Id }, { AssigneeId: USER.Id }] } }, { me: USER.Id });
  assert.ok(find(report, 'Last full admin'));
  assert.equal(find(report, 'This is you').level, 'block');
  const two = await run({ rows: { PermissionSetAssignment: [{ AssigneeId: USER.Id }, { AssigneeId: 'u2' }] } }, { me: 'u2' });
  assert.deepEqual(two.findings, []);
});

test('records are counted per lookup and empty standard objects are skipped', async () => {
  const report = await run({
    objects: ['Account', 'Project__c', 'Unused'],
    counts: { Account: 12, Project__c: 3 },
    childRelationships: [
      { childSObject: 'Account', field: 'OwnerId' },
      { childSObject: 'Account', field: 'CreatedById' },
      { childSObject: 'Project__c', field: 'Lead_Engineer__c' },
      { childSObject: 'Unused', field: 'OwnerId' },
      { childSObject: 'Hidden', field: 'OwnerId' },
    ],
  });
  assert.equal(find(report, 'owned by').count, 12);
  assert.equal(find(report, 'point to').items[0].label, 'Project__cs (Lead_Engineer__c)');
});

test('a check that fails is reported and changes the verdict', async () => {
  const report = await run({ fail: 'Dashboard' });
  assert.deepEqual(report.problems, [{ name: 'Dashboards', reason: 'No access' }]);
  assert.equal(verdict(report).state, 'warn');
});

test('progress reaches the number of checks', async () => {
  const seen = [];
  await run({}, { onProgress: (done, total) => seen.push([done, total]) });
  assert.deepEqual(seen.at(-1), [CHECKS.length, CHECKS.length]);
});

test('the replacement comparison lists only what is missing', async () => {
  const client = org({
    rows: {
      PermissionSetAssignment: [
        { AssigneeId: USER.Id, PermissionSet: { Label: 'CPQ' } },
        { AssigneeId: USER.Id, PermissionSet: { Label: 'Reports' } },
        { AssigneeId: 'u2', PermissionSet: { Label: 'Reports' } },
      ],
    },
  });
  const base = client.query;
  client.query = async (soql) => (soql.includes("Id = 'u2'") ? [{ Id: 'u2', Name: 'Mia', IsActive: false, ProfileId: 'p2', Profile: { Name: 'Support' } }] : base(soql));
  const { gaps, notes } = await compareReplacement(client, USER, 'u2');
  assert.deepEqual(gaps, [{ title: 'Permission sets and groups', items: ['CPQ'] }]);
  assert.equal(notes.length, 2);
});
