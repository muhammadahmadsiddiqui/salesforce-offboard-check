const DOMAIN = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*)\.(?:lightning\.force\.com|my\.salesforce-setup\.com)$/;

/** The API lives on the My Domain host. Anything that isn't a Lightning or Setup host is refused. */
export const apiHost = (lightningHost) => {
  const [, name] = DOMAIN.exec(lightningHost) ?? [];
  if (!name) throw new Error('This is not a Salesforce Lightning page.');
  return `${name}.my.salesforce.com`;
};

const escapeXml = (text) => String(text).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const NAME = /^[A-Za-z]+$/;

/** The body of a Metadata API call. Only the two calls that read are possible. */
const metadataBody = ({ list, read, names = [] }, version) => {
  if (![list, read].filter(Boolean).every((type) => NAME.test(type)) || Boolean(list) === Boolean(read)) throw new Error('Unknown metadata call.');
  return list
    ? `<listMetadata><queries><type>${list}</type></queries><asOfVersion>${version}</asOfVersion></listMetadata>`
    : `<readMetadata><type>${read}</type>${names.map((name) => `<fullNames>${escapeXml(name)}</fullNames>`).join('')}</readMetadata>`;
};

/**
 * Reads from the org with the session you already have in this browser. A request is either
 * { path } for the REST API (GET only) or { metadata } for listMetadata and readMetadata.
 */
export const read = async (lightningHost, { path, metadata, version }, { getCookie, fetch }) => {
  const base = `https://${apiHost(lightningHost)}`;
  if (path !== undefined && !String(path).startsWith('/services/data/')) throw new Error('Only the Salesforce API can be read.');
  if (path === undefined && !/^\d+\.0$/.test(version)) throw new Error('Unknown API version.');
  const body = path === undefined ? metadataBody(metadata, version) : undefined;

  const session = await getCookie({ url: base, name: 'sid' });
  if (!session) throw new Error('No Salesforce session found. Log in to this org again, then reload this page.');
  const common = { credentials: 'omit', cache: 'no-store', redirect: 'error' };

  if (body) {
    const response = await fetch(`${base}/services/Soap/m/${version}`, {
      ...common,
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: '""' },
      body: `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns="http://soap.sforce.com/2006/04/metadata"><s:Header><SessionHeader><sessionId>${escapeXml(session.value)}</sessionId></SessionHeader></s:Header><s:Body>${body}</s:Body></s:Envelope>`,
    });
    return response.text();
  }
  const response = await fetch(base + path, { ...common, headers: { Authorization: `Bearer ${session.value}`, Accept: 'application/json' } });
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data;
  if (response.status === 401) throw new Error('Your Salesforce session has expired. Log in again, then reload this page.');
  throw new Error(data?.[0]?.message ?? `Salesforce answered with status ${response.status}.`);
};
