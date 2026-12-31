import { supabase } from './supabase';
import { classifyAdminOrderBucket, type AdminOrderStatusBucket } from '../../shared/catalogQuery';

export type AdminOrderTabKey = 'all' | AdminOrderStatusBucket;

export interface CanonicalAdminOrderCounts {
  all: number;
  pending: number;
  processing: number;
  shipped: number;
  delivered: number;
  cancelled: number;
  returned: number;
}

export const DEFAULT_ADMIN_ORDER_COUNTS: CanonicalAdminOrderCounts = {
  all: 0,
  pending: 0,
  processing: 0,
  shipped: 0,
  delivered: 0,
  cancelled: 0,
  returned: 0,
};

/**
 * Applies mutually-exclusive, exhaustive PostgREST tab filters matching
 * `classifyAdminOrderBucket` 1:1 (`returned > cancelled > delivered > shipped > processing > pending`),
 * safely handling NULLs so `all === sum(all 6 status buckets)`.
 */
export function applyAdminOrderTabPostgrestFilter<TQuery extends { or: (filters: string) => TQuery }>(
  query: TQuery,
  tab: AdminOrderTabKey
): TQuery {
  if (tab === 'all') return query;

  if (tab === 'returned') {
    return query.or('order_status.ilike.%return%,delivery_status.ilike.%return%');
  }

  if (tab === 'cancelled') {
    return query
      .or('order_status.ilike.%cancel%,delivery_status.ilike.%cancel%')
      .or('order_status.is.null,order_status.not.ilike.%return%')
      .or('delivery_status.is.null,delivery_status.not.ilike.%return%');
  }

  if (tab === 'delivered') {
    return query
      .or('order_status.ilike.%deliver%,order_status.ilike.%complete%,delivery_status.ilike.%deliver%,delivery_status.ilike.%complete%')
      .or('order_status.is.null,and(order_status.not.ilike.%return%,order_status.not.ilike.%cancel%)')
      .or('delivery_status.is.null,and(delivery_status.not.ilike.%return%,delivery_status.not.ilike.%cancel%)');
  }

  if (tab === 'shipped') {
    return query
      .or('order_status.ilike.%ship%,order_status.ilike.%transit%')
      .or(
        'order_status.is.null,and(order_status.not.ilike.%return%,order_status.not.ilike.%cancel%,order_status.not.ilike.%deliver%,order_status.not.ilike.%complete%)'
      )
      .or(
        'delivery_status.is.null,and(delivery_status.not.ilike.%return%,delivery_status.not.ilike.%cancel%,delivery_status.not.ilike.%deliver%,delivery_status.not.ilike.%complete%)'
      );
  }

  if (tab === 'processing') {
    return query
      .or('order_status.ilike.%process%,order_status.ilike.%confirm%')
      .or(
        'order_status.is.null,and(order_status.not.ilike.%return%,order_status.not.ilike.%cancel%,order_status.not.ilike.%deliver%,order_status.not.ilike.%complete%,order_status.not.ilike.%ship%,order_status.not.ilike.%transit%)'
      )
      .or(
        'delivery_status.is.null,and(delivery_status.not.ilike.%return%,delivery_status.not.ilike.%cancel%,delivery_status.not.ilike.%deliver%,delivery_status.not.ilike.%complete%)'
      );
  }

  // 'pending' catches everything remaining (pending, null, blank, unknown)
  return query
    .or(
      'order_status.is.null,and(order_status.not.ilike.%return%,order_status.not.ilike.%cancel%,order_status.not.ilike.%deliver%,order_status.not.ilike.%complete%,order_status.not.ilike.%ship%,order_status.not.ilike.%transit%,order_status.not.ilike.%process%,order_status.not.ilike.%confirm%)'
    )
    .or(
      'delivery_status.is.null,and(delivery_status.not.ilike.%return%,delivery_status.not.ilike.%cancel%,delivery_status.not.ilike.%deliver%,delivery_status.not.ilike.%complete%)'
    );
}

/**
 * Fetches exact order bucket counts using `classifyAdminOrderBucket` over scalar status rows
 * (paginated in 1000-row chunks) so Dashboard Overview and Order Management ALWAYS agree
 * and never mismatch because of overlapping `.or()` filters or missing `returned` bucket.
 */
export async function fetchCanonicalAdminOrderCounts(searchTerm = ''): Promise<CanonicalAdminOrderCounts> {
  const counts: CanonicalAdminOrderCounts = { ...DEFAULT_ADMIN_ORDER_COUNTS };
  const cleanSearch = searchTerm.replace(/[,()\\]/g, ' ').trim();
  const pageSize = 1000;
  let from = 0;

  while (from < 20000) {
    let q = supabase
      .from('orders')
      .select('order_status, delivery_status')
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (cleanSearch) {
      q = q.or(
        `order_number.ilike.%${cleanSearch}%,customer_name.ilike.%${cleanSearch}%,customer_phone.ilike.%${cleanSearch}%`
      );
    }

    const { data, error } = await q;
    if (error) {
      throw error;
    }

    const rows = (data || []) as Array<{ order_status?: string | null; delivery_status?: string | null }>;
    for (const row of rows) {
      const bucket = classifyAdminOrderBucket(row);
      counts.all += 1;
      counts[bucket] += 1;
    }

    if (rows.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return counts;
}
