'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MessageCircle, Send, X } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const EXAMPLES = ['What does a tractor cost?', 'How do I book a machine?', 'ट्रैक्टर का किराया कितना है?'];

/** Small chat box that answers farmers' questions about machines, prices and booking */
export function ChatAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, sending, error]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || sending) return;
    const history: ChatMessage[] = [...messages, { role: 'user', content: question }];
    setMessages(history);
    setInput('');
    setError('');
    setSending(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/customer/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The last few turns are enough; an odd number keeps a question first
        body: JSON.stringify({ messages: history.slice(-9) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message);
      setMessages([...history, { role: 'assistant', content: json.data.reply }]);
    } catch (err) {
      // Put the question back so it can be sent again
      setMessages(messages);
      setInput(question);
      const reason = err instanceof Error && !(err instanceof TypeError) ? err.message : '';
      setError(reason || 'Could not reach the assistant. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#a3e635] text-[#0c1116] text-sm font-bold shadow-lg cursor-pointer"
      >
        <MessageCircle className="w-5 h-5" />
        Ask us
      </button>
    );
  }

  return (
    <section
      aria-label="Assistant"
      className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm h-[min(520px,calc(100dvh-2rem))] flex flex-col rounded-[26px] bg-white text-slate-900 shadow-2xl overflow-hidden"
    >
      <header className="flex items-center justify-between px-5 py-3.5 bg-[#151b22] text-white">
        <div>
          <h2 className="text-sm font-semibold">Dharti Assistant</h2>
          <p className="text-xs text-slate-400">AI answers can be wrong. The office confirms.</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="p-1.5 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm" aria-live="polite">
        <p className="w-fit max-w-[85%] rounded-2xl bg-slate-100 px-3.5 py-2.5">
          Namaste! Ask me about machines, prices or booking.
        </p>
        {messages.length === 0 &&
          EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => send(example)}
              className="block rounded-full border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {example}
            </button>
          ))}
        {messages.map((m, i) => (
          <p
            key={i}
            className={`w-fit max-w-[85%] rounded-2xl px-3.5 py-2.5 whitespace-pre-wrap break-words ${
              m.role === 'user' ? 'ml-auto bg-[#a3e635] text-[#0c1116]' : 'bg-slate-100'
            }`}
          >
            {m.content}
          </p>
        ))}
        {sending && (
          <p className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Thinking...
          </p>
        )}
        {error && <p className="text-xs text-rose-700">{error}</p>}
        <div ref={bottom} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex items-center gap-2 p-3 border-t border-slate-200"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={500}
          autoFocus
          placeholder="Type your question"
          aria-label="Your question"
          className="flex-1 min-w-0 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send"
          className="p-2.5 rounded-full bg-[#a3e635] text-[#0c1116] disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
