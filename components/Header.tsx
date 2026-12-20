"use client";

import Link from "next/link";
import {
  BookOpen,
  ClipboardList,
  Search,
  ShoppingCart,
   UserRound,
} from "lucide-react";

type HeaderProps = {
  search: string;
  setSearch: (value: string) => void;
  cartCount: number;
  onCart: () => void;
};

export default function Header({
  search,
  setSearch,
  cartCount,
  onCart,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-3 sm:gap-6 lg:gap-12 lg:px-8">
        <Link
          href="/"
          aria-label="MyKarya, halaman utama"
          className="flex shrink-0 items-center gap-2 text-2xl font-bold tracking-tight text-[#061436] sm:text-3xl"
        >
          <span className="rounded-xl bg-orange-500 p-2 text-white">
            <BookOpen size={25} aria-hidden="true" />
          </span>
          <span>
            My<span className="text-orange-500">Karya</span>
          </span>
        </Link>

        <div className="order-3 flex w-full min-w-0 items-center gap-2 border border-slate-200 bg-slate-50 rounded-full px-3 py-2.5 focus-within:border-orange-400 md:order-none md:w-auto md:flex-1">
          <Search
            size={18}
            aria-hidden="true"
            className="shrink-0 text-slate-400"
          />
          <input
            type="search"
            aria-label="Cari tajuk eBook atau kategori"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari tajuk eBook atau kategori..."
            className="min-w-0 w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-700"
          />
        </div>

        <nav
          aria-label="Pautan akaun dan pembelian"
          className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2"
        >

          <Link
            href="/akaun"
            aria-label="Akaun Saya"
            title="Akaun Saya"
            className="order-last inline-flex md:order-none items-center gap-1.5 rounded-xl p-2 text-sm font-semibold text-slate-700 hover:bg-orange-50 hover:text-orange-600"
          >
            <UserRound size={21} aria-hidden="true" />
            <span className="hidden lg:inline">Akaun Saya</span>
          </Link>

          <Link
            href="/pesanan"
            aria-label="Pesanan Saya"
            title="Pesanan Saya"
            className="hidden md:inline-flex items-center gap-1.5 rounded-xl p-2 text-sm font-semibold text-slate-700 hover:bg-orange-50 hover:text-orange-600"
          >
            <ClipboardList size={21} aria-hidden="true" />
            <span className="hidden lg:inline">Pesanan Saya</span>
          </Link>

          <button
            type="button"
            onClick={onCart}
            aria-label={`Buka troli, ${cartCount} item`}
            className="relative rounded-xl p-2 text-slate-700 hover:bg-orange-50 hover:text-orange-600"
          >
            <ShoppingCart size={23} aria-hidden="true" />
            <span className="absolute -right-1 -top-1 rounded-full bg-orange-600 px-1.5 text-[10px] font-bold text-white">
                {cartCount}
            </span>
          </button>
        </nav>
      </div>
    </header>
  );
}
