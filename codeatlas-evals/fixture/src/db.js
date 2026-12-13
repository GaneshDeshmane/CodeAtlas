const tasks = new Map();
let nextId = 1;

export function insertTask(task) {
  const row = { id: nextId++, ...task };
  tasks.set(row.id, row);
  return row;
}
export function findTask(id) {
  return tasks.get(id) ?? null;
}
export function listByOwner(owner) {
  return [...tasks.values()].filter((t) => t.owner === owner);
}
export function removeTask(id) {
  return tasks.delete(id);
}
export function reset() {
  tasks.clear();
  nextId = 1;
}
