import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import xml from 'highlight.js/lib/languages/xml';
import { Activity, ArrowDown, Check, CircleHelp, Copy, History, Menu, MessageSquare, Plus, Search, Send, Shield, ShieldCheck, Sparkles, Pencil, Sun, Moon, Trash2, WifiOff, X } from 'lucide-react';
import { deleteConversation, listConversations, saveConversation } from './storage.js';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('python', python);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);

const newConversation = () => ({
  id: crypto.randomUUID(),
  title: 'New conversation',
  messages: [],
  updatedAt: Date.now(),
});

function readStorage(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.alert('Copy failed. Long-press the text to copy it.');
    return false;
  }
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    throw new Error('The HACKBOT API returned an invalid response.');
  }
}

function App() {
  const [conversations, setConversations] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [apiOnline, setApiOnline] = useState(false);
  const [serverOnline, setServerOnline] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light');
  const refreshTimer = useRef(null);
  const [balance, setBalance] = useState(null);
  const [pending, setPending] = useState([]);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    writeStorage('hackbot-theme', nextTheme);
  };

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await listConversations());
    } catch (error) {
      setNotice(error.message);
    }
  }, []);

  useEffect(() => {
    refreshConversations();
    let timer;
    // Retry until the server answers (free hosts can take a while to wake up).
    const check = () => fetch('/api/health')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Backend is unavailable')))
      .then((data) => {
        setServerOnline(true);
        setApiOnline(Boolean(data.aiConfigured));
      })
      .catch(() => {
        setServerOnline(false);
        setApiOnline(false);
        timer = setTimeout(check, 5000);
      });
    check();
    return () => clearTimeout(timer);
  }, [refreshConversations]);

  // Reload the balance at start and whenever a reply finishes.
  const waiting = pending.length;
  useEffect(() => {
    if (!apiOnline) return;
    fetch('/api/credits', { headers: { 'x-access-code': encodeURIComponent(readStorage('hackbot-code')) } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) setBalance(data.remaining); })
      .catch(() => {});
  }, [apiOnline, waiting]);

  useEffect(() => {
    if (!notice) return undefined;
    refreshTimer.current = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(refreshTimer.current);
  }, [notice]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openNewChat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filteredConversations = useMemo(() => conversations.filter((chat) => chat.title.toLowerCase().includes(filter.toLowerCase())), [conversations, filter]);

  const openNewChat = (prompt = '') => {
    if (typeof prompt !== 'string') prompt = '';
    setConversation(newConversation());
    setPendingPrompt(prompt);
    setMobileOpen(false);
  };

  const selectConversation = (chat) => {
    setConversation(chat);
    setMobileOpen(false);
  };

  // Latest copy of each chat, so a late reply never overwrites newer changes.
  const latest = useRef(new Map());
  const deleted = useRef(new Set());

  const persistConversation = async (value) => {
    latest.current.set(value.id, value);
    // Update the screen only if this chat is still the open one.
    setConversation((current) => (current?.id === value.id ? value : current));
    try {
      await saveConversation(value);
      await refreshConversations();
    } catch (error) {
      setNotice(error.message);
    }
  };

  const renameConversation = async (title) => {
    const trimmed = title.trim();
    if (!trimmed) {
      setNotice('Conversation titles cannot be empty.');
      return;
    }
    if (conversation) await persistConversation({ ...conversation, title: trimmed, updatedAt: Date.now() });
  };

  const requestReply = async (chat) => {
    const { id, messages } = chat;
    setPending((ids) => [...ids, id]);
    setNotice('');
    try {
      const body = JSON.stringify({ messages: messages.filter((m) => !m.content.startsWith('Demo mode is active.')).slice(-40).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) })) });
      const send = () => fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': encodeURIComponent(readStorage('hackbot-code')) },
        body,
      });
      let response = await send();
      if (response.status === 401) {
        const code = window.prompt('Enter the access code');
        if (code) {
          writeStorage('hackbot-code', code.trim());
          response = await send();
        }
      }
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data.error || 'The AI service could not complete this request.');
      const now = latest.current.get(id);
      // Drop the reply if the chat was deleted or cleared while waiting.
      if (deleted.current.has(id) || !now?.messages.length) return;
      await persistConversation({ ...now, messages: [...messages, { role: 'assistant', content: data.reply }], updatedAt: Date.now() });
    } catch (error) {
      setNotice(error.message);
    } finally {
      setPending((ids) => ids.filter((item) => item !== id));
    }
  };

  const sendMessage = async (text) => {
    if (!text.trim()) return;
    const base = conversation || newConversation();
    const updated = {
      ...base,
      title: base.messages.length ? base.title : text.trim().slice(0, 40),
      messages: [...base.messages, { role: 'user', content: text.trim() }],
      updatedAt: Date.now(),
    };
    if (!conversation) setConversation(updated);
    await persistConversation(updated);
    await requestReply(updated);
  };

  // Retries a failed message, or replaces the last answer.
  const regenerateResponse = async () => {
    if (!conversation || !apiOnline) return;
    const last = conversation.messages.at(-1);
    const messages = last?.role === 'assistant' ? conversation.messages.slice(0, -1) : conversation.messages;
    latest.current.set(conversation.id, conversation);
    await requestReply({ ...conversation, messages });
  };

  const onDeleteChat = async (event, id) => {
    event.stopPropagation();
    if (!window.confirm('Delete this chat?')) return;
    try {
      deleted.current.add(id);
      await deleteConversation(id);
      setConversations((items) => items.filter((item) => item.id !== id));
      if (conversation?.id === id) setConversation(null);
    } catch (error) {
      setNotice(error.message);
    }
  };

  return (
    <div className="app-shell">
      {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Shield size={22} strokeWidth={2.2} /></div>
          <div><span className="brand-name">HACK<span>BOT</span></span><span className="brand-caption">AI CHATBOT</span></div>
          <button className="icon-btn mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <button className="new-chat" onClick={openNewChat}><Plus size={17} /> New conversation <span>Ctrl K</span></button>
        <div className="history-head"><span className="side-label">RECENT CHATS</span><button className="icon-btn tiny" onClick={refreshConversations} aria-label="Refresh chats"><History size={15} /></button></div>
        <div className="history-search"><Search size={14} /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" /></div>
        <div className="history-list">
          {filteredConversations.map((chat) => (
            <div key={chat.id} className={`history-item ${conversation?.id === chat.id ? 'history-active' : ''}`}>
              <button type="button" className="history-open" onClick={() => selectConversation(chat)}><MessageSquare size={14} /><span>{chat.title}</span></button>
              <button type="button" className="delete-chat" aria-label={`Delete ${chat.title}`} onClick={(event) => onDeleteChat(event, chat.id)}><Trash2 size={14} /></button>
            </div>
          ))}
          {!filteredConversations.length && <div className="empty-history">{filter ? 'No matching conversations' : 'Your saved conversations will appear here.'}</div>}
        </div>
        <div className="sidebar-bottom">
          <div className={`connection-card ${apiOnline ? 'connected' : ''}`}>
            <span className="connection-dot" /><span><b>{apiOnline ? 'AI configured' : 'AI unavailable'}</b><small>{apiOnline ? 'Ready for a conversation' : serverOnline ? 'Provider setup required' : 'Backend not reachable'}</small></span><Activity size={15} />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="breadcrumb"><b>Chat</b></div>
          <div className="topbar-right">
            <div className={`status-pill ${apiOnline ? 'status-up' : ''}`}><span className="status-dot" />{balance !== null ? `$${balance.toFixed(2)} left` : apiOnline ? 'AI configured' : serverOnline ? 'AI setup needed' : 'Offline mode'}</div>
            <button className="icon-btn theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}>
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </header>
        {notice && <div className="toast" role="status"><CircleHelp size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
        <div className="page-content">
          <ChatView
            key={conversation?.id || 'welcome'}
            sending={pending.includes(conversation?.id)}
            conversation={conversation}
            initialPrompt={pendingPrompt}
            clearInitialPrompt={() => setPendingPrompt('')}
            onRename={renameConversation}
            onNewChat={openNewChat}
            onSend={sendMessage}
            onClear={async () => {
              if (!conversation?.messages.length || !window.confirm('Clear all messages in this chat?')) return;
              const cleared = { ...conversation, messages: [], updatedAt: Date.now() };
              await persistConversation(cleared);
            }}
            onRegenerate={regenerateResponse}
            apiOnline={apiOnline}
          />
        </div>
      </main>
    </div>
  );
}

function ChatView({ conversation, initialPrompt, clearInitialPrompt, onRename, onNewChat, onSend, onClear, onRegenerate, apiOnline, sending }) {
  const [input, setInput] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation?.title || '');
  const bottomRef = useRef(null);
  const lastMessage = conversation?.messages.at(-1);
  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      clearInitialPrompt();
    }
  }, [conversation?.id]);
  useEffect(() => {
    setTitleDraft(conversation?.title || '');
    setEditingTitle(false);
  }, [conversation?.id, conversation?.title]);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.messages.length, sending]);

  const submit = async (event) => {
    event.preventDefault();
    if (!input.trim() || sending) return;
    const value = input;
    setInput('');
    await onSend(value);
  };

  if (!conversation) return <div className="chat-welcome">
    <div className="welcome-emblem"><Sparkles size={22} /></div><div className="eyebrow">YOUR AI ASSISTANT</div><h1>How can I<br /><span>help you?</span></h1><p>Ask me anything.</p>
    
    <ChatComposer input={input} setInput={setInput} submit={submit} sending={sending} emptyState />
    {!apiOnline && <div className="chat-unavailable"><WifiOff size={14} /> AI is not connected yet. Replies will not work.</div>}
  </div>;

  return <div className="chat-screen">
    <div className="chat-header"><div><div className="eyebrow">AI CHAT</div>{editingTitle ? <form className="rename-form" onSubmit={(event) => { event.preventDefault(); onRename(titleDraft); setEditingTitle(false); }}><input aria-label="Conversation title" value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)} maxLength={60} autoFocus /><button className="icon-btn" type="submit" aria-label="Save title"><Check size={15} /></button><button className="icon-btn" type="button" onClick={() => setEditingTitle(false)} aria-label="Cancel rename"><X size={15} /></button></form> : <h2>{conversation.title}<button className="rename-button" onClick={() => setEditingTitle(true)} aria-label="Rename conversation"><Pencil size={12} /></button></h2>}</div><div className="chat-tools"><button className="tool-button" onClick={onClear}><Trash2 size={15} /> Clear</button><button className="tool-button" onClick={onRegenerate} disabled={!apiOnline || sending || !lastMessage}>{sending ? <div className="mini-spinner" /> : <ArrowDown size={15} />} {lastMessage?.role === 'user' && !sending ? 'Retry' : 'Regenerate'}</button><button className="icon-btn" onClick={onNewChat} title="New conversation" aria-label="New conversation"><Plus size={17} /></button></div></div>
    <div className="messages-area">
      {!conversation.messages.length && <div className="chat-empty"><div className="welcome-emblem"><Sparkles size={20} /></div><h3>How can I help you?</h3><p>Type a message to start.</p></div>}
      {conversation.messages.map((message, index) => <Message key={`${conversation.id}-${index}`} message={message} />)}
      {sending && <div className="message-row assistant-row"><div className="bot-avatar"><Shield size={16} /></div><div className="typing-indicator"><span /><span /><span /></div></div>}
      <div ref={bottomRef} />
    </div>
    <div className="composer-wrap"><ChatComposer input={input} setInput={setInput} submit={submit} sending={sending} /><p className="composer-disclaimer"><ShieldCheck size={12} /> HACKBOT can make mistakes. Check important answers.</p></div>
  </div>;
}

