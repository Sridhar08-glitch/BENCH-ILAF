"use client";

// The two things a card page can do besides showing: sell (the product buttons fill a basket kept in this browser tab,
// the bar at the bottom opens the checkout) and take bookings (the "Book a time" button opens the calendar). The server
// parts only draw the buttons; this client part listens for them.
import { useCallback, useEffect, useRef, useState } from "react";
import c from "./Commerce.module.css";
import { BookingDialog } from "./BookingDialog";
import { CartBar } from "./CartBar";
import { CheckoutDialog } from "./CheckoutDialog";
import { ProductDialog, type ProductChoice } from "@/components/commerce/ProductDialog";
import { ADD_TO_CART_EVENT, OPEN_PRODUCT_EVENT, productHash, type AddToCartDetail } from "@/components/card/sections/ProductBuy";
import { EMPTY_CART, MAX_LINES, addProduct, loadCart, saveCart, totals, type Cart } from "@/lib/commerce/cart";
import { basketFromSaved, basketToken } from "@/lib/commerce/shop";
import { MenuPage, type CardHours } from "./MenuPage";
import { publicCommerce, type PublicStore, type PublicTable, type PublicVenue } from "@/lib/api-commerce";
import { tableFromSearch } from "@/lib/commerce/venue";
import type { PublicProduct } from "@/lib/public-api";
import { useI18n } from "@/lib/i18n/client";
import type { EventSource } from "@/lib/types";

