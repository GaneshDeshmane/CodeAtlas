export function validateTitle(title) {
  if (typeof title !== "string") return false;
  return title.length > 0 && title.length <= 100;
}
