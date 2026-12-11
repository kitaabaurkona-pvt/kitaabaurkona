import { Link, Navigate, useParams } from 'react-router-dom';
import { getOrder } from '../services/orderService';
import { useAsync } from '../hooks/useAsync';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { formatOrderNumber, formatPrice, plural } from '../utils/format';
import BookCover from '../components/store/BookCover';
import { LoadError, StateBlock } from '../components/store/States';
import '../styles/order-confirmed.css';

// A book drops into a parcel, the flaps close, tape and a label go on, and the parcel
// travels down the road to a pin, where a check mark appears. About three seconds, once.
// The resting state of every part is the finished picture, so with reduced motion (no
// animation) the customer sees the packed parcel at the pin straight away.
function ParcelScene() {
  return (
    <svg className="oc-scene" viewBox="0 0 520 240" role="img" aria-label="Your book is packed in a parcel and on its way">
      <line className="oc-road" x1="24" y1="201" x2="496" y2="201" />

      <g className="oc-pin">
        <path d="M440 196c-8-14-18-26-18-38a18 18 0 1 1 36 0c0 12-10 24-18 38z" className="oc-pin-body" />
        <circle cx="440" cy="158" r="6.5" className="oc-pin-dot" />
      </g>

      <g className="oc-parcel">
        <g className="oc-hop">
          <g className="oc-speed" aria-hidden="true">
            <line x1="62" y1="150" x2="88" y2="150" />
            <line x1="50" y1="166" x2="88" y2="166" />
            <line x1="66" y1="182" x2="88" y2="182" />
          </g>

          <g className="oc-book">
            <rect x="134" y="140" width="52" height="58" rx="3" className="oc-book-cover" />
            <rect x="134" y="140" width="9" height="58" className="oc-book-spine" />
            <rect x="150" y="154" width="28" height="4" rx="2" className="oc-book-line" />
            <rect x="150" y="163" width="20" height="4" rx="2" className="oc-book-line" />
          </g>

          <g className="oc-box">
            <rect x="100" y="130" width="120" height="70" rx="4" className="oc-box-front" />
            <rect x="100" y="130" width="120" height="9" className="oc-box-shade" />
            <rect x="152" y="130" width="16" height="44" className="oc-tape" />
            <g className="oc-label">
              <rect x="180" y="164" width="30" height="24" rx="2" className="oc-label-card" />
              <rect x="184" y="170" width="18" height="3" rx="1.5" className="oc-label-line" />
              <rect x="184" y="176" width="22" height="3" rx="1.5" className="oc-label-line" />
              <rect x="184" y="182" width="12" height="3" rx="1.5" className="oc-label-line" />
            </g>
            <rect x="100" y="120" width="60" height="10" rx="2" className="oc-flap oc-flap-left" />
            <rect x="160" y="120" width="60" height="10" rx="2" className="oc-flap oc-flap-right" />
            <rect x="152" y="119" width="16" height="12" className="oc-tape oc-tape-top" />
          </g>
        </g>
      </g>

      <g className="oc-check">
        <circle cx="440" cy="84" r="24" className="oc-check-badge" />
        <path d="M429 84.5l7.5 7.5 15-15.5" className="oc-check-mark" />
      </g>
    </svg>
  );
}

// "Order confirmed": where checkout lands once an order is placed (cash on delivery or
// through GoKwik). Anything that is not a fresh, confirmed order goes to its order page.
function OrderConfirmed() {
  const { id } = useParams();
  const { data: order, loading, error, retry } = useAsync(() => getOrder(id), [id]);
  useDocumentTitle('Order confirmed');

  if (error) {
    return (
      <div className="container page">
        <LoadError onRetry={retry} what="your order" />
      </div>
    );
  }
  if (!loading && !order) {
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
  if (order && !['confirmed', 'paid'].includes(order.status)) return <Navigate to={`/orders/${order.id}`} replace />;

  const total = order ? Number(order.total ?? order.subtotal) : 0;
  const paidOnline = order ? Number(order.amount_paid ?? 0) : 0;
  const due = Math.max(total - paidOnline, 0);
  const items = order?.order_items ?? [];
  const count = order?.item_count ?? items.reduce((n, i) => n + i.quantity, 0);
  const them = count === 1 ? 'it arrives' : 'they arrive';

  return (
    <div className="container page oc-page">
      <ParcelScene />

      <div className="oc-copy" aria-live="polite">
        <h1 className="oc-title">Order confirmed</h1>
        {order && (
          <p className="oc-lead">
            {count === 1 ? 'Your book is' : 'Your books are'} being packed.{' '}
            {due > 0 ? `Pay ${formatPrice(due)} in cash when ${them}.` : `${formatPrice(paidOnline)} paid online.`}
          </p>
        )}
      </div>

      {order && (
        <section className="oc-summary" aria-label="Order summary">
          <dl className="oc-facts">
            <div>
              <dt>Order</dt>
              <dd className="tnum">{formatOrderNumber(order.order_number)}</dd>
            </div>
            <div>
              <dt>Delivering to</dt>
              <dd>
                {order.shipping_name}, {order.shipping_city} {order.shipping_pincode}
              </dd>
            </div>
            <div>
              <dt>{due > 0 ? 'Cash on delivery' : 'Paid online'}</dt>
              <dd className="tnum">{formatPrice(due > 0 ? due : paidOnline)}</dd>
            </div>
          </dl>
          <ul className="oc-books" aria-label={plural(count, 'book')}>
            {items.map((item) => (
              <li key={item.sku}>
                <span className="oc-book-thumb">
                  <BookCover src={item.image_url} title={item.title} />
                </span>
                <span className="oc-book-title">{item.title}</span>
                {item.quantity > 1 && <span className="oc-book-qty tnum">× {item.quantity}</span>}
              </li>
            ))}
          </ul>
          <div className="oc-actions">
            <Link to={`/orders/${order.id}`} className="btn btn-primary">
              View order
            </Link>
            <Link to="/books" className="btn btn-outline">
              Continue shopping
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default OrderConfirmed;
