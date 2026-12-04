import { useEffect, useRef, useState } from 'react';
import { CaretRight, NotePencil } from '@phosphor-icons/react';
import { shipByOf } from '../../services/adminService';
import { CARRIER_NAMES, carrierOf, trackingUrl } from '../../services/shippingService';
import { formatCount, formatOrderNumber } from '../../utils/format';
import { LIVE_ORIGIN } from '../../utils/release';

const dateTime = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const pad2 = (n) => String(n).padStart(2, '0');
const forwardOf = (order) => (order.shipments ?? []).find((s) => s.kind === 'forward' && s.status !== 'cancelled') ?? null;

// Single-book orders by their book: one record per SKU with how many orders and copies,
// most orders first (as ShopDeck lists them).
function skuGroupsOf(orders) {
  const groups = new Map();
  for (const order of orders) {
    const item = order.order_items[0];
    if (!item) continue;
    const group = groups.get(item.sku) ?? { sku: item.sku, item, orders: [], quantity: 0 };
    group.orders.push(order);
    group.quantity += item.quantity;
    groups.set(item.sku, group);
  }
  return [...groups.values()].sort((a, b) => b.orders.length - a.orders.length || b.quantity - a.quantity || a.item.title.localeCompare(b.item.title));
}

// A checkbox that can show "some of these" (a dash), like ShopDeck's.
function PickBox({ checked, mixed = false, label, onChange }) {
  const box = useRef(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = mixed && !checked;
  }, [mixed, checked]);
  return (
    <label className="pick">
      <input ref={box} type="checkbox" checked={checked} onChange={onChange} />
      <span className="visually-hidden">{label}</span>
    </label>
  );
}

