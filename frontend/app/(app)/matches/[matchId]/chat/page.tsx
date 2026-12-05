"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { ApiError, apiRequest } from "../../../../../lib/api";
import { getChatHistory, getRecentChatMessages, type ChatMessage } from "../../../../../lib/chat";

type Message = ChatMessage;

type MatchProfile = { display_name: string; photo_url?: string | null };
type MatchResponse = { results: { public_id: string; profile: MatchProfile }[] };

function formatTime(isoString: string) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return Array.from(messages.values()).sort((a, b) => {
    const difference = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    return difference || a.id.localeCompare(b.id);
  });
}

export default function ChatPage({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId } = React.use(params);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [profile, setProfile] = useState<MatchProfile | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const sendInFlightRef = useRef(false);

  const userId = typeof window !== "undefined" ? sessionStorage.getItem("user_id") : null;

  useEffect(() => {
    let active = true;
    let polling = false;
    let pollTimer: number | undefined;
    const token = sessionStorage.getItem("access_token");
    if (!token) {
      setLoadError("Log in to open chat.");
      setLoading(false);
      return () => { active = false; };
    }
    const accessToken = token;

    setLoading(true);
    setLoadError("");
    setActionError("");
    setSyncError("");
    const headers = { Authorization: `Bearer ${accessToken}` };

    async function refreshRecentMessages() {
      if (polling) return;
      polling = true;
      try {
        const recent = await getRecentChatMessages(matchId, accessToken);
        if (!active) return;
        setMessages((current) => mergeMessages(current, recent));
        setSyncError("");
      } catch {
        if (active) setSyncError("We couldn’t check for new messages. We’ll retry shortly.");
      } finally {
        polling = false;
      }
    }

    async function loadConversation() {
      try {
        const [history, matches] = await Promise.all([
          getChatHistory(matchId, accessToken),
          apiRequest<MatchResponse>("/matches/", { headers }).catch(() => null),
        ]);
        if (!active) return;
        setMessages(history);
        setProfile(matches?.results.find((match) => match.public_id === matchId)?.profile ?? null);
        stickToBottomRef.current = true;
        setLoading(false);
        void apiRequest<void>(`/chat/${matchId}/messages/read/`, { method: "POST", headers })
          .catch(() => {
            if (active) setSyncError("We couldn’t update the read status for this conversation.");
          });
        pollTimer = window.setInterval(() => { void refreshRecentMessages(); }, 5000);
      } catch (error) {
        if (!active) return;
        setLoadError(error instanceof ApiError ? error.message : "We couldn’t load this conversation. Please try again.");
        setLoading(false);
      }
    }

    void loadConversation();
    return () => {
      active = false;
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, [matchId, retryCount]);

  useEffect(() => {
    if (!listRef.current || !stickToBottomRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  async function send() {
    if (sending || sendInFlightRef.current) return;
    setActionError("");
    const body = input.trim();
    if (!body) return;
    if (body.length > 2000) {
      setActionError("Message cannot exceed 2000 characters.");
      return;
    }
    const token = sessionStorage.getItem("access_token");
    if (!token) {
      setActionError("Please log in.");
      return;
    }
    sendInFlightRef.current = true;
    setSending(true);
    try {
      const message = await apiRequest<Message>(`/chat/${matchId}/messages/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ body }),
      });
      setMessages((current) => mergeMessages(current, [message]));
      stickToBottomRef.current = true;
      setInput("");
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : "We couldn’t send your message. Please try again.");
    } finally {
      sendInFlightRef.current = false;
      setSending(false);
    }
  }

  async function handleDelete(messageId: string) {
    setActionError("");
    const token = sessionStorage.getItem("access_token");
    if (!token) {
      setActionError("Please log in to delete this message.");
      return;
    }
    try {
      await apiRequest(`/chat/${matchId}/messages/${messageId}/delete/`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessages((m) =>
        m.map((msg) =>
          msg.id === messageId
            ? { ...msg, is_deleted: true, body: "[This message was deleted]" }
            : msg
        )
      );
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : "We couldn’t delete that message. Please try again.");
    }
  }

  async function handleEdit(messageId: string) {
    if (sending) return;
    setActionError("");
    const token = sessionStorage.getItem("access_token");
    if (!token) {
      setActionError("Please log in to edit this message.");
      return;
    }
    const body = editText.trim();
    if (!body) return;
    setSending(true);
    try {
      const updated = await apiRequest<Message>(`/chat/${matchId}/messages/${messageId}/`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ body }),
      });
      setMessages((m) => m.map((msg) => (msg.id === messageId ? updated : msg)));
      setEditingId(null);
      setEditText("");
      setMenuOpen(null);
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : "We couldn’t save your edit. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main>
      <div className="flex items-center gap-4">
        <Link className="text-sm text-stone-600 underline" href="/matches">
          Back
        </Link>
        <h1 className="text-2xl font-semibold">{profile ? profile.display_name : "Chat"}</h1>
        {profile?.photo_url && (
          <div className="ml-auto h-10 w-10 overflow-hidden rounded-full">
            <img src={profile.photo_url} alt={profile.display_name} className="h-full w-full object-cover" />
          </div>
        )}
      </div>

      {loading ? (
        <div aria-label="Loading conversation" aria-busy="true" className="mt-6 grid h-[60vh] place-items-center rounded-lg border bg-white p-4 text-stone-500">Loading messages…</div>
      ) : loadError ? (
        <section role="alert" className="mt-6 rounded-lg border bg-white p-6 text-center">
          <p className="text-sm text-stone-600">{loadError}</p>
          <button type="button" onClick={() => setRetryCount((count) => count + 1)} className="mt-4 min-h-11 rounded-xl bg-[#a9513d] px-5 text-sm font-semibold text-white hover:bg-[#923f30] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a9513d]">Try again</button>
        </section>
      ) : (
        <div
          className="mt-6 h-[60vh] overflow-auto rounded-lg border bg-white p-4"
          ref={listRef}
          role="log"
          aria-label="Conversation messages"
          aria-live="polite"
          onScroll={() => {
            if (listRef.current) {
              const { scrollHeight, scrollTop, clientHeight } = listRef.current;
              stickToBottomRef.current = scrollHeight - scrollTop - clientHeight < 80;
            }
          }}
        >
          {messages.length === 0 ? (
            <p className="text-stone-500">No messages yet. Say hello!</p>
          ) : (
            messages.map((m) => {
            const isOwn = userId && String(userId) === String(m.sender_id);
            return (
              <div key={m.id} className="mb-4 flex items-end gap-2 group">
                {isOwn && (
                  <div className="relative">
                    <button
                      type="button"
                      aria-label="Message actions"
                      className="p-1 text-lg leading-none text-stone-600 opacity-0 group-hover:opacity-100 hover:text-stone-900 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
                      onClick={() => setMenuOpen(menuOpen === m.id ? null : m.id)}
                    >
                      ⋮
                    </button>
                    {menuOpen === m.id && !m.is_deleted && (
                      <div className="absolute bottom-full right-0 z-50 mb-2 rounded border border-stone-300 bg-white shadow-lg">
                        {editingId === m.id ? (
                          <>
                            <button className="block w-full px-4 py-2 text-left text-sm text-blue-600 hover:bg-stone-100" onClick={() => handleEdit(m.id)} disabled={sending}>
                              Save
                            </button>
                            <button className="block w-full px-4 py-2 text-left text-sm text-stone-600 hover:bg-stone-100" onClick={() => { setEditingId(null); setEditText(""); setMenuOpen(null); }}>
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="block w-full px-4 py-2 text-left text-sm text-blue-600 hover:bg-stone-100" onClick={() => { setEditingId(m.id); setEditText(m.body); }}>
                              Edit
                            </button>
                            <button className="block w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-stone-100" onClick={() => { handleDelete(m.id); setMenuOpen(null); }}>
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}>
                  <div className={`${m.is_deleted ? "italic text-stone-400" : isOwn ? "bg-rose-600 text-white" : "bg-stone-100 text-stone-900"} max-w-[min(85vw,24rem)] whitespace-pre-wrap break-words rounded-xl px-4 py-2`}>
                    {editingId === m.id ? (
                      <textarea className="field w-full" value={editText} onChange={(e) => setEditText(e.target.value)} maxLength={2000} />
                    ) : (
                      m.body
                    )}
                  </div>
                  <div className="mt-1 flex gap-2 text-xs text-stone-500">
                    <time dateTime={m.created_at} title={new Date(m.created_at).toLocaleString()}>{formatTime(m.created_at)}</time>
                    {m.is_edited && <span>(edited)</span>}
                  </div>
                </div>
              </div>
            );
            })
          )}
        </div>
      )}

      {!loading && !loadError && (
        <form className="mt-4" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <div className="flex gap-3">
            <label className="sr-only" htmlFor="chat-message">Message</label>
            <textarea
              id="chat-message"
              aria-describedby="chat-message-help"
              className="field flex-1"
              rows={2}
              value={input}
              onChange={(event) => { setInput(event.target.value); setActionError(""); }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder="Write a message…"
              maxLength={2000}
              disabled={sending}
            />
            <div className="flex items-end">
              <button className="btn-primary" type="submit" disabled={sending || input.trim().length === 0}>
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
          </div>
          <p id="chat-message-help" className="mt-1 text-xs text-stone-500">Press Enter to send. Use Shift+Enter for a new line. Maximum 2000 characters.</p>
        </form>
      )}
      {actionError && <p role="alert" className="notice-error mt-3">{actionError}</p>}
      {syncError && <p role="status" className="mt-3 text-sm text-stone-600">{syncError}</p>}
    </main>
  );
}
