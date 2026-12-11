"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Send } from "lucide-react";

type Role = "student" | "mentor";
type Conversation = { conversationId: string; participantId: string; participantName: string; lastMessageAt: string | null; lastMessage: string | null; unreadCount: number };
type Message = { id: string; senderRole: Role; content: string; createdAt: string; readAt: string | null };
type Thread = { conversation: { conversationId: string; participantName: string }; messages: Message[]; hasMore: boolean; nextBefore: string | null };

export default function MessagesPanel({ role }: { role: Role }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState("");
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pendingSend = useRef<{ content: string; id: string } | null>(null);

  const loadConversations = useCallback(async () => {
    const response = await fetch("/api/messages", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load conversations.");
    const data = await response.json() as { conversations: Conversation[] };
    setConversations(data.conversations);
    setSelected((current) => current && data.conversations.some((c) => c.conversationId === current) ? current : data.conversations[0]?.conversationId ?? "");
  }, []);

  const loadThread = useCallback(async (conversationId: string, before?: string) => {
    const query = new URLSearchParams({ conversationId, limit: "100" });
    if (before) query.set("before", before);
    const response = await fetch(`/api/messages?${query}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load this conversation.");
    const data = await response.json() as Thread;
    if (before) setThread((current) => current?.conversation.conversationId === conversationId ? { ...data, messages: [...data.messages, ...current.messages] } : data);
    else setThread(data);
    const unread = data.messages.filter((message) => message.senderRole !== role && !message.readAt).map((message) => message.id);
    if (unread.length) {
      const response = await fetch("/api/messages", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId, messageIds: unread }) });
      if (!response.ok) throw new Error("Could not update unread messages.");
      setThread((current) => current?.conversation.conversationId === conversationId ? { ...current, messages: current.messages.map((m) => unread.includes(m.id) ? { ...m, readAt: new Date().toISOString() } : m) } : current);
      await loadConversations();
    }
  }, [loadConversations, role]);

  useEffect(() => {
    let active = true;
    loadConversations().catch(() => { if (active) setError("Messages are temporarily unavailable."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadConversations]);
  useEffect(() => {
    if (!selected) { setThread(null); setThreadLoading(false); return; }
    let active = true;
    setThread(null); setThreadLoading(true); setError("");
    loadThread(selected)
      .catch(() => { if (active) setError("Could not load this conversation."); })
      .finally(() => { if (active) setThreadLoading(false); });
    return () => { active = false; };
  }, [loadThread, selected]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      loadConversations().catch(() => setError("Could not refresh conversations."));
      if (selected) loadThread(selected).catch(() => setError("Could not refresh this conversation."));
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [loadConversations, loadThread, selected]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = text.trim();
    if (!selected || !content || sending) return;
    setSending(true); setError(""); setNotice("");
    if (!pendingSend.current || pendingSend.current.content !== content) pendingSend.current = { content, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: selected, clientMessageId: pendingSend.current.id, content }) });
      if (!response.ok) throw new Error("Message could not be sent. Please try again.");
      pendingSend.current = null;
      setText(""); setNotice("Message sent.");
      await Promise.all([loadThread(selected), loadConversations()]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Message could not be sent."); }
    finally { setSending(false); }
  }

  return <section className="panel messages-panel" id="messages">
    <div className="panel-title"><div><h3><MessageCircle size={15} style={{ verticalAlign: "-3px", marginRight: 6 }} />Messages</h3><span className="messages-subtitle">Private conversations with your {role === "student" ? "assigned mentor" : "assigned learners"}</span></div></div>
    {error && <p className="messages-alert error" role="alert">{error}</p>}{notice && <p className="messages-alert" role="status">{notice}</p>}
    {loading ? <p className="messages-muted">Loading conversations…</p> : !conversations.length ? <div className="messages-empty">No conversations are available yet.</div> : <div className="messages-layout">
      <div className="messages-list" aria-label="Conversations">{conversations.map((conversation) => <button className={`messages-person ${selected === conversation.conversationId ? "selected" : ""}`} key={conversation.conversationId} onClick={() => setSelected(conversation.conversationId)}>
        <span className="messages-avatar">{conversation.participantName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2)}</span><span className="messages-person-copy"><b>{conversation.participantName}</b><small>{conversation.lastMessage || "Start a conversation"}</small></span>{conversation.unreadCount > 0 && <span className="messages-unread" aria-label={`${conversation.unreadCount} unread`}>{conversation.unreadCount}</span>}
      </button>)}</div>
      <div className="messages-thread">{threadLoading ? <div className="messages-empty" role="status">Loading conversation messages…</div> : thread ? <><div className="messages-thread-head">Conversation with <b>{thread.conversation.participantName}</b></div>
        {thread.hasMore && <button className="messages-older" onClick={() => thread.nextBefore && loadThread(selected, thread.nextBefore).catch(() => setError("Could not load older messages."))}>Load older messages</button>}
        <div className="messages-history">{thread.messages.map((message) => <article key={message.id} className={`message-bubble ${message.senderRole === role ? "mine" : "theirs"}`}><p>{message.content}</p><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></article>)}</div>
        <form className="messages-compose" onSubmit={send}><label className="sr-only" htmlFor={`message-input-${role}`}>Write a message</label><textarea id={`message-input-${role}`} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Write a message…" required/><button className="primary-btn" disabled={sending || !text.trim()}>{sending ? "Sending…" : "Send"}<Send size={13}/></button></form>
      </> : error ? <div className="messages-empty">Conversation unavailable.</div> : <div className="messages-empty">Select a conversation to read your messages.</div>}</div>
    </div>}
  </section>;
}
