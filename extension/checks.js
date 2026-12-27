import { pool } from './client.js';
import { findMentions, matcher } from './mentions.js';
import { quote, searchTerm } from './soql.js';

/**
 * Levels, from most to least urgent:
 *   block     Salesforce refuses to deactivate the user
 *   break     something stops working once the user is inactive
 *   handover  work that needs a new owner
 *   review    worth a look, but nothing fails by itself
 */
const setup = (path) => `/lightning/setup/${path}`;
const classic = (page, address) => setup(`${page}/page?address=${encodeURIComponent(address)}`);
const record = (id) => `/lightning/r/${id}/view`;
const plural = (count, word) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
const flag = (node, key) => [node?.[key]].flat()[0] !== 'false';
const unique = (items) => [...new Map(items.map((item) => [item.label + (item.detail ?? ''), item])).values()];

/** Metadata types whose components can name a user, and what that means for each. */
const COMPONENTS = [
  {
    type: 'Workflow',
    parts: {
      alerts: { level: 'block', title: 'Email alerts are sent to this person', fix: 'Replace the recipient in each alert.', url: setup('WorkflowEmails/home') },
      fieldUpdates: { level: 'block', title: 'Workflow field updates set this person as a value', fix: 'Pick someone else in each field update.', url: setup('WorkflowFieldUpdates/home') },
      tasks: { level: 'block', title: 'Workflow tasks are assigned to this person', fix: 'Assign each task to someone else.', url: setup('WorkflowTasks/home') },
      outboundMessages: { level: 'break', title: 'Outbound messages are sent as this person', fix: 'Change the user to send as.', url: setup('WorkflowOutboundMessaging/home') },
    },
    fallback: { level: 'break', title: 'Workflow rules mention this person', fix: 'Replace the user in each rule.', url: setup('WorkflowRules/home') },
  },
  { type: 'ApprovalProcess', active: true, fallback: { level: 'break', title: 'Approval processes depend on this person', fix: 'Replace the approver, submitter or recipient. An active process may need a new version.', url: setup('ApprovalProcesses/home') } },
  // Salesforce refuses for inactive assignment and escalation rules too
  { type: 'AssignmentRules', each: 'assignmentRule', fallback: { level: 'block', title: 'Assignment rules give new records to this person', fix: 'Assign each rule entry to someone else or to a queue.', url: setup('CaseRules/home') } },
  { type: 'EscalationRules', each: 'escalationRule', fallback: { level: 'block', title: 'Case escalations go to this person', fix: 'Change who each escalation action notifies or assigns.', url: setup('CaseEscRules/home') } },
  { type: 'AutoResponseRules', each: 'autoResponseRule', active: true, fallback: { level: 'break', title: 'Auto-response rules use this person', fix: 'Replace the user in each rule entry.', url: setup('CaseResponses/home') } },
  { type: 'EntitlementProcess', active: true, fallback: { level: 'break', title: 'Entitlement processes use this person', fix: 'Replace the user in each milestone action.', url: setup('SlaProcess/home') } },
  { type: 'ValidationRule', active: true, fallback: { level: 'break', title: 'Validation rules mention this person', fix: 'Use a custom permission in the formula instead of a person.', url: setup('ObjectManager/home') } },
  { type: 'CustomSite', active: true, fallback: { level: 'break', title: 'Sites depend on this person', fix: 'Change the site contact and the default owner for guest records.', url: setup('CustomDomain/home') } },
  { type: 'ConnectedApp', fallback: { level: 'break', title: 'Connected apps run as this person', fix: 'Choose another run-as user in the app policies.', url: setup('NavigationMenus/home') } },
  { type: 'ExtlClntAppOauthConfigurablePolicies', fallback: { level: 'break', title: 'External client apps run as this person', fix: 'Choose another run-as user in the app policies.', url: setup('ManageExternalClientApplication/home') } },
  { type: 'EmailServicesFunction', active: true, fallback: { level: 'break', title: 'Inbound email addresses run as this person', fix: 'Change the context user of each email service address.', url: setup('EmailToApexFunction/home') } },
  { type: 'PlatformEventSubscriberConfig', fallback: { level: 'break', title: 'Platform event triggers run as this person', fix: 'Choose another running user in the subscriber configuration.' } },
  { type: 'TransactionSecurityPolicy', active: true, fallback: { level: 'break', title: 'Security policies run as or notify this person', fix: 'Replace the user in each policy.', url: setup('TransactionSecurityNew/home') } },
  { type: 'AnalyticSnapshot', fallback: { level: 'break', title: 'Reporting snapshots run as this person', fix: 'Choose another running user.', url: setup('AnalyticSnapshots/home') } },
  { type: 'CustomLabels', each: 'labels', fallback: { level: 'review', title: 'Custom labels contain this person', fix: 'Find where the label is used, then change the value.', url: setup('ExternalStrings/home') } },
  { type: 'CustomMetadata', fallback: { level: 'review', title: 'Custom metadata records contain this person', fix: 'Find where the record is used, then change the value.', url: setup('CustomMetadata/home') } },
];

