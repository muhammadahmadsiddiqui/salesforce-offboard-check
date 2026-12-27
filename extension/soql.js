/** Escapes a value for a single-quoted SOQL string. Backslashes must go first. */
export const quote = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** A LIKE pattern that finds the text anywhere. % and _ are wildcards, so they are escaped. */
export const contains = (text) => `'%${quote(text).slice(1, -1).replace(/[%_]/g, '\\$&')}%'`;

/** Escapes text for a SOSL FIND clause. */
export const searchTerm = (text) => text.replace(/[?&|!{}[\]()^~*:\\"'+-]/g, '\\$&');
