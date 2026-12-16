"use client";

import { FormEvent, useState } from "react";
import { Bot, MessageCircle, Send, X } from "lucide-react";

interface Message {
  role: "user" | "assistant";
  text: string;
}

export function AIAssistant() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(e: FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text || loading) return;
    setQuestion("");
    setError(null);
    setMessages((current) => [...current, { role: "user", text }]);
    setLoading(true);
    try {
      const response = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message ?? "AI assistant failed");
      setMessages((current) => [...current, { role: "assistant", text: data.answer }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI assistant failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open AI assistant"
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-[#0f4c5c] px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-[#0b3a46]"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        AI assistant
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-slate-900/30 p-4 sm:items-end">
          <section className="flex h-[min(620px,calc(100vh-2rem))] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="ai-title">
            <header className="flex items-center justify-between bg-[#0f4c5c] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5" aria-hidden="true" />
                <div>
                  <h2 id="ai-title" className="text-sm font-semibold">ERP AI assistant</h2>
                  <p className="text-[11px] text-white/75">Ask about your workspace data</p>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close AI assistant" className="rounded p-1 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3">
              {messages.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">
                  Try: “How many active guards do we have?” or “Which clients have pending receivables?”
                </div>
              )}
              {messages.map((message, index) => (
                <div key={`${message.role}-${index}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${message.role === "user" ? "bg-[#0f4c5c] text-white" : "border border-slate-200 bg-white text-slate-800"}`}>
                    {message.text}
                  </div>
                </div>
              ))}
              {loading && <div className="text-xs text-slate-500">Assistant is checking the workspace...</div>}
              {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
            </div>

            <form onSubmit={ask} className="flex gap-2 border-t border-slate-200 bg-white p-3">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={500}
                placeholder="Ask a question..."
                aria-label="Ask the AI assistant"
                className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <button type="submit" disabled={loading || !question.trim()} aria-label="Send question" className="rounded-md bg-[#0f4c5c] px-3 text-white disabled:opacity-50">
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
