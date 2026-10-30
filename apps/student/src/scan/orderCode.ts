// Turns what the camera read (or what the user typed) into an order id, and an order id into
// the route of the pay screen. Pure: no React Native, so Vitest tests it in Node.
//
// The till's QR code holds exactly `zahln://pay?order=<orderId>`, e.g.
// `zahln://pay?order=ord_a9b64eefc8baa1c5`. A user who types the code types the id itself.

// `zahln://pay?…`, any letter case (a URL's scheme and host are case-insensitive by the URL
// rules). An optional `/` after `pay` and an optional `#…` at the end are allowed. Group 1 is the
// query string. Parsed by hand, not with `new URL()`: React Native's URL support is incomplete
// (`searchParams.get` throws "not implemented" on some versions), and this one shape is enough.
const PAY_LINK = /^zahln:\/\/pay\/?\?([^#]*)(#.*)?$/i;

// The ids we have seen are `ord_` + 16 hex characters. We check the prefix (so a payment id or
// some other QR code is rejected at once) but accept any URL-safe characters after it: the
// server decides whether the order exists, and a stricter rule here would break the day the
// server changes its id format. Letters, digits, `_` and `-` only, so the id can go into a link
// without escaping and can never smuggle in `?`, `&`, `/` or spaces.
const ORDER_ID = /^ord_[A-Za-z0-9_-]{1,60}$/;

/**
 * The order id in a scanned or typed code, or null if it is not a Mensa order code.
 * Accepts the full payload (`zahln://pay?order=ord_…`, extra query parameters ignored) or the
 * bare id (`ord_…`). Whitespace around the input is ignored.
 */
export function parseOrderCode(input: string): string | null {
  const text = input.trim();
  const link = PAY_LINK.exec(text);
  const candidate = link ? readOrderParam(link[1] ?? '') : text;
  return candidate !== null && ORDER_ID.test(candidate) ? candidate : null;
}

/** The value of the first `order=` in a query string like `a=1&order=ord_x`, or null. */
function readOrderParam(query: string): string | null {
  for (const pair of query.split('&')) {
    const [name, value] = pair.split('=', 2);
    if (name === 'order') return decodeOrNull(value ?? '');
  }
  return null;
}

/** `%5F` → `_`. A broken escape (`%zz`) makes decodeURIComponent throw; that is "not a code". */
function decodeOrNull(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * The route of the pay screen for an order. The scanner, the typed form and (later) the
 * history all build it here, so the route can change in one place. Expo Router maps the deep
 * link `zahln://pay?order=X` to this same route.
 */
export function buildPayHref(orderId: string): `/pay?order=${string}` {
  // The id is already URL-safe (see ORDER_ID); encoding anyway costs nothing and keeps this
  // function safe if someone calls it with an unchecked string.
  return `/pay?order=${encodeURIComponent(orderId)}`;
}
