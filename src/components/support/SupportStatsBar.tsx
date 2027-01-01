import React from 'react';
import { SupportTicket, TicketStatus } from '../../lib/supportTicketService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { MessageSquare, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

interface SupportStatsBarProps {
  tickets: SupportTicket[];
  activeFilter: 'all' | 'open' | 'in_progress' | 'resolved';
  onFilterChange: (filter: 'all' | 'open' | 'in_progress' | 'resolved') => void;
}

export default function SupportStatsBar({
  tickets,
  activeFilter,
  onFilterChange,
}: SupportStatsBarProps) {
  const totalCount = tickets.length;
  const pendingCount = tickets.filter(t => t.status === 'open').length;
  const inProgressCount = tickets.filter(t => t.status === 'in_progress').length;
  const resolvedCount = tickets.filter(t => t.status === 'resolved' || t.status === 'closed').length;

  const statItems = [
    {
      id: 'all' as const,
      label: 'মোট টিকেট',
      englishLabel: 'Total Tickets',
      count: totalCount,
      icon: MessageSquare,
      color: 'text-blue-600 dark:text-blue-400',
      bg: 'bg-blue-50/70 dark:bg-blue-950/40',
      activeBorder: 'border-blue-500 ring-2 ring-blue-500/20',
    },
    {
      id: 'open' as const,
      label: 'অপেক্ষমাণ',
      englishLabel: 'Pending',
      count: pendingCount,
      icon: AlertCircle,
      color: 'text-orange-600 dark:text-orange-400',
      bg: 'bg-orange-50/70 dark:bg-orange-950/40',
      activeBorder: 'border-orange-500 ring-2 ring-orange-500/20',
    },
    {
      id: 'in_progress' as const,
      label: 'চলমান',
      englishLabel: 'In Progress',
      count: inProgressCount,
      icon: Clock,
      color: 'text-amber-600 dark:text-amber-400',
      bg: 'bg-amber-50/70 dark:bg-amber-950/40',
      activeBorder: 'border-amber-500 ring-2 ring-amber-500/20',
    },
    {
      id: 'resolved' as const,
      label: 'সমাধানকৃত',
      englishLabel: 'Resolved',
      count: resolvedCount,
      icon: CheckCircle2,
      color: 'text-emerald-600 dark:text-emerald-400',
      bg: 'bg-emerald-50/70 dark:bg-emerald-950/40',
      activeBorder: 'border-emerald-500 ring-2 ring-emerald-500/20',
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
      {statItems.map((item) => {
        const IconComponent = item.icon;
        const isActive = activeFilter === item.id;

        return (
          <GlassButton
            key={item.id}
            type="button"
            onClick={() => onFilterChange(item.id)}
            className={`relative p-3.5 sm:p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
              isActive
                ? 'bg-orange-50/40 dark:bg-orange-950/20 border-[#c2410c]'
                : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
           material="tinted" tint={0.5}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                {item.label}
              </span>
              <div className={`w-8 h-8 rounded-[10px] ${item.bg} ${item.color} flex items-center justify-center shrink-0`}>
                <IconComponent className="w-4 h-4" strokeWidth={1.5} />
              </div>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white font-mono tabular-nums tracking-tight">
                {toBengaliNumber(item.count)}
              </span>
              <span className="text-[11px] text-zinc-400 font-medium">
                টি
              </span>
            </div>

            <div className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-0.5 truncate">
              {item.englishLabel}
            </div>
          </GlassButton>
        );
      })}
    </div>
  );
}