// ShopDeck's Group By SKU ID: the books on the left (Records), the orders of the chosen
// book on the right. Ticking a book ticks all its orders.
function SkuGroups({ orders, now, selectable, picked, setPicked, productCodes, canCancel, onOpen, onNotes, onCancel }) {
  const groups = skuGroupsOf(orders);
  const [active, setActive] = useState(null);
  const current = groups.find((g) => g.sku === active) ?? groups[0] ?? null;
  const list = useRef(null);

  // A new book's orders start at the top of their list.
  useEffect(() => {
    list.current?.scrollTo?.({ top: 0 });
  }, [current?.sku]);

  const pickableOf = (os) => os.filter(selectable);
  const state = (os) => {
    const ok = pickableOf(os);
    const n = ok.filter((o) => picked.has(o.id)).length;
    return { ok, all: ok.length > 0 && n === ok.length, some: n > 0 };
  };
  const toggle = (os) => {
    const { ok, all } = state(os);
    setPicked((was) => {
      const next = new Set(was);
      for (const o of ok) {
        if (all) next.delete(o.id);
        else next.add(o.id);
      }
      return next;
    });
  };
  const everyone = state(orders);
  const shown = current ? state(current.orders) : null;

  return (
    <div className="ap-sku-view">
      <section className="ap-sku-col" aria-label="Books">
        <div className="ap-sku-head">
          {everyone.ok.length > 0 && <PickBox checked={everyone.all} mixed={everyone.some} label="Select every order of every book" onChange={() => toggle(orders)} />}
          <span>
            Records <span className="ap-count">{formatCount(groups.length)}</span>
          </span>
        </div>
        <div className="ap-sku-scroll">
          {groups.map((group) => {
            const s = state(group.orders);
            const on = group.sku === current?.sku;
            const code = group.item.book_id && productCodes[group.item.book_id];
            return (
              <div
                key={group.sku}
                className="ap-sku-card"
                data-active={on || undefined}
                onClick={(e) => {
                  if (!e.target.closest('input, a, label')) setActive(group.sku);
                }}
              >
                <div className="ap-sku-pick">
                  {s.ok.length > 0 && <PickBox checked={s.all} mixed={s.some} label={`Select every order of SKU ${group.sku}`} onChange={() => toggle(group.orders)} />}
                </div>
                {group.item.image_url ? <img className="ap-thumb" src={group.item.image_url} alt="" width="44" height="60" loading="lazy" /> : <span className="ap-thumb ap-thumb-empty" aria-hidden="true" />}
                <div className="ap-sku-info">
                  <span className="ap-book-name ap-clamp ap-clamp-1" title={group.item.title}>
                    {group.item.title}
                  </span>
                  <span className="ap-book-sku">SKU ID: {group.sku}</span>
                  {code && <span className="ap-book-sku">Product ID: {code}</span>}
                </div>
                <div className="ap-sku-nums">
                  <span>
                    Orders: <span className="ap-qty">{pad2(group.orders.length)}</span>
                  </span>
                  <span>
                    Quantity: <span className="ap-qty">{pad2(group.quantity)}</span>
                  </span>
                  {group.item.book_id && (
                    <a className="ap-text-link" href={`${LIVE_ORIGIN}/books/${group.item.book_id}`} target="_blank" rel="noopener noreferrer">
                      Product Link
                    </a>
                  )}
                </div>
                <button type="button" className="ap-icon-button ap-sku-open" aria-pressed={on} aria-label={`Show the orders of SKU ${group.sku}`} onClick={() => setActive(group.sku)}>
                  <CaretRight size={16} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="ap-sku-col" aria-label={current ? `Orders of SKU ${current.sku}` : 'Orders'}>
        <div className="ap-sku-head">
          {shown?.ok.length > 0 && <PickBox checked={shown.all} mixed={shown.some} label={`Select every order of SKU ${current.sku}`} onChange={() => toggle(current.orders)} />}
          <span>
            Orders <span className="ap-count">{formatCount(current?.orders.length ?? 0)}</span>
          </span>
        </div>
        <div className="ap-sku-scroll" ref={list}>
          {current?.orders.map((order) => {
            const parcel = forwardOf(order);
            const late = shipByOf(order.created_at).getTime() < now;
            const ok = selectable(order);
            return (
              <div key={order.id} className="ap-sku-order" data-picked={picked.has(order.id) || undefined}>
                <div className="ap-sku-pick">
                  {ok && (
                    <PickBox
                      checked={picked.has(order.id)}
                      label={`Select ${formatOrderNumber(order.order_number)}`}
                      onChange={() =>
                        setPicked((was) => {
                          const next = new Set(was);
                          if (next.has(order.id)) next.delete(order.id);
                          else next.add(order.id);
                          return next;
                        })
                      }
                    />
                  )}
                </div>
                <div className="ap-sku-order-main">
                  <span className="ap-badge ap-badge-caps" data-tone={late ? 'danger' : 'ok'}>
                    {late ? 'Delayed' : 'On time'}
                  </span>
                  <span className="ap-cell-meta">Order ID:</span>
                  <button type="button" className="ap-order-link" onClick={() => onOpen(order.id)}>
                    {formatOrderNumber(order.order_number)}
                  </button>
                  <span className="ap-cell-meta tnum">{dateTime.format(new Date(order.created_at)).replace(',', '')}</span>
                </div>
                <div className="ap-sku-order-ship">
                  <span className="ap-cell-meta tnum">Customer : {order.shipping_phone}</span>
                  {parcel?.awb_number ? (
                    <span className="ap-cell-meta">
                      AWB :{' '}
                      <a className="ap-text-link tnum" href={trackingUrl(parcel)} target="_blank" rel="noopener noreferrer">
                        {parcel.awb_number}
                      </a>
                    </span>
                  ) : (
                    <span className="ap-cell-meta">AWB : Not booked</span>
                  )}
                  {parcel && <span className="ap-cell-meta">{parcel.courier_name ?? CARRIER_NAMES[carrierOf(parcel)]}</span>}
                </div>
                <div className="ap-row-actions ap-row-actions-stack">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => onNotes(order)}>
                    <NotePencil size={16} aria-hidden="true" />
                    Notes
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpen(order.id)}>
                    Details
                  </button>
                  {canCancel(order) && (
                    <button type="button" className="ap-cancel-link" onClick={() => onCancel(order)}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default SkuGroups;
