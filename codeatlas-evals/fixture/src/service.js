import { insertTask, findTask, listByOwner, removeTask } from "./db.js";
import { validateTitle } from "./validate.js";
import { paginate } from "./paginate.js";

export function createTask(owner, title) {
  if (!validateTitle(title)) throw new Error("invalid title");
  return insertTask({ owner, title, done: false });
}
export function getTasks(owner, page = 1, size = 10) {
  return paginate(listByOwner(owner), page, size);
}
export function completeTask(owner, id) {
  const task = findTask(id);
  if (!task) return null;
  task.done = true;
  return task;
}
export function deleteTask(owner, id) {
  const task = findTask(id);
  if (!task || task.owner !== owner) return false;
  return removeTask(id);
}
