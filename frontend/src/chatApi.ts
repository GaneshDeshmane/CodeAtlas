import { ApiError } from "./api";

export type Chat = { id: string; repository: string };

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.msg || data?.message || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export async function listChats(): Promise<Chat[]> {
  return (await request<{ chats: Chat[] }>("/chats")).chats;
}

export async function createChat(): Promise<Chat> {
  return (await request<{ chat: Chat }>("/chats", { method: "POST" })).chat;
}

export async function ingestInChat(chatId: string, repository: string): Promise<{ repository: string; cached: boolean }> {
  const data = await request<{ msg: string; repository: string; cached: boolean }>("/ingestion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, repository }),
  });
  if (data.msg === "ingested") return data;

  const query = new URLSearchParams({ repository: data.repository, chatId });

  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 3000));

    const job = await request<{ status: string }>(`/ingestion/status?${query}`);
    if (job.status === "ingested") return data;
    if (job.status !== "processing") throw new ApiError("Ingestion failed, please try again", 500);
  }
}