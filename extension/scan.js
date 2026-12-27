import { CHECKS, matcher, plural } from './checks.js';
import { quote } from './soql.js';

export const LEVELS = ['block', 'break', 'handover', 'review'];
const USER_FIELDS = 'Id, Name, Username, IsActive, LastLoginDate, UserType, ProfileId, Profile.Name, Profile.UserLicense.Name, UserRole.Name';

export const loadUser = async (client, id) => {
  const [user] = await client.query(`SELECT ${USER_FIELDS} FROM User WHERE Id = ${quote(id)}`);
  if (!user) throw new Error('This user was not found.');
  return user;
};

const size = (finding) => finding.count ?? finding.items.reduce((sum, item) => sum + (item.count ?? 1), 0);

/** Runs every check. One that fails is reported in `problems`, so a gap is never silent. */
export const scan = async (client, userId, { me, onProgress = () => {} } = {}) => {
  const [user, describe, all] = await Promise.all([loadUser(client, userId), client.describe('User'), client.describeGlobal()]);
  const problems = [];
  const context = { client, user, me, describe, problems, matches: matcher(user), objects: new Map(all.filter((o) => o.queryable).map((o) => [o.name, o])) };
  let done = 0;
  const results = await Promise.all(
    CHECKS.map(async ({ name, run }) => {
      try {
        return await run(context);
      } catch (error) {
        problems.push({ name, reason: error.message });
        return [];
      } finally {
        onProgress(++done, CHECKS.length);
      }
    })
  );
  const findings = results
    .flat()
    .filter((finding) => finding.items.length > 0)
    .map((finding) => ({ ...finding, count: size(finding) }))
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  return { user, findings, problems, checks: CHECKS.length };
};

export const verdict = ({ user, findings, problems }) => {
  const at = (level) => findings.filter((f) => f.level === level);
  const total = (level) => at(level).reduce((sum, finding) => sum + finding.count, 0);
  if (!user.IsActive) return { state: 'done', text: `${user.Name} is already inactive`, detail: 'Anything listed here still points to an inactive user.' };
  if (at('block').length > 0) return { state: 'no', text: `Salesforce won't let you deactivate ${user.Name} yet`, detail: `${plural(total('block'), 'thing')} to change first.` };
  if (at('break').length > 0) return { state: 'warn', text: `Things will break if you deactivate ${user.Name}`, detail: `${plural(total('break'), 'thing')} to fix first.` };
  if (problems.length > 0) return { state: 'warn', text: `Nothing found that breaks, but ${plural(problems.length, 'check')} didn't finish`, detail: 'See the end of this page.' };
  return { state: 'ok', text: `Nothing found that breaks if you deactivate ${user.Name}`, detail: at('handover').length > 0 ? 'There is still work to hand over.' : 'Check the settings below by hand first.' };
};

/** What the person taking over doesn't have yet. */
export const compareReplacement = async (client, user, otherId) => {
  const other = await loadUser(client, otherId);
  const pair = `(${quote(user.Id)}, ${quote(other.Id)})`;
  const [sets, licenses, groups] = await Promise.all([
    client.query(`SELECT AssigneeId, PermissionSet.Label, PermissionSetGroup.MasterLabel FROM PermissionSetAssignment WHERE AssigneeId IN ${pair} AND PermissionSet.IsOwnedByProfile = false`),
    client.query(`SELECT AssigneeId, PermissionSetLicense.MasterLabel FROM PermissionSetLicenseAssign WHERE AssigneeId IN ${pair}`),
    client.query(`SELECT UserOrGroupId, Group.Name, Group.Type FROM GroupMember WHERE UserOrGroupId IN ${pair}`),
  ]);
  const missing = (rows, owner, label) => {
    const of = (id) => new Set(rows.filter((r) => r[owner] === id).map(label).filter(Boolean));
    const theirs = of(other.Id);
    return [...of(user.Id)].filter((name) => !theirs.has(name)).sort();
  };
  const gaps = [
    { title: 'Permission sets and groups', items: missing(sets, 'AssigneeId', (r) => r.PermissionSetGroup?.MasterLabel ?? r.PermissionSet?.Label) },
    { title: 'Permission set licenses', items: missing(licenses, 'AssigneeId', (r) => r.PermissionSetLicense?.MasterLabel) },
    { title: 'Queues', items: missing(groups.filter((r) => r.Group.Type === 'Queue'), 'UserOrGroupId', (r) => r.Group.Name) },
    { title: 'Public groups', items: missing(groups.filter((r) => r.Group.Type !== 'Queue'), 'UserOrGroupId', (r) => r.Group.Name) },
  ].filter((gap) => gap.items.length > 0);
  const notes = [];
  if (!other.IsActive) notes.push(`${other.Name} is inactive, so they can't take over anything.`);
  if (user.ProfileId !== other.ProfileId) notes.push(`Different profiles: ${user.Profile?.Name ?? 'none'} and ${other.Profile?.Name ?? 'none'}.`);
  return { other, gaps, notes };
};
