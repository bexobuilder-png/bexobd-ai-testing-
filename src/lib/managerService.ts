import { supabase } from './supabase';
import { walletLedgerService, type WalletTransaction } from './walletLedgerService';

export interface ManagerOrderData {
  id: string;
  order_number: string;
  user_id: string;
  created_at: string;
  order_status: string;
  delivery_status: string;
  payment_status: string;
  customer_name: string;
  customer_phone: string;
  delivery_district: string;
  delivery_address: string;
  total_items: number;
  product_subtotal: number;
  wholesale_subtotal: number;
  delivery_charge: number;
  total_amount: number;
  reseller_profit: number;
  advance_delivery_charge: boolean;
  notes?: string;
  
  // Computed fields
  is_sent_to_manager: boolean;
  is_profit_transferred: boolean;
  transferred_at?: string;
  items_summary?: string;
  reseller_info?: {
    personal_name?: string;
    business_name?: string;
    mobile_number?: string;
    email?: string;
  };
}

export interface ResellerProfitSummary {
  userId: string;
  name: string;
  businessName: string;
  phone: string;
  email: string;
  totalOrders: number;
  deliveredOrders: number;
  totalSales: number;
  totalWholesale: number;
  totalProfitEarned: number;
  transferredProfit: number;
  pendingProfit: number;
  currentBalance: number;
}

