import { authenticate } from "./auth.js";
import { createTask, getTasks, completeTask, deleteTask } from "./service.js";

export function handle({ method, path, headers = {}, body = {}, query = {} }) {
  const user = authenticate(headers);
  if (!user) return { status: 401 };
  if (method === "POST" && path === "/tasks") {
    return { status: 201, body: createTask(user, body.title) };
  }
  if (method === "GET" && path === "/tasks") {
    return { status: 200, body: getTasks(user, Number(query.page ?? 1)) };
  }
  const id = Number(path.split("/")[2]);
  if (method === "PATCH") {
    const task = completeTask(user, id);
    return task ? { status: 200, body: task } : { status: 404 };
  }
  if (method === "DELETE") {
    return { status: deleteTask(user, id) ? 204 : 404 };
  }
  return { status: 404 };
}
