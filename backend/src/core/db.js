import fs from 'node:fs';

// A tiny JSON-file database. Everything lives in memory and is written back to
// disk after each change, so data survives restarts. One server process only.
export function openDatabase(filePath) {
  let state;
  try {
    state = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${filePath} (${error.message}). Run "npm run reset" to recreate it.`);
  }
  state._sequences ??= {};

  function save() {
    const json = JSON.stringify(state, null, 2);
    const tempFile = `${filePath}.tmp`;
    try {
      fs.writeFileSync(tempFile, json);
      fs.renameSync(tempFile, filePath);
    } catch {
      // Windows can refuse the rename while another program has the file open.
      fs.writeFileSync(filePath, json);
    }
  }

  function nextId(name) {
    const current = state._sequences[name] ?? state[name].reduce((max, item) => Math.max(max, item.id), 0);
    state._sequences[name] = current + 1;
    return current + 1;
  }

  function collection(name) {
    if (!Array.isArray(state[name])) state[name] = [];
    const items = () => state[name];
    const get = (id) => items().find((item) => item.id === Number(id));

    return {
      all: items,
      get,
      find: (predicate) => items().find(predicate),
      filter: (predicate) => items().filter(predicate),
      some: (predicate) => items().some(predicate),
      insert(record) {
        const created = { id: nextId(name), ...record };
        items().push(created);
        save();
        return created;
      },
      update(id, changes) {
        const item = get(id);
        if (!item) return undefined;
        Object.assign(item, changes);
        save();
        return item;
      },
      remove(id) {
        const index = items().findIndex((item) => item.id === Number(id));
        if (index === -1) return false;
        items().splice(index, 1);
        save();
        return true;
      },
      removeWhere(predicate) {
        const before = items().length;
        state[name] = items().filter((item) => !predicate(item));
        const removed = before - state[name].length;
        if (removed) save();
        return removed;
      },
    };
  }

  return { collection, save, value: (key) => state[key] };
}
