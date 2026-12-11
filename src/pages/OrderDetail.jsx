import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { cancelOrder, getMyRefund, getOrder } from '../services/orderService';
import { useAsync } from '../hooks/useAsync';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { formatDate, formatOrderNumber, formatPrice } from '../utils/format';
import { CONTACT } from '../utils/storeInfo';
import { useToast } from '../hooks/useToast';
import BookCover from '../components/store/BookCover';
import CartSummary from '../components/store/CartSummary';
import OrderStatus from '../components/store/OrderStatus';
import { LoadError, StateBlock } from '../components/store/States';
import { LinesSkeleton } from '../components/store/Skeletons';
import ShipmentCard from '../components/store/ShipmentCard';
import ReturnPanel from '../components/store/ReturnPanel';

function CancelOrder({ orderId, refundAmount, onCancelled }) {
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setFailed(false);
    try {
      await cancelOrder(orderId);
      onCancelled();
    } catch {
      setFailed(true);
      setConfirming(false);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  return (
    <div className="stack-sm">
      {!confirming ? (
        <button type="button" className="btn btn-danger btn-block" onClick={() => setConfirming(true)}>
          Cancel order
        </button>
      ) : (
        <div className="stack-sm" role="group" aria-label="Confirm cancellation">
          <p className="notice">
            {refundAmount > 0
              ? `Cancel this order? ${formatPrice(refundAmount)} paid online will be refunded to the account you paid from. This can't be undone.`
              : "Cancel this order? This can't be undone."}
          </p>
          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-danger"
              aria-busy={working}
              aria-disabled={working || undefined}
              onClick={confirm}
            >
              {working && <span className="spinner" aria-hidden="true" />}
              {working ? 'Cancelling…' : 'Yes, cancel order'}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>
              Keep order
            </button>
          </div>
        </div>
      )}
      {failed && (
        <p className="notice" data-tone="error" role="alert">
          This order could not be cancelled. Refresh the page to see its current status.
        </p>
      )}
    </div>
  );
}

// Where the refund of a cancelled, prepaid order is. GoKwik reports each step; until it
// does (or if the status cannot be read) the refund shows as initiated.
const REFUND_TITLES = {
  pending: 'Refund in progress',
  successful: 'Refunded',
  failed: 'Refund delayed',
};
const REFUND_STEPS = { pending: 'With your bank', successful: 'Refunded', failed: 'Delayed' };

function RefundStatus({ orderId, paid }) {
  const { data, loading } = useAsync(() => getMyRefund(orderId).catch(() => null), [orderId]);
  if (loading && data === undefined) return null;
  const amount = Number(data?.amount ?? paid);
  const status = data?.status ?? null;
  const done = status === 'successful';
  const shown = done && Number(data?.refunded_amount) > 0 ? Number(data.refunded_amount) : amount;
  return (
    <div className="payment-option refund-status" data-state={status ?? 'requested'}>
      <p className="payment-option-title">{REFUND_TITLES[status] ?? 'Refund initiated'}</p>
      {done ? (
        <p>
          {formatPrice(shown)} was refunded to the account you paid from{data?.refunded_at ? ` on ${formatDate(data.refunded_at)}` : ''}.
        </p>
      ) : status === 'failed' ? (
        <p>
          Your refund of {formatPrice(amount)} could not be completed yet. We are looking into it. For help, call{' '}
          <a href={CONTACT.phoneHref}>{CONTACT.phone}</a> or write to <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>.
        </p>
      ) : (
        <p>{formatPrice(amount)} will go back to the account you paid from, usually within 5 to 7 working days.</p>
      )}
      <dl className="refund-facts">
        <div>
          <dt>Amount</dt>
          <dd>{formatPrice(shown)}</dd>
        </div>
        {data?.cancelled_at && (
          <div>
            <dt>Cancelled on</dt>
            <dd>{formatDate(data.cancelled_at)}</dd>
          </div>
        )}
        <div>
          <dt>Refund status</dt>
          <dd>{REFUND_STEPS[status] ?? 'Initiated'}</dd>
        </div>
      </dl>
    </div>
  );
}

function OrderDetail() {
  const { id } = useParams();
  const { data: order, loading, error, retry } = useAsync(() => getOrder(id), [id]);
  const { show } = useToast();
  const [cancelledNow, setCancelledNow] = useState(false);
  useDocumentTitle(order ? formatOrderNumber(order.order_number) : 'Order');

  if (loading && !order) {
    return (
      <div className="container page">
        <LinesSkeleton count={2} label="Loading order…" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="container page">
        <LoadError onRetry={retry} what="this order" />
      </div>
    );
  }
  if (!order) {
    return (
      <div className="container page">
        <StateBlock title="This order could not be found.">
          <Link to="/orders" className="btn btn-dark">
            View your orders
          </Link>
        </StateBlock>
      </div>
    );
  }

  // Orders placed through GoKwik can carry a discount, a charge and money paid online.
  const total = Number(order.total ?? order.subtotal);
  const paidOnline = Number(order.amount_paid ?? 0);
  const totals = {
    count: order.item_count,
    subtotal: Number(order.subtotal),
    mrp: Number(order.mrp_total),
    offer: Number(order.discount_total ?? 0),
    charges: Number(order.other_charges ?? 0),
    total,
  };
  const pending = order.status === 'pending_payment';
  const cod = order.payment_method === 'cod';
  // The database refuses once the parcel has left with the courier. A prepaid order
  // cancelled here is refunded through GoKwik automatically.
  const cancellable = pending || order.status === 'confirmed' || order.status === 'paid';
  const showParcel = ['confirmed', 'paid', 'shipped', 'delivered'].includes(order.status);

  return (
    <div className="container page">
      <nav aria-label="Breadcrumb">
        <ol className="breadcrumb">
          <li>
            <Link to="/orders">Orders</Link>
          </li>
          <li aria-current="page">{formatOrderNumber(order.order_number)}</li>
        </ol>
      </nav>
      <div className="page-head">
        <div>
          <h1 className="page-title">{formatOrderNumber(order.order_number)}</h1>
          <p className="page-meta">Placed {formatDate(order.created_at)}</p>
        </div>
        <OrderStatus status={order.status} />
      </div>


      {cancelledNow && order.status === 'cancelled' && (
        <p className="notice notice-gap" data-tone="ok" role="status">
          {paidOnline > 0
            ? `Order cancelled. Your refund of ${formatPrice(paidOnline)} has been initiated and will reach the account you paid from, usually within 5 to 7 working days.`
            : 'Order cancelled.'}
        </p>
      )}

      <div className="two-col">
        <div className="stack">
          <ul className="line-list">
            {order.order_items.map((item) => (
              <li key={item.sku} className="line">
                <div className="line-inner">
                  <div className="line-cover">
                    <BookCover src={item.image_url} title={item.title} />
                  </div>
                  <div className="line-body">
                    <h2 className="line-title">
                      {item.book_id ? <Link to={`/books/${item.book_id}`}>{item.title}</Link> : item.title}
                    </h2>
                    <div className="order-total-row">
                      <span className="page-meta">
                        {formatPrice(item.unit_price)} × {item.quantity}
                      </span>
                      <span className="line-total">{formatPrice(Number(item.unit_price) * item.quantity)}</span>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <section className="panel" aria-labelledby="address-heading">
            <h2 id="address-heading" className="panel-title">
              Delivery address
            </h2>
            <address className="address">
              {order.shipping_name}
              <br />
              {order.shipping_address}
              <br />
              {order.shipping_city}, {order.shipping_state} {order.shipping_pincode}
              <br />
              Mobile {order.shipping_phone}
            </address>
          </section>

          {showParcel && <ShipmentCard orderId={order.id} placedAt={order.created_at} onMoved={retry} />}

          {order.status === 'delivered' && <ReturnPanel order={order} />}
        </div>

        <aside className="stack-sm">
          <CartSummary totals={totals} title="Payment summary">
            {pending && (
              <div className="payment-placeholder">
                <p>Online payment is not connected yet.</p>
                <p>This order is waiting for payment.</p>
              </div>
            )}
            {cod && order.status !== 'cancelled' && (
              <div className="payment-option">
                <p className="payment-option-title">Cash on delivery</p>
                <p>
                  {order.status === 'delivered' ? 'Paid in cash on delivery.' : `Pay ${formatPrice(total - paidOnline)} in cash when your order arrives.`}
                </p>
                {paidOnline > 0 && <p>{formatPrice(paidOnline)} paid online.</p>}
              </div>
            )}
            {!cod && paidOnline > 0 && order.status !== 'cancelled' && (
              <div className="payment-option">
                <p className="payment-option-title">Paid online</p>
                <p>{formatPrice(paidOnline)} received.</p>
              </div>
            )}
            {order.status === 'cancelled' && paidOnline > 0 && <RefundStatus orderId={order.id} paid={paidOnline} />}
            {cancellable && (
              <CancelOrder
                orderId={order.id}
                refundAmount={paidOnline}
                onCancelled={() => {
                  show({
                    message:
                      paidOnline > 0
                        ? `Order ${formatOrderNumber(order.order_number)} cancelled. Refund of ${formatPrice(paidOnline)} initiated.`
                        : `Order ${formatOrderNumber(order.order_number)} cancelled`,
                  });
                  setCancelledNow(true);
                  retry();
                }}
              />
            )}
          </CartSummary>
          <Link to="/orders" className="btn btn-outline btn-block">
            All orders
          </Link>
        </aside>
      </div>
    </div>
  );
}

export default OrderDetail;
