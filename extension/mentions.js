const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds a user in text by username or Id, without matching part of a longer name or Id. */
export const matcher = (user) => {
  const username = new RegExp(`(?<![\\w.+-])${escapeRegExp(user.Username)}(?![\\w-]|\\.\\w)`, 'i');
  const id = new RegExp(`(?<![a-zA-Z0-9])${user.Id.slice(0, 15)}(?:${user.Id.slice(15)})?(?![a-zA-Z0-9])`);
  return (text) => username.test(text) || id.test(text);
};

const nameOf = (node) => ['label', 'masterLabel', 'name', 'fullName'].map((key) => [node[key]].flat()[0]).find((value) => typeof value === 'string' && value !== '');

/**
 * Walks a metadata component and returns every place that mentions the user:
 * the keys that lead there and the names of the named parts on the way.
 */
export const findMentions = (component, matches) => {
  const found = [];
  const walk = (node, keys, names) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) return node.forEach((item) => walk(item, keys, names));
    if (typeof node === 'object') {
      const name = nameOf(node);
      // The user's own name in an approver or recipient entry isn't the name of a part
      const next = name && !matches(name) ? [...names, name] : names;
      return Object.entries(node).forEach(([key, value]) => walk(value, [...keys, key], next));
    }
    if (typeof node === 'string' && matches(node)) found.push({ keys, names });
  };
  walk(component, [], []);
  return found;
};