export function CommerceLayer({ code, source, name, whatsapp, preview, hours }: { code: string; source: EventSource | null; name: string; /** The seller's WhatsApp link, for sending the order as a message. */ whatsapp?: string | null; /** The owner's preview: the basket and the forms work, nothing is sent. */ preview?: boolean; /** The card's opening hours (its hours block), for "open now" and pickup times. */ hours?: CardHours | null }) {
  const { t } = useI18n();
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [ready, setReady] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [booking, setBooking] = useState(false);
  // The product whose popup is open, and the one-product order of "Buy now" (kept apart from the basket).
  const [viewing, setViewing] = useState<PublicProduct | null>(null);
  const [buyNow, setBuyNow] = useState<Cart | null>(null);
  const [note, setNote] = useState("");
  // The QR menu of a restaurant: a valid ?table=<code> in the address opens it (an unknown code, or a shop that is not a restaurant, leaves the card as it is).
  const [menu, setMenu] = useState<{ tableCode: string; table: PublicTable; venue: PublicVenue; store: PublicStore; products: PublicProduct[] } | null>(null);
  const [menuOpen, setMenuOpen] = useState(true);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const timer = useRef<number>(0);

  const say = useCallback((text: string) => {
    setNote(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNote(""), 2200);
  }, []);

  // The basket survives a reload of the page but not a closed tab.
  useEffect(() => {
    setCart(loadCart(code));
    setReady(true);
  }, [code]);
  useEffect(() => {
    if (ready) saveCart(code, cart);
  }, [cart, code, ready]);

  // A "back to my basket" link from the reminder e-mail (?basket=<signed token>): the server checks it, the lines are rebuilt from
  // the products of this page. A token that is wrong, old or from another card is ignored.
  useEffect(() => {
    if (!ready || preview) return;
    const token = basketToken(window.location.search);
    if (!token) return;
    let alive = true;
    const clean = () => {
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete("basket");
        window.history.replaceState(null, "", u.pathname + u.search + u.hash);
      } catch {
        /* an address that cannot change: harmless */
      }
    };
    void (async () => {
      try {
        const [saved, products] = await Promise.all([publicCommerce.savedBasket(code, token), publicCommerce.products(code)]);
        const r = basketFromSaved(saved.items, products);
        if (alive && r.cart.lines.length > 0) {
          setCart(r.cart);
          say(t("commerce.basketRestored"));
        }
      } catch {
        /* ignored */
      } finally {
        clean();
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, code, preview]);

  useEffect(() => {
    if (preview) return;
    const tableCode = tableFromSearch(window.location.search);
    if (!tableCode) return;
    let alive = true;
    void (async () => {
      try {
        const [table, shop] = await Promise.all([publicCommerce.table(code, tableCode), publicCommerce.menu(code)]);
        if (alive && shop.store.venue) setMenu({ tableCode, table, venue: shop.store.venue, store: shop.store, products: shop.products });
      } catch {
        /* an unknown table or a shop without restaurant mode: the normal card stays */
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, preview]);

  useEffect(() => {
    const onAdd = (e: Event) => {
      const detail = (e as CustomEvent<AddToCartDetail>).detail;
      if (!detail || detail.code !== code) return;
      const p = detail.product;
      const r = addProduct(cartRef.current, { id: p.id, title: p.title, price: p.price, currency: p.currency, image_url: p.image_url, kind: p.kind });
      if (r.problem === "currency") return say(t("commerce.errCurrency"));
      if (r.problem === "lines") return say(t("commerce.errLines", { n: MAX_LINES }));
      setCart(r.cart);
      say(t("commerce.added", { title: p.title }));
    };
    window.addEventListener(ADD_TO_CART_EVENT, onAdd);
    return () => window.removeEventListener(ADD_TO_CART_EVENT, onAdd);
  }, [code, say, t]);

  // The popup is a step in the browser's history, so Back closes it and a link ending in #product=<id> opens it.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<AddToCartDetail>).detail;
      if (!detail || detail.code !== code) return;
      setViewing(detail.product);
      try {
        if (window.location.hash !== productHash(detail.product.id)) window.history.pushState({ benchProduct: detail.product.id }, "", productHash(detail.product.id));
      } catch {
        /* an address that cannot change: the popup still works */
      }
    };
    const onPop = () => {
      if (!window.location.hash.startsWith("#product=")) setViewing(null);
    };
    window.addEventListener(OPEN_PRODUCT_EVENT, onOpen);
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onPop);
    return () => {
      window.removeEventListener(OPEN_PRODUCT_EVENT, onOpen);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onPop);
    };
  }, [code]);

  const closeProduct = useCallback(() => {
    setViewing(null);
    try {
      if ((window.history.state as { benchProduct?: string } | null)?.benchProduct) window.history.back();
      else if (window.location.hash.startsWith("#product=")) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {
      /* ignore */
    }
  }, []);

  function addChoice(ch: ProductChoice) {
    const p = ch.product;
    const r = addProduct(cartRef.current, { id: p.id, title: p.title, price: (ch.unitMinor / 100).toFixed(2), currency: p.currency, image_url: p.image_url, options: ch.options, max_qty: ch.max, kind: p.kind }, ch.qty);
    if (r.problem === "currency") return say(t("commerce.errCurrency"));
    if (r.problem === "lines") return say(t("commerce.errLines", { n: MAX_LINES }));
    setCart(r.cart);
    say(t("commerce.added", { title: p.title }));
    closeProduct();
  }

  function buyChoice(ch: ProductChoice) {
    const p = ch.product;
    const r = addProduct(EMPTY_CART, { id: p.id, title: p.title, price: (ch.unitMinor / 100).toFixed(2), currency: p.currency, image_url: p.image_url, options: ch.options, max_qty: ch.max, kind: p.kind }, ch.qty);
    setBuyNow(r.cart);
    closeProduct();
    setCheckout(true);
  }

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-book]");
      if (el && el.getAttribute("data-book") === code) {
        e.preventDefault();
        setBooking(true);
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [code]);

  const sum = totals(cart);
  return (
    <>
      {menu && menuOpen && <MenuPage code={code} name={name} tableCode={menu.tableCode} table={menu.table} venue={menu.venue} products={menu.products} hours={hours ?? null} onClose={() => setMenuOpen(false)} />}
      {menu && !menuOpen && <button type="button" className={c.menuBack} onClick={() => setMenuOpen(true)} data-menu-back>{t("commerce.mnOpenMenu")}</button>}
      {note && <div className={c.note} role="status"><span>{note}</span></div>}
      {viewing && <ProductDialog product={viewing} onClose={closeProduct} onAdd={addChoice} onBuyNow={buyChoice} />}
      {sum.count > 0 && !checkout && !viewing && <CartBar count={sum.count} minor={sum.minor} currency={sum.currency} onOpen={() => setCheckout(true)} />}
      {checkout && (
        <CheckoutDialog
          code={code}
          source={source}
          sellerName={name}
          whatsapp={whatsapp}
          cart={buyNow ?? cart}
          onCart={buyNow ? setBuyNow : setCart}
          onPlaced={() => (buyNow ? setBuyNow(null) : setCart(EMPTY_CART))}
          onClose={() => { setCheckout(false); setBuyNow(null); }}
          preview={preview}
          table={menu ? { code: menu.tableCode, info: menu.table } : null}
          hours={hours ?? null}
        />
      )}
      {booking && <BookingDialog code={code} source={source} hostName={name} onClose={() => setBooking(false)} preview={preview} />}
    </>
  );
}