const readable = (key) => key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const componentCheck = ({ type, parts = {}, fallback, each, active }) => ({
  name: `${type} metadata`,
  run: async ({ client, matches }) => {
    const components = await client.metadata(type);
    const groups = new Map();
    for (const component of components) {
      for (const part of each ? (component[each] ?? []) : [component]) {
        if (typeof part !== 'object') continue;
        const inactive = active && (!flag(part, 'active') || !flag(part, 'isActive'));
        for (const { keys, names } of findMentions(part, matches)) {
          const base = Object.hasOwn(parts, keys[0]) ? parts[keys[0]] : fallback;
          const kind = inactive ? { ...base, level: 'review', title: `Inactive: ${base.title[0].toLowerCase()}${base.title.slice(1)}` } : base;
          const owner = component.fullName[0];
          const path = [...new Set([...(each && owner !== type ? [owner] : []), ...(names.length > 0 ? names : [owner])])];
          if (!groups.has(kind.title)) groups.set(kind.title, { ...kind, items: [] });
          groups.get(kind.title).items.push({ label: path.join(' › '), detail: readable(keys.filter((key) => key !== 'name' && key !== 'value').at(-1) ?? '') });
        }
      }
    }
    return [...groups.values()].map((group) => ({ ...group, items: unique(group.items) }));
  },
});

// Apps a person uses for themself, so nothing else depends on the login
const PERSONAL_APP = /^(salesforce for (ios|android|outlook)|salesforce mobile|salesforce(dx| cli)|platform cli|trailhead|salesforce (chatter|authenticator)|outlook|lightning (for|sync))/i;
const BROWSER_LOGIN = /^(application|saml|employee login|customer service portal|partner portal|passwordless|lightning login)/i;

const OWNED_NOISE = /^(FlowRecord|FlowInterview|FlowOrchestration|Dashboard$|EmailTemplate$|Content(Document|Version)|ConversationEntry|ConvEntry|Devops|DataMask|FinanceBalance|Privacy|Image$|ListEmail|Task$|Event$|ProcessException$|WorkBadge|ApprovalSubmission|BatchJob)/;
const MORE_LOOKUPS = new Map([
  ['AccountTeamMember.UserId', 'account team memberships'],
  ['OpportunityTeamMember.UserId', 'opportunity team memberships'],
  ['CaseTeamMember.MemberId', 'case team memberships'],
  ['UserTerritory2Association.UserId', 'territory assignments'],
  ['FlowOrchestrationWorkItem.AssigneeId', 'orchestration work items'],
  ['Contract.CompanySignedId', 'contracts they signed'],
]);
const OPEN_WORK = [
  { object: 'Opportunity', where: 'IsClosed = false', label: 'Open opportunities' },
  { object: 'Case', where: 'IsClosed = false', label: 'Open cases' },
  { object: 'Lead', where: 'IsConverted = false', label: 'Leads not converted yet' },
  { object: 'Task', where: 'IsClosed = false', label: 'Open tasks' },
  { object: 'Event', where: 'EndDateTime >= TODAY', label: 'Upcoming events' },
];

const JOB_TYPES = { 0: 'data export', 3: 'dashboard refresh', 4: 'reporting snapshot', 7: 'scheduled Apex', 8: 'report run', A: 'report subscription' };

