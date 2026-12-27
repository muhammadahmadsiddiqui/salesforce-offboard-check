const USER_ID = /(?:^|[/=])(005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)(?![a-zA-Z0-9])/;

/** The Id of the user shown on a Salesforce page, in Setup or on a user record. */
export const userInUrl = (address) => {
  const url = new URL(address);
  if (/^\/lightning\/r\/(User\/)?005/.test(url.pathname)) return url.pathname.match(USER_ID)?.[1];
  if (url.pathname.startsWith('/lightning/setup/ManageUsers/')) return url.searchParams.get('address')?.match(USER_ID)?.[1];
  return undefined;
};
