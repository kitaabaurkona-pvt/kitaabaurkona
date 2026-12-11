import { loadSupabase } from '../clients/supabase';
import { unwrap } from './request';
import { INDIAN_STATES, normalizeShipping } from '../utils/storeForm';

const COLUMNS = 'email, full_name, phone, gender, address, city, state, pincode';
// The columns a customer may change on their own row (see supabase/schema.sql).
const EDITABLE = ['full_name', 'phone', 'gender', 'address', 'city', 'state', 'pincode'];

export async function getProfile(userId) {
  const supabase = await loadSupabase();
  const { data } = unwrap(await supabase.from('users').select(COLUMNS).eq('id', userId).maybeSingle());
  return data;
}

// Saves only the fields given (null clears one). The database refuses any other column.
export async function updateProfile(userId, values) {
  const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) => EDITABLE.includes(key) && value !== undefined));
  const supabase = await loadSupabase();
  const { data } = unwrap(await supabase.from('users').update(changes).eq('id', userId).select(COLUMNS).single());
  return data;
}


// The address an order went to becomes the customer's saved delivery details, so their
// next checkout starts from it: the site's own checkout form, or GoKwik's form for a
// GoKwik order. Only fields that pass the same checks as checkout are saved; the state
// is kept only when it is one of the states checkout offers. Best effort: never throws.
export async function saveDeliveryDetails(userId, shipping) {
  try {
    const s = normalizeShipping(shipping ?? {});
    const state = INDIAN_STATES.find((name) => name.toLowerCase() === s.state.toLowerCase());
    const values = {
      full_name: s.name.length >= 2 && s.name.length <= 80 ? s.name : undefined,
      phone: /^[6-9][0-9]{9}$/.test(s.phone) ? s.phone : undefined,
      address: s.address.length >= 5 && s.address.length <= 300 ? s.address : undefined,
      city: s.city.length >= 2 && s.city.length <= 60 ? s.city : undefined,
      state,
      pincode: /^[1-9][0-9]{5}$/.test(s.pincode) ? s.pincode : undefined,
    };
    if (!userId || Object.values(values).every((v) => v === undefined)) return null;
    return await updateProfile(userId, values);
  } catch {
    return null;
  }
}
