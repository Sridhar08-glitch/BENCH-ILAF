// The sample shop of the store demo: product photos (public/landing/shop) and prices. The words are in lib/i18n/en/home.ts (home.store.*).
import { tk } from "@/lib/i18n";

export const SHOP_COVER = "/landing/shop/cover.jpg";
export const SHOP_HANDLE = "doha-gift-house";

export const PRODUCTS = [
  { id: "rose", img: "/landing/shop/rose.jpg", price: 180, name: tk("home.store.p1"), booking: false },
  { id: "oud", img: "/landing/shop/oud.jpg", price: 240, name: tk("home.store.p2"), booking: false },
  { id: "juice", img: "/landing/shop/juice.jpg", price: 60, name: tk("home.store.p3"), booking: false },
  { id: "dessert", img: "/landing/shop/dessert.jpg", price: 450, name: tk("home.store.p4"), booking: true },
] as const;