export const managerService = {
  /**
   * Check if an order is marked for Manager Point
   */
  isOrderSentToManager(order: any): boolean {
    if (!order) return false;
    const notes = String(order.notes || order.delivery_address || '');
    if (notes.includes('[MANAGER_POINT:')) return true;
    
    // Delivered orders are naturally eligible for Manager Point
    const os = (order.order_status || '').toLowerCase();
    const ds = (order.delivery_status || '').toLowerCase();
    return os === 'delivered' || ds === 'delivered';
  },

  /**
   * Check if order profit is already settled / transferred to reseller's wallet
   */
  isProfitSettled(order: any, transactions: WalletTransaction[] = []): boolean {
    if (!order) return false;
    const notes = String(order.notes || order.delivery_address || '');
    if (notes.includes('[MANAGER_POINT: settled]')) return true;

    // Check if wallet_transactions already has a record for this order
    const orderNum = String(order.order_number || '');
    const orderId = String(order.id || '');
    return transactions.some(
      (t) =>
        t.reference_type === 'order_delivery' &&
        (t.reference_id === orderNum || t.reference_id === orderId)
    );
  },

  /**
   * Send / Mark an order to Manager Point
   */
  async sendOrderToManager(orderId: string, currentNotes?: string): Promise<boolean> {
    try {
      const existing = currentNotes || '';
      if (existing.includes('[MANAGER_POINT:')) {
        return true; // Already tagged
      }

      const updatedNotes = `${existing.trim()} [MANAGER_POINT: pending]`.trim();

      const { error } = await supabase
        .from('orders')
        .update({ notes: updatedNotes })
        .eq('id', orderId);

      if (error) {
        console.error('Error sending order to manager point:', error);
        return false;
      }

      window.dispatchEvent(new Event('bexo_order_placed'));
      return true;
    } catch (err) {
      console.error('Exception in sendOrderToManager:', err);
      return false;
    }
  },

  /**
   * Transfer profit from Manager Point directly into the Reseller's Account (Wallet)
   */
  async transferProfitToReseller(payload: {
    order: any;
    profitAmount?: number;
    customNote?: string;
  }): Promise<{ success: boolean; transaction?: WalletTransaction; error?: string }> {
    const { order, profitAmount, customNote } = payload;
    if (!order || !order.user_id) {
      return { success: false, error: 'অর্ডার বা রিসেলার তথ্য পাওয়া যায়নি।' };
    }

    try {
      // 1. Targeted duplicate check in Supabase (never downloads full wallet history)
      const refCandidates = Array.from(new Set([order.id, order.order_number].filter(Boolean).map(String)));
      const isFlaggedInNotes = String(order.notes || '').includes('[MANAGER_POINT: settled');
      if (isFlaggedInNotes) {
        return {
          success: false,
          error: `অর্ডার #${order.order_number} এর প্রফিট ইতোমধ্যে রিসেলারের অ্যাকাউন্টে ট্রান্সফার করা হয়েছে।`
        };
      }
      if (refCandidates.length > 0) {
        const { data: existingTrx } = await supabase
          .from('wallet_transactions')
          .select('id')
          .eq('user_id', order.user_id)
          .eq('reference_type', 'order_delivery')
          .in('reference_id', refCandidates)
          .limit(1)
          .maybeSingle();

        if (existingTrx?.id) {
          return {
            success: false,
            error: `অর্ডার #${order.order_number} এর প্রফিট ইতোমধ্যে রিসেলারের অ্যাকাউন্টে ট্রান্সফার করা হয়েছে।`
          };
        }
      }

      const profit = Math.max(
        0,
        profitAmount !== undefined
          ? Number(profitAmount)
          : Number(order.profit ?? order.reseller_profit) || 0
      );

      if (profit <= 0) {
        return { success: false, error: 'প্রফিট এমাউন্ট ০ বা তার কম হতে পারে না।' };
      }

      const title = `${order.customer_name || 'গ্রাহক'} - অর্ডারের প্রফিট যোগ (${profit} টাকা) [ম্যানেজার পয়েন্ট]`;
      const details = customNote 
        ? `${customNote} (অর্ডার #${order.order_number})`
        : `ম্যানেজার পয়েন্ট থেকে অর্ডার #${order.order_number} এর নিট প্রফিট সফলভাবে রিসেলারের ব্যালেন্স স্টেটমেন্টে যুক্ত করা হয়েছে।`;

      // 2. Create the real credit transaction in Supabase
      const trx = await walletLedgerService.createTransaction({
        userId: order.user_id,
        trxType: 'credit',
        amount: profit,
        title,
        details,
        referenceId: order.order_number || order.id,
        referenceType: 'order_delivery',
        status: 'completed'
      });

      // 3. Mark the order as settled in Supabase notes
      const existingNotes = String(order.notes || order.delivery_address || '');
      const cleaned = existingNotes.replace(/\[MANAGER_POINT:\s*[^\]]+\]/g, '').trim();
      const updatedNotes = `${cleaned} [MANAGER_POINT: settled - ৳${profit}]`.trim();

      const { error: statusErr } = await supabase
        .from('orders')
        .update({ 
          notes: updatedNotes,
          order_status: 'Delivered',
          delivery_status: 'Delivered'
        })
        .eq('id', order.id);

      if (statusErr && (statusErr.code === '42703' || statusErr.code === 'PGRST204' || (statusErr.message || '').toLowerCase().includes('notes'))) {
        await supabase
          .from('orders')
          .update({
            order_status: 'Delivered',
            delivery_status: 'Delivered'
          })
          .eq('id', order.id);
      }

      window.dispatchEvent(new Event('bexo_order_placed'));
      window.dispatchEvent(new Event('bexo_wallet_updated'));

      return { success: true, transaction: trx };
    } catch (err: any) {
      console.error('Error transferring profit to reseller:', err);
      return { success: false, error: err.message || 'প্রফিট ট্রান্সফার ব্যর্থ হয়েছে।' };
    }
  },

  /**
   * Directly payout / deduct money from reseller wallet (when paying via bKash/Nagad/Bank)
   */
  async payoutResellerFromWallet(payload: {
    userId: string;
    amount: number;
    payoutMethod: string;
    accountNumber: string;
    note?: string;
  }): Promise<{ success: boolean; transaction?: WalletTransaction; error?: string }> {
    const { userId, amount, payoutMethod, accountNumber, note } = payload;
    try {
      const currentBalance = await walletLedgerService.getUserBalance(userId);
      if (currentBalance < amount) {
        return {
          success: false,
          error: `রিসেলারের পর্যাপ্ত ব্যালেন্স নেই। বর্তমান ব্যালেন্স: ৳${currentBalance}`
        };
      }

      const title = `${payoutMethod} - প্রফিট পেমেন্ট পরিশোধ (${amount} টাকা)`;
      const details = note || `ম্যানেজার কর্তৃক ${payoutMethod} নম্বর ${accountNumber}-এ পেমেন্ট পরিশোধ ও ওয়ালেট থেকে কর্তন।`;

      const trx = await walletLedgerService.createTransaction({
        userId,
        trxType: 'debit',
        amount,
        title,
        details,
        referenceId: `MGR-PAY-${Date.now().toString().slice(-6)}`,
        referenceType: 'withdrawal',
        status: 'completed'
      });

      window.dispatchEvent(new Event('bexo_wallet_updated'));
      return { success: true, transaction: trx };
    } catch (err: any) {
      console.error('Error in payoutResellerFromWallet:', err);
      return { success: false, error: err.message || 'পেমেন্ট কর্তন ব্যর্থ হয়েছে।' };
    }
  },

  /**
   * Directly add money / profit from Manager Point to Reseller's Wallet & Balance Statement
   */
  async addBalanceToResellerWallet(payload: {
    userId: string;
    amount: number;
    reason: string;
    note?: string;
    orderNumber?: string;
  }): Promise<{ success: boolean; transaction?: WalletTransaction; error?: string }> {
    const { userId, amount, reason, note, orderNumber } = payload;
    if (!userId || amount <= 0) {
      return { success: false, error: 'সঠিক ইউজার এবং টাকার পরিমাণ নির্ধারণ করুন।' };
    }

    try {
      const cleanReason = reason || 'ম্যানেজার পয়েন্ট প্রফিট ক্রেডিট';
      const title = `${cleanReason} - ওয়ালেটে অ্যাড (${amount} টাকা) [ম্যানেজার পয়েন্ট]`;
      const details = note 
        ? `${note}${orderNumber ? ` (অর্ডার #${orderNumber})` : ''}`
        : `ম্যানেজার পয়েন্ট থেকে ৳${amount} টাকা সফলভাবে রিসেলারের ব্যালেন্স স্টেটমেন্টে ক্রেডিট করা হয়েছে।`;

      const trx = await walletLedgerService.createTransaction({
        userId,
        trxType: 'credit',
        amount,
        title,
        details,
        referenceId: orderNumber || `MGR-ADD-${Date.now().toString().slice(-6)}`,
        referenceType: 'order_delivery',
        status: 'completed'
      });

      window.dispatchEvent(new Event('bexo_wallet_updated'));
      return { success: true, transaction: trx };
    } catch (err: any) {
      console.error('Error adding balance to reseller wallet:', err);
      return { success: false, error: err.message || 'ব্যালেন্সে টাকা যোগ করা সম্ভব হয়নি।' };
    }
  },

  /**
   * Fetch paginated Manager data directly from Supabase (50 orders/page, scoped profiles & transactions)
   */
  async fetchManagerData(page = 1, pageSize = 50, cursor: string | null = null): Promise<{
    orders: ManagerOrderData[];
    resellers: ResellerProfitSummary[];
    hasMore: boolean;
    nextCursor?: string | null;
    stats: {
      totalProfitPool: number;
      pendingTransferProfit: number;
      settledProfit: number;
      totalDeliveredOrders: number;
      pendingOrdersCount: number;
      totalResellersCount: number;
    };
  }> {
    try {
      const safePage = Math.max(1, page);
      const safeSize = Math.min(100, Math.max(10, pageSize));
      const from = (safePage - 1) * safeSize;
      const to = from + safeSize;

      let decodedCursor: { created_at: string; id: string } | null = null;
      if (cursor) {
        try {
          const pad = cursor.length % 4 === 0 ? '' : '='.repeat(4 - (cursor.length % 4));
          const jsonStr = atob(cursor.replace(/-/g, '+').replace(/_/g, '/') + pad);
          const parsed = JSON.parse(jsonStr);
          if (parsed?.created_at && parsed?.id) {
            decodedCursor = { created_at: String(parsed.created_at), id: String(parsed.id) };
          }
        } catch {
          decodedCursor = null;
        }
      }

      // 1. Fetch only one page of orders (plus 1 row to detect hasMore)
      let ordersQuery = supabase
        .from('orders')
        .select('id, order_number, user_id, created_at, order_status, delivery_status, payment_status, customer_name, customer_phone, delivery_district, delivery_address, total_items, product_subtotal, wholesale_subtotal, delivery_charge, total_amount, reseller_profit, profit, advance_delivery_charge, notes, order_items(id, product_name, quantity, unit_price, selling_price, wholesale_price, profit)')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (decodedCursor) {
        const caVal = `"${decodedCursor.created_at.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        const idVal = `"${decodedCursor.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        ordersQuery = ordersQuery
          .or(`created_at.lt.${caVal},and(created_at.eq.${caVal},id.lt.${idVal})`)
          .limit(safeSize + 1);
      } else {
        ordersQuery = ordersQuery.range(from, to);
      }

      const { data: rawOrderRows } = await ordersQuery;

      const fetchedOrders = rawOrderRows || [];
      const hasMore = fetchedOrders.length > safeSize;
      const allOrders = hasMore ? fetchedOrders.slice(0, safeSize) : fetchedOrders;
      let nextCursor: string | null = null;
      if (hasMore && allOrders.length > 0) {
        const tail: any = allOrders[allOrders.length - 1];
        if (tail?.created_at && tail?.id) {
          nextCursor = btoa(JSON.stringify({ created_at: String(tail.created_at), id: String(tail.id) }))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
        }
      }

      // 2. Fetch profiles and transactions ONLY for user_ids referenced in this page
      const pageUserIds = Array.from(
        new Set(allOrders.map((o: any) => o.user_id).filter(Boolean).map(String))
      );

      let allProfiles: any[] = [];
      let allTrxs: WalletTransaction[] = [];

      if (pageUserIds.length > 0) {
        const [profilesRes, trxsRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, personal_name, business_name, mobile_number, whatsapp_number, email')
            .in('id', pageUserIds),
          supabase
            .from('wallet_transactions')
            .select('id, user_id, trx_type, amount, running_balance, reference_id, reference_type, created_at')
            .in('user_id', pageUserIds)
            .order('created_at', { ascending: false })
            .limit(Math.max(100, pageUserIds.length * 10)),
        ]);
        allProfiles = profilesRes.data || [];
        allTrxs = (trxsRes.data || []) as WalletTransaction[];
      }

      const profileMap: Record<string, any> = {};
      allProfiles.forEach((p) => {
        profileMap[p.id] = p;
      });

      // Filter delivered or manager-tagged orders
      const managerOrders: ManagerOrderData[] = [];
      let totalProfitPool = 0;
      let pendingTransferProfit = 0;
      let settledProfit = 0;
      let totalDeliveredOrders = 0;
      let pendingOrdersCount = 0;

      // Group by reseller for stats
      const resellerMap: Record<string, ResellerProfitSummary> = {};

      allProfiles.forEach((prof) => {
        resellerMap[prof.id] = {
          userId: prof.id,
          name: prof.personal_name || prof.business_name || prof.email || 'রিসেলার',
          businessName: prof.business_name || '',
          phone: prof.mobile_number || prof.whatsapp_number || '',
          email: prof.email || '',
          totalOrders: 0,
          deliveredOrders: 0,
          totalSales: 0,
          totalWholesale: 0,
          totalProfitEarned: 0,
          transferredProfit: 0,
          pendingProfit: 0,
          currentBalance: 0
        };
      });

      allOrders.forEach((o: any) => {
        const items = o.order_items || [];
        const isDelivered = 
          (o.order_status || '').toLowerCase() === 'delivered' || 
          (o.delivery_status || '').toLowerCase() === 'delivered';
        const isSent = managerService.isOrderSentToManager(o);

        const resellerProfit = Number(o.profit ?? o.reseller_profit) || 
          items.reduce((sum: number, it: any) => sum + (Number(it.profit) || 0), 0) || 0;
        const wholesale = Number(o.wholesale_subtotal) || 
          items.reduce((sum: number, it: any) => sum + ((Number(it.wholesale_price) || 0) * (Number(it.quantity) || 1)), 0) || 0;
        const productSubtotal = Number(o.product_subtotal) || 
          items.reduce((sum: number, it: any) => sum + ((Number(it.unit_price || it.selling_price) || 0) * (Number(it.quantity) || 1)), 0) || 0;

        const isSettled = managerService.isProfitSettled(o, allTrxs);

        if (isDelivered || isSent) {
          totalDeliveredOrders += 1;
          totalProfitPool += resellerProfit;

          if (isSettled) {
            settledProfit += resellerProfit;
          } else {
            pendingTransferProfit += resellerProfit;
            pendingOrdersCount += 1;
          }

          const itemsText = items.map((it: any) => `${it.product_name} (${it.quantity}টি)`).join(', ');

          managerOrders.push({
            id: o.id,
            order_number: o.order_number,
            user_id: o.user_id,
            created_at: o.created_at,
            order_status: o.order_status,
            delivery_status: o.delivery_status,
            payment_status: o.payment_status,
            customer_name: o.customer_name,
            customer_phone: o.customer_phone,
            delivery_district: o.delivery_district,
            delivery_address: o.delivery_address,
            total_items: Number(o.total_items) || items.length,
            product_subtotal: productSubtotal,
            wholesale_subtotal: wholesale,
            delivery_charge: Number(o.delivery_charge) || 0,
            total_amount: Number(o.total_amount) || (productSubtotal + (Number(o.delivery_charge) || 0)),
            reseller_profit: resellerProfit,
            advance_delivery_charge: Boolean(o.advance_delivery_charge),
            notes: o.notes,
            is_sent_to_manager: isSent,
            is_profit_transferred: isSettled,
            items_summary: itemsText,
            reseller_info: profileMap[o.user_id]
          });
        }

        // Reseller summary accumulator
        if (resellerMap[o.user_id]) {
          const r = resellerMap[o.user_id];
          r.totalOrders += 1;
          if (isDelivered) {
            r.deliveredOrders += 1;
            r.totalSales += productSubtotal;
            r.totalWholesale += wholesale;
            r.totalProfitEarned += resellerProfit;

            if (isSettled) {
              r.transferredProfit += resellerProfit;
            } else {
              r.pendingProfit += resellerProfit;
            }
          }
        }
      });

      // Calculate each reseller's live balance from allTrxs
      Object.keys(resellerMap).forEach((uid) => {
        const userTrxs = allTrxs.filter((t) => t.user_id === uid);
        if (userTrxs.length > 0) {
          // Sort desc by created_at
          userTrxs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
          resellerMap[uid].currentBalance = Number(userTrxs[0].running_balance) || 0;
        }
      });

      const resellersList = Object.values(resellerMap).sort((a, b) => b.totalProfitEarned - a.totalProfitEarned);

      return {
        orders: managerOrders,
        resellers: resellersList,
        hasMore,
        nextCursor,
        stats: {
          totalProfitPool,
          pendingTransferProfit,
          settledProfit,
          totalDeliveredOrders,
          pendingOrdersCount,
          totalResellersCount: allProfiles.length
        }
      };
    } catch (err) {
      console.error('Error fetching manager data:', err);
      return {
        orders: [],
        resellers: [],
        hasMore: false,
        nextCursor: null,
        stats: {
          totalProfitPool: 0,
          pendingTransferProfit: 0,
          settledProfit: 0,
          totalDeliveredOrders: 0,
          pendingOrdersCount: 0,
          totalResellersCount: 0
        }
      };
    }
  }
};
