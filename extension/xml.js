const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, code) => {
    if (code[0] !== '#') return ENTITIES[code] ?? all;
    return String.fromCodePoint(/^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
  });

/**
 * Turns a Metadata API answer into objects. Every element with children becomes an object
 * whose values are arrays, and every other element becomes its text. Attributes are dropped.
 */
export const parseXml = (xml) => {
  const root = { children: {}, text: '' };
  const stack = [root];
  for (const [, close, name, rest, selfClosing, text] of xml.matchAll(/<(?:[?!][^>]*|(\/)?([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/)?)>|([^<]+)/g)) {
    const top = stack.at(-1);
    if (text !== undefined) top.text += text;
    else if (name === undefined) continue;
    else if (close) {
      if (stack.length === 1) throw new Error('Salesforce sent an answer that could not be read.');
      const { children, text: content, tag } = stack.pop();
      const value = Object.keys(children).length > 0 ? children : decode(content);
      (stack.at(-1).children[tag] ??= []).push(value);
    } else {
      const tag = name.replace(/^.*:/, '');
      if (selfClosing) (top.children[tag] ??= []).push('');
      else stack.push({ children: {}, text: '', tag, rest });
    }
  }
  if (stack.length !== 1) throw new Error('Salesforce sent an answer that could not be read.');
  return root.children;
};
