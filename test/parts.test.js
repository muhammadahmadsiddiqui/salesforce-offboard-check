import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { userInUrl } from '../extension/address.js';
import { connect, pool } from '../extension/client.js';
import { toChecklist, toCsv } from '../extension/export.js';
import { findMentions, matcher } from '../extension/mentions.js';
import { apiHost, read } from '../extension/session.js';
import { parseXml } from '../extension/xml.js';

const USER = { Id: '005000000000001AAA', Username: 'jo@acme.example' };

test('a user is matched by username or Id, but not inside a longer one', () => {
  const matches = matcher(USER);
  for (const text of ['jo@acme.example', 'JO@ACME.EXAMPLE', 'Ask jo@acme.example.', "OwnerId = '005000000000001'", '005000000000001AAA']) assert.ok(matches(text), text);
  for (const text of ['mojo@acme.example', 'x.jo@acme.example', 'jo@acme.example.uat', '005000000000001AAB', '0050000000000012', '']) assert.ok(!matches(text), text);
});

test('mentions keep the names on the way', () => {
  const found = findMentions({ label: ['Rule'], entry: [{ name: ['Step'], user: ['jo@acme.example'] }, { user: ['x'] }], none: null }, matcher(USER));
  assert.deepEqual(found, [{ keys: ['entry', 'user'], names: ['Rule', 'Step'] }]);
});

test('XML with namespaces, entities, empty elements and line breaks', () => {
  assert.deepEqual(parseXml('<?xml version="1.0"?><a:r xmlns:a="x>y"><b>1 &lt; 2 &amp;amp; &#233;&#x41;</b><b/><c xsi:nil="true"/>\n<d><e>x</e></d></a:r>'), { r: [{ b: ['1 < 2 &amp; éA', ''], c: [''], d: [{ e: ['x'] }] }] });
  assert.throws(() => parseXml('<a><b></a>'));
});

const host = 'acme.lightning.force.com';
const session = { getCookie: async () => ({ value: 'to"ken' }) };

test('only Salesforce hosts and read calls are possible', async () => {
  assert.equal(apiHost('acme--uat.sandbox.lightning.force.com'), 'acme--uat.sandbox.my.salesforce.com');
  assert.equal(apiHost('acme.my.salesforce-setup.com'), 'acme.my.salesforce.com');
  for (const bad of ['evil.com', 'evil.com/x.lightning.force.com', 'lightning.force.com.evil.com', '']) assert.throws(() => apiHost(bad));
  const never = { ...session, fetch: () => assert.fail('nothing may be sent') };
  await assert.rejects(read(host, { path: '/services/oauth2/revoke' }, never));
  await assert.rejects(read(host, { metadata: { delete: 'Flow' }, version: '68.0' }, never));
  await assert.rejects(read(host, { metadata: { read: 'Flow></type><x' }, version: '68.0' }, never));
  await assert.rejects(read(host, { metadata: { list: 'Flow' }, version: '68.0/../x' }, never));
});

test('REST uses GET, and names in metadata calls are escaped', async () => {
  const sent = [];
  const fetch = async (url, options) => {
    sent.push({ url, ...options });
    return { ok: true, status: 200, json: async () => ({}), text: async () => '<a/>' };
  };
  await read(host, { path: '/services/data/' }, { ...session, fetch });
  await read(host, { metadata: { read: 'Flow', names: ['a<b'] }, version: '68.0' }, { ...session, fetch });
  assert.equal(sent[0].method, undefined);
  assert.equal(sent[1].url, 'https://acme.my.salesforce.com/services/Soap/m/68.0');
  assert.match(sent[1].body, /<readMetadata><type>Flow<\/type><fullNames>a&#60;b<\/fullNames><\/readMetadata>/);
  assert.match(sent[1].body, /to&#34;ken/);
});

test('metadata is read ten at a time and faults become errors', async () => {
  const reads = [];
  const envelope = (body) => `<s:Envelope><s:Body>${body}</s:Body></s:Envelope>`;
  const client = await connect(async ({ path, metadata }) => {
    if (path) return [{ url: '/services/data/v68.0', version: '68.0' }];
    if (metadata.list === 'Bad') return envelope('<s:Fault><faultstring>INVALID_TYPE</faultstring></s:Fault>');
    if (metadata.list) return envelope(`<listMetadataResponse>${Array.from({ length: 23 }, (_, i) => `<result><fullName>N%20${i}</fullName></result>`).join('')}</listMetadataResponse>`);
    reads.push(metadata.names.length);
    return envelope(`<readMetadataResponse><result>${metadata.names.map((n) => `<records><fullName>${n}</fullName></records>`).join('')}</result></readMetadataResponse>`);
  });
  const all = await client.metadata('Flow');
  assert.equal(all.length, 23);
  assert.deepEqual(all[0], { fullName: ['N 0'] });
  assert.deepEqual(reads.sort(), [10, 10, 3]);
  await assert.rejects(client.metadata('Bad'), /INVALID_TYPE/);
});

test('the pool keeps order and its limit', async () => {
  let running = 0;
  let most = 0;
  const result = await pool([3, 1, 2, 0], 2, async (n) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, n));
    running--;
    return n * 2;
  });
  assert.deepEqual(result, [6, 2, 4, 0]);
  assert.equal(most, 2);
});

test('the user is found in Setup and record addresses only', () => {
  const id = '005aj00000k2GXdAAM';
  assert.equal(userInUrl(`https://a.my.salesforce-setup.com/lightning/setup/ManageUsers/page?address=%2F${id}%3Fnoredirect%3D1`), id);
  assert.equal(userInUrl(`https://a.lightning.force.com/lightning/r/User/${id}/view`), id);
  assert.equal(userInUrl('https://a.lightning.force.com/lightning/setup/ManageUsers/home'), undefined);
  assert.equal(userInUrl('https://a.lightning.force.com/lightning/r/Account/001aj00004VVNXVAA5/view'), undefined);
});

test('exports are complete, and a spreadsheet cannot run a value', () => {
  const report = { user: { Name: 'Jo', Username: 'jo@x' }, problems: [{ name: 'Flows', reason: 'No\naccess' }], findings: [{ level: 'break', title: 'Jobs', fix: 'Move them.', items: [{ label: '=HYPERLINK("x")', count: 1200 }] }] };
  assert.match(toCsv(report), /"'=HYPERLINK\(""x""\)","","1200"/);
  const text = toChecklist(report, '2026-12-28');
  assert.match(text, /## These stop working\n- \[ \] \*\*Jobs\.\*\* Move them\.\n {2}- =HYPERLINK\("x"\): 1,200/);
  assert.match(text, /Flows: No access/);
  assert.match(text, /Default Workflow User/);
});

test('the manifest version matches the package', () => {
  const json = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url)));
  assert.equal(json('extension/manifest.json').version, json('package.json').version);
});
