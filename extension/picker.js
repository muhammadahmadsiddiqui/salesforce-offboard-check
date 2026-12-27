const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** A text box that searches users and remembers the one that was picked. */
export const userPicker = (input, list, { findUsers, showError }) => {
  let picked;
  let timer;
  let search = 0;
  let selected = -1;
  const hide = () => {
    list.hidden = true;
    selected = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const pick = (user) => {
    picked = user;
    input.value = user.Name;
    hide();
  };
  const mark = (index) => {
    const items = [...list.children];
    if (items.length === 0) return;
    selected = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === selected)));
    items[selected].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', items[selected].id);
  };
  const show = (users) => {
    list.replaceChildren(
      ...users.map((user, i) => {
        const item = el('li', { id: `${list.id}-${i}` }, user.Name, el('small', { textContent: user.IsActive ? user.Username : `${user.Username} (inactive)` }));
        item.setAttribute('role', 'option');
        item.addEventListener('mousedown', (event) => {
          event.preventDefault();
          pick(user);
        });
        item.pick = () => pick(user);
        return item;
      })
    );
    list.hidden = users.length === 0;
    input.setAttribute('aria-expanded', String(!list.hidden));
    selected = -1;
  };
  input.addEventListener('input', () => {
    picked = undefined;
    clearTimeout(timer);
    const text = input.value.trim();
    const current = ++search;
    if (text.length < 2) return hide();
    timer = setTimeout(async () => {
      try {
        const users = await findUsers(text);
        // Ignore answers to an older search
        if (current === search && document.activeElement === input) show(users);
      } catch (error) {
        showError(error);
      }
    }, 250);
  });
  input.addEventListener('keydown', (event) => {
    if (list.hidden) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      mark(event.key === 'ArrowDown' ? selected + 1 : selected < 0 ? -1 : selected - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      list.children[Math.max(selected, 0)].pick();
    } else if (event.key === 'Escape') hide();
  });
  input.addEventListener('blur', hide);
  return {
    pick,
    async value() {
      const text = input.value.trim();
      if (!text) return undefined;
      if (picked) return picked.Id;
      const users = await findUsers(text);
      const exact = users.filter((user) => user.Username.toLowerCase() === text.toLowerCase());
      const [match] = exact.length === 1 ? exact : users.length === 1 ? users : [];
      if (match) {
        pick(match);
        return match.Id;
      }
      throw new Error(users.length === 0 ? `No user found for "${text}".` : `Several users match "${text}". Pick one from the list.`);
    },
  };
};
