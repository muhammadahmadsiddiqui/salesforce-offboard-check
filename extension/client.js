import { parseXml } from './xml.js';

const MAX_ROWS = 10_000;

/** Runs tasks with a few at a time, so a big org isn't flooded with requests. */
export const pool = async (items, size, work) => {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index], index);
      }
    })
  );
  return results;
};

/** The calls the checks need, on top of a function that sends one read request. */
export const connect = async (send) => {
  const latest = (await send({ path: '/services/data/' })).at(-1);
  const data = latest.url;
  let calls = 1;
  const get = (path) => {
    calls++;
    return send({ path });
  };

  const rows = async (path, soql) => {
    let page = await get(`${data}/${path}?q=${encodeURIComponent(soql)}`);
    const records = [...page.records];
    while (!page.done && page.nextRecordsUrl && records.length < MAX_ROWS) {
      page = await get(page.nextRecordsUrl);
      records.push(...page.records);
    }
    return records;
  };

  const metadata = async (call) => {
    calls++;
    const [body] = parseXml(await send({ metadata: call, version: `${latest.version}` })).Envelope?.[0].Body ?? [];
    if (!body || body.Fault) throw new Error(body?.Fault?.[0].faultstring?.[0] ?? 'The Metadata API gave no answer.');
    return body[call.list ? 'listMetadataResponse' : 'readMetadataResponse']?.[0].result ?? [];
  };

  return {
    query: (soql) => rows('query', soql),
    toolingQuery: (soql) => rows('tooling/query', soql),
    count: async (soql) => (await get(`${data}/query?q=${encodeURIComponent(soql)}`)).totalSize,
    toolingSearch: async (sosl) => (await get(`${data}/tooling/search?q=${encodeURIComponent(sosl)}`)).searchRecords ?? [],
    describeGlobal: async () => (await get(`${data}/sobjects/`)).sobjects,
    describe: (object) => get(`${data}/sobjects/${object}/describe/`),
    /** The Id of the user whose session is used. */
    whoAmI: async () => (await get(`${data}/`)).identity?.split('/').at(-1),
    recordCounts: async () => (await get(`${data}/limits/recordCount`)).sObjects,
    /** All components of a type, read in groups of ten because that is the limit for one call. */
    metadata: async (type) => {
      const names = (await metadata({ list: type })).filter((item) => item.fullName).map((item) => decodeURIComponent(item.fullName[0]));
      const groups = Array.from({ length: Math.ceil(names.length / 10) }, (_, i) => names.slice(i * 10, i * 10 + 10));
      return (await pool(groups, 4, (group) => metadata({ read: type, names: group }))).flatMap((results) => results.flatMap((r) => r.records ?? [])).filter((r) => r.fullName);
    },
    get calls() {
      return calls;
    },
  };
};
