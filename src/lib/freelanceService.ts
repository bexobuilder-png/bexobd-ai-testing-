import { supabase } from './supabase';
import { extractConfirmedDeletedIdsFromRpc, syncChangedProductIds } from './productEventSyncClient';

export interface FreelanceService {
  id: string;
  title: string;
  description: string;
  image_url: string;
  price: number;
  price_type: string; // e.g., "Per Dollar", "PER 1K", or ""
  author_name: string; 
  author_level: string;
  created_at: string;
}

export interface FreelanceOrder {
  id: string;
  user_id: string;
  user_name: string;
  whatsapp_number: string;
  service_id: string;
  service_title: string;
  payment_method: string;
  sender_number: string;
  trx_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export async function getFreelanceServices(): Promise<FreelanceService[]> {
  const { data, error } = await supabase
    .from('products')
    .select('id, name, description, image_url, regular_price, gallery, unit, stock_status, created_at')
    .eq('slug', 'freelance_service')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    throw new Error('সার্ভিস লোড করতে সমস্যা হয়েছে।');
  }

  return (data || []).map(item => ({
    id: item.id,
    title: item.name,
    description: item.description || '',
    image_url: item.image_url || '',
    price: item.regular_price,
    price_type: (item.gallery && item.gallery.length > 0) ? item.gallery[0] : '',
    author_name: item.unit || '',
    author_level: item.stock_status || '',
    created_at: item.created_at
  }));
}

export async function addFreelanceService(service: Omit<FreelanceService, 'id' | 'created_at'>): Promise<void> {
  const { error } = await supabase
    .from('products')
    .insert({
      name: service.title,
      slug: 'freelance_service',
      description: service.description,
      image_url: service.image_url,
      reseller_price: service.price,
      regular_price: service.price,
      gallery: [service.price_type],
      unit: service.author_name,
      stock_status: service.author_level,
      is_active: true,
      category_id: null
    });

  if (error) {
    console.error(error);
    throw new Error('সার্ভিস যুক্ত করতে সমস্যা হয়েছে।');
  }
}

export async function deleteFreelanceService(id: string): Promise<void> {
  const { data: rpcRes, error } = await supabase.rpc('delete_products_with_tombstone', {
    p_product_ids: [id],
    p_reason: 'admin_freelance_delete',
  });
  if (error) {
    throw new Error('সার্ভিস মুছতে সমস্যা হয়েছে।');
  }
  const confirmed = extractConfirmedDeletedIdsFromRpc(rpcRes, [id]);
  if (!confirmed.ok) {
    throw new Error(confirmed.error || 'সার্ভিস মুছতে সমস্যা হয়েছে।');
  }
  await syncChangedProductIds('delete', confirmed.deletedIds);
}

export async function submitFreelanceOrder(
  whatsapp: string,
  service: FreelanceService,
  paymentMethod: string,
  senderNumber: string,
  trxId: string
): Promise<void> {
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Please login first');

  const { data: profile } = await supabase
    .from('profiles')
    .select('personal_name, mobile_number, email')
    .eq('id', authData.user.id)
    .maybeSingle();

  const storedPaymentMethod = `FREELANCE|${paymentMethod}|${service.id}|${service.title}`;
  const requestId = `fl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const { error } = await supabase.from('premium_video_requests').insert({
    id: requestId,
    user_id: authData.user.id,
    user_name: (profile as any)?.personal_name || 'Unknown',
    user_email: (profile as any)?.email || '', 
    user_phone: whatsapp || (profile as any)?.mobile_number || '', // Using user_phone for whatsapp number
    payment_method: storedPaymentMethod,
    payment_number: 'N/A',
    sender_number: senderNumber,
    trx_id: trxId,
    amount: service.price,
    status: 'pending',
    created_at: new Date().toISOString()
  });

  if (error) {
    console.error(error);
    throw new Error('অর্ডার সাবমিট করতে সমস্যা হয়েছে।');
  }
}

export async function getFreelanceOrders(): Promise<FreelanceOrder[]> {
  const { data, error } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_name, user_phone, payment_method, sender_number, trx_id, amount, status, created_at')
    .like('payment_method', 'FREELANCE|%')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw new Error('অর্ডার লোড করতে সমস্যা হয়েছে।');

  return (data || []).map(item => {
    const parts = item.payment_method.split('|');
    return {
      id: item.id,
      user_id: item.user_id,
      user_name: item.user_name,
      whatsapp_number: item.user_phone,
      service_id: parts[2] || '',
      service_title: parts[3] || '',
      payment_method: parts[1] || '',
      sender_number: item.sender_number,
      trx_id: item.trx_id,
      amount: item.amount,
      status: item.status,
      created_at: item.created_at
    };
  });
}

export async function updateFreelanceOrderStatus(id: string, status: 'approved' | 'rejected'): Promise<void> {
  const { error } = await supabase
    .from('premium_video_requests')
    .update({ status })
    .eq('id', id);

  if (error) throw new Error('অর্ডার আপডেট করতে সমস্যা হয়েছে।');
}
