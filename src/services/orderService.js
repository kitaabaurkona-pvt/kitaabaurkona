import { loadSupabase } from '../clients/supabase';
import { isUuid, unwrap } from './request';

// Only book ids and quantities are sent. The database prices the order itself.
// payment: 'cod' (cash on delivery, confirmed at once) or 'online'.
export async function createOrder(items, shipping, payment = 'cod') {
  const supabase = await loadSupabase();
  const { data } = unwrap(
    await supabase.rpc('create_order', {
      items: items.map(({ bookId, quantity }) => ({ book_id: bookId, quantity })),
      shipping,
      payment,
    }),
  );
  return data;
}

// The store shows a customer only their own orders. The database also lets admin
// accounts read every order (for the admin panel), so the store asks for the signed-in
// customer's orders by name: an admin signed in on the store sees just their own.
async function signedInUserId(supabase) {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function listOrders() {
  const supabase = await loadSupabase();
  const userId = await signedInUserId(supabase);
  if (!userId) return [];
  const { data } = unwrap(
    await supabase
      .from('orders')
      .select('id, order_number, status, payment_method, item_count, subtotal, total, mrp_total, created_at, order_items(sku, title, image_url, quantity)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100),
  );
  return data ?? [];
}

export async function getOrder(id) {
  const supabase = await loadSupabase();
  if (!isUuid(id)) return null;
  const userId = await signedInUserId(supabase);
  if (!userId) return null;
  const { data } = unwrap(await supabase.from('orders').select('*, order_items(*)').eq('id', id).eq('user_id', userId).maybeSingle());
  return data;
}

export async function cancelOrder(id) {
  const supabase = await loadSupabase();
  unwrap(await supabase.rpc('cancel_order', { p_order: id }));
}

// The refund of the customer's own cancelled order: { amount, status, refunded_amount,
// cancelled_at, refunded_at }, or null when nothing was paid online. status is GoKwik's
// (requested, initiated, pending, successful, failed, auto_refund) or null.
export async function getMyRefund(id) {
  const supabase = await loadSupabase();
  if (!isUuid(id)) return null;
  const { data } = unwrap(await supabase.rpc('get_my_refund', { p_order: id }));
  return data ?? null;
}
