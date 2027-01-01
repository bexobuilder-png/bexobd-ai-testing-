import React from 'react';
import {
  SupportTicket,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  formatRelativeDateBangla,
} from '../../lib/supportTicketService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { Search, Plus, MessageSquare } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

interface SupportTicketListProps {
  tickets: SupportTicket[];
  loading: boolean;
  selectedTicketId: string | null;
  onSelectTicket: (ticket: SupportTicket) => void;
  onOpenCreateModal: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  statusFilter: 'all' | 'open' | 'in_progress' | 'resolved';
  onFilterChange: (filter: 'all' | 'open' | 'in_progress' | 'resolved') => void;
}

export default function SupportTicketList({
  tickets,
  loading,
  selectedTicketId,
  onSelectTicket,
  onOpenCreateModal,
  searchQuery,
  onSearchChange,
  statusFilter,
  onFilterChange,
}: SupportTicketListProps) {
  // Filter tickets
  const filtered = tickets.filter((t) => {
    const matchSearch =
      t.ticket_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.messages.some((m) => m.message.toLowerCase().includes(searchQuery.toLowerCase()));

    if (!matchSearch) return false;

    if (statusFilter === 'open') return t.status === 'open';
    if (statusFilter === 'in_progress') return t.status === 'in_progress';
    if (statusFilter === 'resolved') return t.status === 'resolved' || t.status === 'closed';
    return true;
  });

  return (
    <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col h-[700px] overflow-hidden">
      {/* Top Header: Search & Segmented Filter Tabs */}
      <div className="p-3.5 sm:p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3 bg-zinc-50/70 dark:bg-zinc-900/40">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-2.5" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="টিকেট আইডি, বিষয় বা বার্তা খুঁজুন..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-950 border border-zinc-200/70 dark:border-zinc-800 rounded-[10px] text-xs font-semibold tabular-nums">
          <GlassButton
            type="button"
            onClick={() => onFilterChange('all')}
            className={`flex-1 py-1.5 rounded-[8px] text-center transition-colors cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
           material="tinted" tint={0.5}>
            সব ({toBengaliNumber(tickets.length)})
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => onFilterChange('open')}
            className={`flex-1 py-1.5 rounded-[8px] text-center transition-colors cursor-pointer ${
              statusFilter === 'open'
                ? 'bg-white dark:bg-zinc-800 text-[#c2410c] dark:text-orange-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
           material="tinted" tint={0.5}>
            ওপেন ({toBengaliNumber(tickets.filter((t) => t.status === 'open').length)})
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => onFilterChange('in_progress')}
            className={`flex-1 py-1.5 rounded-[8px] text-center transition-colors cursor-pointer ${
              statusFilter === 'in_progress'
                ? 'bg-white dark:bg-zinc-800 text-amber-600 dark:text-amber-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
           material="tinted" tint={0.5}>
            চলমান ({toBengaliNumber(tickets.filter((t) => t.status === 'in_progress').length)})
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => onFilterChange('resolved')}
            className={`flex-1 py-1.5 rounded-[8px] text-center transition-colors cursor-pointer ${
              statusFilter === 'resolved'
                ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
           material="tinted" tint={0.5}>
            সমাধান ({toBengaliNumber(tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length)})
          </GlassButton>
        </div>
      </div>

      {/* Ticket List Body */}
      <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2 custom-scrollbar">
        {loading ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={`skel-${idx}`}
                className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 space-y-2.5"
              >
                <div className="flex justify-between items-center">
                  <div className="h-3 w-16 bg-zinc-200 dark:bg-zinc-800 rounded" />
                  <div className="h-3 w-14 bg-zinc-200 dark:bg-zinc-800 rounded" />
                </div>
                <div className="h-4 w-3/4 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-3 w-1/2 bg-zinc-200 dark:bg-zinc-800 rounded" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-3 text-zinc-400">
            <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-400">
              <MessageSquare className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                {searchQuery ? 'কোনো ফলাফল পাওয়া যায়নি' : 'কোনো টিকেট পাওয়া যায়নি'}
              </p>
              <p className="text-xs text-zinc-500 mt-0.5">
                {searchQuery
                  ? 'অনুগ্রহ করে ভিন্ন কোনো শব্দ বা টিকেট আইডি দিয়ে চেষ্টা করুন।'
                  : 'আপনার কোনো প্রশ্ন বা সমস্যা থাকলে নতুন টিকেট খুলে সাপোর্ট নিন।'}
              </p>
            </div>
            <GlassButton
              onClick={onOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন টিকেট তৈরি করুন</span>
            </GlassButton>
          </div>
        ) : (
          filtered.map((t) => {
            const isSelected = selectedTicketId === t.id;
            const priorityInfo = PRIORITY_CONFIG[t.priority] || PRIORITY_CONFIG.medium;
            const statusInfo = STATUS_CONFIG[t.status] || STATUS_CONFIG.open;
            const lastMsg = t.messages[t.messages.length - 1];
            const snippet = lastMsg?.message || 'কোনো বার্তা নেই';
            const relativeTime = formatRelativeDateBangla(t.updated_at || t.created_at);

            return (
              <div
                key={t.id}
                onClick={() => onSelectTicket(t)}
                className={`p-3 sm:p-3.5 rounded-xl border transition-colors cursor-pointer relative group ${
                  isSelected
                    ? 'bg-orange-50/60 dark:bg-orange-950/25 border-[#c2410c]/50'
                    : 'bg-white dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                {t.unread_by_user && (
                  <span
                    className="absolute top-3 right-3 w-2 h-2 rounded-full bg-[#c2410c]"
                    title="নতুন উত্তর এসেছে"
                  />
                )}

                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-xs text-[#c2410c] dark:text-orange-400 tabular-nums">
                      #{t.ticket_number}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${priorityInfo.badge}`}>
                      {priorityInfo.label.split(' ')[0]}
                    </span>
                  </div>

                  <span className="text-[10.5px] text-zinc-400 font-medium">
                    {relativeTime}
                  </span>
                </div>

                <h4 className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-white line-clamp-1 mb-1">
                  {t.subject}
                </h4>

                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1 mb-2 leading-relaxed">
                  {lastMsg?.sender === 'support' ? (
                    <span className="text-[#c2410c] dark:text-orange-400 font-semibold mr-1">সাপোর্ট:</span>
                  ) : (
                    <span className="text-zinc-400 mr-1">আপনি:</span>
                  )}
                  {snippet}
                </p>

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-800/60 text-[10.5px]">
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium truncate">
                    {t.category}
                  </span>

                  <span className={`px-2 py-0.5 rounded-md font-semibold inline-flex items-center gap-1 shrink-0 ${statusInfo.badge}`}>
                    <span>{statusInfo.icon}</span>
                    <span>{statusInfo.label.split(' ')[0]}</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Quick Footer Action */}
      <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-2">
        <GlassButton
          onClick={onOpenCreateModal}
          className="w-full py-2.5 px-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
         material="tinted" tint={0.5}>
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>নতুন টিকেট তৈরি করুন</span>
        </GlassButton>
      </div>
    </div>
  );
}