function ChatComposer({ input, setInput, submit, sending, emptyState }) {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  return <form className={`composer ${emptyState ? 'composer-empty' : ''}`} onSubmit={submit}>
    <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !touch && !event.nativeEvent.isComposing) { event.preventDefault(); submit(event); } }} placeholder="Type your message..." rows={2} maxLength={8000} disabled={sending} aria-label="Message HACKBOT" />
    <div className="composer-bottom"><span>{touch ? 'Tap the send button to send' : 'Enter to send · Shift+Enter for new line'}</span><button type="submit" className="send-button" disabled={sending || !input.trim()} aria-label="Send message">{sending ? <div className="mini-spinner" /> : <Send size={16} />}</button></div>
  </form>;
}

function Message({ message }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(message.content))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return <div className={`message-row ${message.role === 'assistant' ? 'assistant-row' : 'user-row'}`}>
    {message.role === 'assistant' && <div className="bot-avatar"><Shield size={16} /></div>}
    <div className="message-content"><div className="message-label">{message.role === 'assistant' ? 'HACKBOT' : 'YOU'}</div><div className={`message-bubble ${message.role}`}><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      pre: ({ children }) => <>{children}</>,
      code({ className, children, ...props }) {
        const language = /language-(\w+)/.exec(className || '')?.[1];
        const rawCode = String(children).replace(/\n$/, '');
        if (!className && !String(children).includes('\n')) return <code {...props}>{children}</code>;
        const highlighted = language && hljs.getLanguage(language) ? hljs.highlight(rawCode, { language }).value : hljs.highlightAuto(rawCode).value;
        return <div className="code-block"><div className="code-head"><span>{language || 'code'}</span><button onClick={() => copyText(rawCode)}><Copy size={12} /> Copy</button></div><pre><code dangerouslySetInnerHTML={{ __html: highlighted }} /></pre></div>;
      },
    }}>{message.content}</ReactMarkdown></div>{message.role === 'assistant' && <button className="copy-response" onClick={copy} aria-label="Copy response">{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}</button>}</div>
  </div>;
}

export default App;