export const CHECKS = [
  ...COMPONENTS.map(componentCheck),
  {
    name: 'Case settings',
    run: async ({ client, matches }) => {
      const [settings] = await client.toolingQuery('SELECT Id, Metadata FROM CaseSettings');
      const items = [
        ['defaultCaseOwner', 'Default case owner'],
        ['defaultCaseUser', 'Automated case user'],
      ].filter(([key]) => matches(settings?.Metadata?.[key] ?? '')).map(([, label]) => ({ label }));
      const routing = findMentions(settings?.Metadata?.emailToCase ?? {}, matches);
      if (routing.length > 0) items.push({ label: 'Email-to-Case routing address', detail: 'case owner' });
      return [{ level: 'block', title: 'Support settings point to this person', fix: 'Choose another user or a queue in Support Settings.', url: setup('CaseSettings/home'), items }];
    },
  },
  {
    name: 'Flows',
    run: async ({ client, matches }) => {
      const active = await client.toolingQuery("SELECT Id, MasterLabel, ManageableState FROM Flow WHERE Status = 'Active'");
      const readableFlows = active.filter((flow) => flow.ManageableState !== 'installed');
      const hits = await pool(readableFlows, 6, async (flow) => {
        const [version] = await client.toolingQuery(`SELECT Id, Metadata FROM Flow WHERE Id = ${quote(flow.Id)}`);
        return findMentions(version?.Metadata ?? {}, matches).map(({ names }) => ({
          label: flow.MasterLabel,
          detail: names.filter((name) => name !== flow.MasterLabel).at(-1),
          url: `/builder_platform_interaction/flowBuilder.app?flowId=${flow.Id}`,
        }));
      });
      return [{ level: 'break', title: 'Flows have this person hardcoded', fix: 'Replace the person in each flow. A queue, custom label or Get Records step avoids this next time.', url: setup('Flows/home'), items: unique(hits.flat()) }];
    },
  },
  {
    name: 'Apex and Visualforce code',
    run: async ({ client, user }) => {
      const found = await Promise.all(
        [`${user.Id.slice(0, 15)}*`, `"${searchTerm(user.Username)}"`].map((term) => client.toolingSearch(`FIND {${term}} IN ALL FIELDS RETURNING ApexClass(Id, Name), ApexTrigger(Id, Name), ApexPage(Id, Name)`))
      );
      const kinds = { ApexClass: ['ApexClasses', 'Apex class'], ApexTrigger: ['ApexTriggers', 'Apex trigger'], ApexPage: ['ApexPages', 'Visualforce page'] };
      const items = unique(found.flat().map(({ Id, Name, attributes }) => ({ label: Name, detail: kinds[attributes.type][1], url: classic(kinds[attributes.type][0], `/${Id}`) })));
      return [{ level: 'break', title: 'Code has this person hardcoded', fix: 'Ask a developer to move the user into a custom setting or custom metadata.', url: setup('ApexClasses/home'), items }];
    },
  },
  {
    name: 'Logins by apps',
    run: async ({ client, user }) => {
      const logins = await client.query(`SELECT Application, LoginType, Status, COUNT(Id) logins, MAX(LoginTime) latest FROM LoginHistory WHERE UserId = ${quote(user.Id)} AND LoginTime = LAST_N_DAYS:90 GROUP BY Application, LoginType, Status`);
      const tokens = await client.query(`SELECT AppName, UseCount, LastUsedDate FROM OauthToken WHERE UserId = ${quote(user.Id)} AND LastUsedDate = LAST_N_DAYS:90`);
      const apps = new Map();
      const add = (name, count, latest) => {
        const app = apps.get(name) ?? { logins: 0, latest: '' };
        apps.set(name, { logins: app.logins + count, latest: latest > app.latest ? latest : app.latest });
      };
      // Status can't be filtered in the query itself
      logins.filter((l) => l.Status === 'Success' && l.Application !== 'Browser' && !BROWSER_LOGIN.test(l.LoginType)).forEach((l) => add(l.Application ?? l.LoginType, l.logins, l.latest ?? ''));
      tokens.forEach((t) => apps.has(t.AppName) || add(t.AppName, 0, t.LastUsedDate ?? ''));
      const items = [...apps].map(([label, { logins: n, latest }]) => ({ label, detail: `${n > 0 ? `${plural(n, 'login')} in 90 days, ` : ''}last used ${latest.slice(0, 10)}` }));
      const url = classic('ManageUsers', `/${user.Id}?noredirect=1`);
      return [
        { level: 'break', title: 'Apps and integrations log in as this person', fix: 'Move each integration to its own integration user and test it before you deactivate.', url, items: items.filter((i) => !PERSONAL_APP.test(i.label)) },
        { level: 'review', title: 'Personal apps are signed in', fix: 'These stop by themselves. Nothing else depends on them.', url, items: items.filter((i) => PERSONAL_APP.test(i.label)) },
      ];
    },
  },
  {
    name: 'Scheduled jobs',
    run: async ({ client, user }) => {
      const jobs = await client.query(`SELECT Id, CronJobDetail.Name, CronJobDetail.JobType, NextFireTime FROM CronTrigger WHERE OwnerId = ${quote(user.Id)} AND State NOT IN ('DELETED', 'COMPLETE', 'ERROR')`);
      const items = jobs.map((job) => ({ label: job.CronJobDetail.Name, detail: [JOB_TYPES[job.CronJobDetail.JobType] ?? 'system job', job.NextFireTime && `next run ${job.NextFireTime.slice(0, 10)}`].filter(Boolean).join(', ') }));
      return [{ level: 'break', title: 'Scheduled jobs run as this person', fix: 'Delete each job and schedule it again as another user.', url: setup('ScheduledJobs/home'), items }];
    },
  },
  {
    name: 'Dashboards',
    run: async ({ client, user }) => {
      const boards = await client.query(`SELECT Id, Title, FolderName FROM Dashboard WHERE RunningUserId = ${quote(user.Id)} AND Type = 'SpecifiedUser'`);
      return [{ level: 'break', title: 'Dashboards show data as this person', fix: 'Edit each dashboard and choose another person under "View dashboard as".', items: boards.map((b) => ({ label: b.Title, detail: b.FolderName, url: `/lightning/r/Dashboard/${b.Id}/view` })) }];
    },
  },
  {
    name: 'Queues and groups',
    run: async ({ client, user }) => {
      const memberships = await client.query(`SELECT GroupId, Group.Name, Group.Type FROM GroupMember WHERE UserOrGroupId = ${quote(user.Id)}`);
      const members = memberships.length > 0 ? await client.query(`SELECT GroupId, COUNT(Id) members FROM GroupMember WHERE GroupId IN (${memberships.map((m) => quote(m.GroupId)).join(',')}) GROUP BY GroupId`) : [];
      const only = new Set(members.filter((m) => m.members === 1).map((m) => m.GroupId));
      const pick = (queue, alone) => memberships.filter((m) => (m.Group.Type === 'Queue') === queue && (!queue || only.has(m.GroupId) === alone)).map((m) => ({ label: m.Group.Name ?? m.GroupId }));
      return [
        { level: 'break', title: 'Nobody else is in these queues', fix: 'Add someone to each queue, or its records will wait with no one to pick them up.', url: setup('Queues/home'), items: pick(true, true) },
        { level: 'review', title: 'Member of queues with other people', fix: 'Check that the others can cover the work.', url: setup('Queues/home'), items: pick(true, false) },
        { level: 'review', title: 'Member of public groups', fix: 'Add the replacement if they need the same records.', url: setup('PublicGroups/home'), items: pick(false) },
      ];
    },
  },
  {
    name: 'Pending approvals',
    run: async ({ client, user }) => {
      const pending = await client.query(`SELECT ProcessInstance.TargetObjectId, ProcessInstance.TargetObject.Name, ProcessInstance.ProcessDefinition.Name FROM ProcessInstanceWorkitem WHERE ActorId = ${quote(user.Id)}`);
      return [{ level: 'handover', title: 'Approval requests are waiting for this person', fix: 'Approve or reassign each request.', count: pending.length, items: pending.slice(0, 50).map(({ ProcessInstance: p }) => ({ label: p.TargetObject?.Name ?? p.TargetObjectId, detail: p.ProcessDefinition?.Name, url: record(p.TargetObjectId) })) }];
    },
  },
  {
    name: 'People who depend on them',
    run: async ({ client, user, describe }) => {
      const custom = describe.fields.filter((f) => f.custom && f.referenceTo?.includes('User'));
      const fields = [{ name: 'ManagerId', label: 'Manager' }, { name: 'DelegatedApproverId', label: 'Delegated approver' }, ...custom];
      const people = await client.query(`SELECT Id, Name, ${fields.map((f) => f.name).join(', ')} FROM User WHERE IsActive = true AND (${fields.map((f) => `${f.name} = ${quote(user.Id)}`).join(' OR ')})`);
      const using = (chosen) => people.flatMap((p) => chosen.filter((f) => p[f.name] === user.Id).map((f) => ({ label: p.Name, detail: f.label, url: classic('ManageUsers', `/${p.Id}?noredirect=1`) })));
      const forecast = await client.query(`SELECT Id, Name FROM UserRole WHERE ForecastUserId = ${quote(user.Id)}`);
      return [
        { level: 'block', title: 'Selected in a custom hierarchy field on other users', fix: 'Choose another person in that field on each user.', url: setup('ManageUsers/home'), items: using(custom) },
        { level: 'break', title: 'Manager or delegated approver of other users', fix: 'Set a new manager or delegate. Approvals that go to the manager stop here otherwise.', url: setup('ManageUsers/home'), items: using(fields.slice(0, 2)) },
        { level: 'break', title: 'Forecast manager', fix: 'Choose another forecast manager for each role.', url: setup('Forecasting3Role/home'), items: forecast.map((r) => ({ label: r.Name })) },
      ];
    },
  },
  {
    name: 'Admin access',
    run: async ({ client, user, me }) => {
      const admins = await client.query(
        "SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.PermissionsModifyAllData = true AND PermissionSet.PermissionsManageUsers = true AND Assignee.IsActive = true AND Assignee.UserType = 'Standard'"
      );
      const ids = new Set(admins.map((a) => a.AssigneeId));
      return [
        { level: 'block', title: 'This is you', fix: 'You can\'t deactivate your own user. Ask another admin.', items: me === user.Id ? [{ label: user.Name }] : [] },
        { level: 'break', title: 'Last full admin in this org', fix: 'Give someone else admin access first.', url: setup('ManageUsers/home'), items: ids.size === 1 && ids.has(user.Id) ? [{ label: 'No other active user can modify all data and manage users' }] : [] },
      ];
    },
  },
  {
    name: 'Open work',
    run: async ({ client, user, objects }) => {
      const work = OPEN_WORK.filter(({ object }) => objects.has(object));
      const items = await pool(work, 5, async ({ object, where, label }) => ({ label, count: await client.count(`SELECT COUNT() FROM ${object} WHERE OwnerId = ${quote(user.Id)} AND ${where}`) }));
      return [{ level: 'handover', title: 'Open work belongs to this person', fix: 'Transfer it with Mass Transfer Records or a list view.', url: setup('DataManagementTransfer/home'), items: items.filter((i) => i.count > 0) }];
    },
  },
  {
    name: 'Records linked to them',
    run: async ({ client, user, objects, describe, problems }) => {
      const lookups = describe.childRelationships.filter(({ childSObject: object, field }) => {
        if (!field || !objects.has(object)) return false;
        const name = `${object}.${field}`;
        return MORE_LOOKUPS.has(name) || (field === 'OwnerId' && objects.get(object).layoutable && !OWNED_NOISE.test(object)) || /__c$/.test(field);
      });
      const usual = new Set(['Account', 'Contact', 'Opportunity', 'Lead', 'Case', 'Campaign', 'Contract', 'Order', 'Asset']);
      const sizes = new Map((await client.recordCounts()).map((o) => [o.name, o.count]));
      // The counts are estimates and can be late, so they only rule out standard objects nobody uses
      const worth = lookups.filter(({ childSObject: o }) => sizes.get(o) > 0 || usual.has(o) || /__c$/.test(o));
      let failed = 0;
      const counted = await pool(worth, 8, async ({ childSObject: object, field }) => {
        const name = `${object}.${field}`;
        const { labelPlural } = objects.get(object);
        const label = MORE_LOOKUPS.get(name) ?? (field === 'OwnerId' ? labelPlural : `${labelPlural} (${field})`);
        const count = await client.count(`SELECT COUNT() FROM ${object} WHERE ${field} = ${quote(user.Id)}`).catch(() => (failed++, 0));
        return { owner: field === 'OwnerId', label: label[0].toUpperCase() + label.slice(1), count };
      });
      if (failed > 0) problems.push({ name: 'Records linked to them', reason: `${plural(failed, 'lookup')} couldn't be counted.` });
      const some = counted.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
      return [
        { level: 'handover', title: 'Records are owned by this person', fix: 'They stay visible and keep the inactive owner. Transfer the ones people still work on.', url: setup('DataManagementTransfer/home'), items: some.filter((c) => c.owner) },
        { level: 'review', title: 'Records point to this person', fix: 'Update these lookups if a process reads them.', items: some.filter((c) => !c.owner) },
      ];
    },
  },
  {
    name: 'Private reports',
    run: async ({ client, user }) => {
      const reports = await client.query(`SELECT Id, Name FROM Report USING SCOPE allPrivate WHERE OwnerId = ${quote(user.Id)} LIMIT 200`);
      return [{ level: 'review', title: 'Private reports only they can open', fix: 'Move the useful ones to a shared folder.', items: reports.map((r) => ({ label: r.Name, url: `/lightning/r/Report/${r.Id}/view` })) }];
    },
  },
];

/** Settings that make Salesforce refuse, but that no API can read. */
export const MANUAL = [
  { label: 'Default Workflow User', where: 'Process Automation Settings', url: setup('WorkflowSettings/home') },
  { label: 'Default lead owner', where: 'Lead Assignment Rules and Lead Settings', url: setup('LeadSettings/home') },
  { label: 'Default lead creator', where: 'Web-to-Lead settings', url: setup('LeadWebtoleads/home') },
];

export { matcher, plural };
