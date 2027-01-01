import { useState, useEffect, type FormEvent } from 'react';
import { Wrench, Plus, Trash2, CheckCircle2, Circle, StickyNote } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { GlassButton } from '@/components/liquid-glass';

interface CustomNote {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export default function SubAdminCustomPage() {
  const { user } = useAuth();
  const storageKey = `bexo_sub_admin_notes_${user?.id || 'default'}`;

  const [notes, setNotes] = useState<CustomNote[]>([]);
  const [newNote, setNewNote] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setNotes(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const persist = (next: CustomNote[]) => {
    setNotes(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleAddNote = (e: FormEvent) => {
    e.preventDefault();
    const clean = newNote.trim();
    if (!clean) return;
    const item: CustomNote = {
      id: `${Date.now()}`,
      text: clean,
      done: false,
      createdAt: new Date().toISOString(),
    };
    persist([item, ...notes]);
    setNewNote('');
  };

  const toggleNote = (id: string) => {
    persist(notes.map((n) => (n.id === id ? { ...n, done: !n.done } : n)));
  };

  const deleteNote = (id: string) => {
    persist(notes.filter((n) => n.id !== id));
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex items-center gap-3.5">
        <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
          <Wrench className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">কাস্টম ওয়ার্কস্পেস ও নোটস</h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            প্রোডাক্ট লিস্টিং চেকলিস্ট ও দৈনন্দিন কাজের নোট এই ব্রাউজারে সংরক্ষণ করুন। Supabase-এ ক্লাউড সিঙ্কের জন্য ম্যানুয়াল SQL ফাইল <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">docs/sub_admin_notes_manual.sql</span> প্রস্তুত আছে।
          </p>
        </div>
      </div>

      <form
        onSubmit={handleAddNote}
        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          value={newNote}
          onChange={(e) => setNewNote(e.target.value)}
          placeholder="নতুন কাজের নোট বা চেকলিস্ট আইটেম লিখুন..."
          className="flex-1 h-10 px-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#104b98]"
        />
        <GlassButton
          type="submit"
          className="h-10 px-4 bg-[#104b98] hover:bg-[#0d3d7d] text-white rounded-[10px] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
         material="tinted" tint={0.5}>
          <Plus className="w-4 h-4" strokeWidth={1.5} />
          <span>যোগ করুন</span>
        </GlassButton>
      </form>

      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-100 dark:divide-zinc-800">
        {notes.length === 0 ? (
          <div className="p-10 text-center text-zinc-400 text-xs flex flex-col items-center gap-2">
            <StickyNote className="w-7 h-7 text-zinc-300 dark:text-zinc-700" strokeWidth={1.5} />
            <span>এখনও কোনো নোট যোগ করা হয়নি।</span>
          </div>
        ) : (
          notes.map((note) => (
            <div key={note.id} className="p-4 flex items-start justify-between gap-3">
              <GlassButton
                type="button"
                onClick={() => toggleNote(note.id)}
                className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
               tint={0.5}>
                {note.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                ) : (
                  <Circle className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                )}
                <div className="min-w-0">
                  <p
                    className={`text-xs font-medium break-words ${
                      note.done ? 'line-through text-zinc-400' : 'text-zinc-800 dark:text-zinc-200'
                    }`}
                  >
                    {note.text}
                  </p>
                  <span className="text-[10px] text-zinc-400 tabular-nums">
                    {new Date(note.createdAt).toLocaleString('bn-BD')}
                  </span>
                </div>
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => deleteNote(note.id)}
                className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-[8px] cursor-pointer shrink-0"
                aria-label="Delete note"
               tint={0.5}>
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
