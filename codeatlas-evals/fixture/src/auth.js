const sessions = new Map([["token-alice", "alice"], ["token-bob", "bob"]]);

export function authenticate(headers) {
  const value = headers.authorization ?? "";
  const token = value.replace("Bearer ", "");
  return sessions.get(token) ?? null;
}
