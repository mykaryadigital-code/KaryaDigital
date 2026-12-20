"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Download,
  Menu,
  House,
  LayoutGrid,
  GraduationCap,
  Feather,
  ClipboardList,
  UserRound,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import Header from "@/components/Header";
import BookCard from "@/components/BookCard";
import { rm } from "@/data/books";

type Ebook = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  price: number;
  cover_path: string | null;
};

function CategoryIcon({ name }: { name: string }) {
  const Icon = name === "Semua" ? LayoutGrid
    : name === "Pendidikan" ? GraduationCap
    : name === "Novel & Fiksyen" ? Feather : BookOpen;
  return <Icon size={16} aria-hidden="true" />;
}

export default function Home() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Semua");
  const [cart, setCart] = useState<(number | string)[]>([]);
  const [showCart, setShowCart] = useState(false);
  const [menu, setMenu] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState("");
  const [checkoutOrderId, setCheckoutOrderId] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [approvedEbooks, setApprovedEbooks] = useState<Ebook[]>([]);

  const categories = useMemo(
    () => [
      "Semua",
      ...Array.from(
        new Set(approvedEbooks.map((ebook) => ebook.category))
      ).filter((name) => name && name !== "Semua"),
    ],
    [approvedEbooks]
  );

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function loadApprovedEbooks() {
      const { data, error } = await supabase
        .from("ebooks")
        .select("id, title, description, category, price, cover_path")
        .eq("status", "approved")
        .order("created_at", { ascending: false });

      if (!active) return;

      if (error) {
        console.error("Gagal mengambil eBook:", error.message);
        return;
      }

      setApprovedEbooks(data ?? []);
    }

    void loadApprovedEbooks();

    return () => {
      active = false;
    };
  }, []);

  const marketplaceBooks = useMemo(
    () =>
      approvedEbooks.map((ebook) => ({
        id: ebook.id,
        title: ebook.title,
        author: "",
        category: ebook.category,
        price: Number(ebook.price),
        rating: 0,
        color: "#163d54",
        accent: "#ffffff",
        coverUrl: ebook.cover_path
          ? createClient()
              .storage.from("ebook-covers")
              .getPublicUrl(ebook.cover_path).data.publicUrl
          : undefined,
      })),
    [approvedEbooks]
  );

  const featuredBook = marketplaceBooks.find(
    (book) => Number.isFinite(book.price) && book.price >= 5
  );

  const filtered = useMemo(
    () =>
      marketplaceBooks.filter(
        (book) =>
          (category === "Semua" || book.category === category) &&
          `${book.title} ${book.category}`
            .toLowerCase()
            .includes(search.toLowerCase())
      ),
    [marketplaceBooks, search, category]
  );

  const cartBooks = marketplaceBooks.filter((book) =>
    cart.includes(book.id)
  );

  const cartTotal = cartBooks.reduce(
    (total, book) => total + book.price,
    0
  );

  function toggleCart(id: number | string) {
    if (checkoutLoading || checkoutOrderId) return;

    setCheckoutMessage("");
    setNeedsLogin(false);
    setCart((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  }

  function scrollToCatalog() {
    document
      .getElementById("katalog")
      ?.scrollIntoView({ behavior: "smooth" });
  }

  async function handleCheckout() {
    if (checkoutLoading || cart.length === 0 || checkoutOrderId) {
      return;
    }

    setCheckoutLoading(true);
    setCheckoutMessage("");
    setNeedsLogin(false);

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ebookIds: cart }),
      });

      const result: {
        error?: string;
        orderId?: string;
        message?: string;
      } = await response.json();

      if (!response.ok) {
        setNeedsLogin(response.status === 401);
        setCheckoutMessage(
          response.status === 401
            ? "Sila log masuk dahulu sebelum membuat pesanan."
            : result.error || "Pesanan gagal dibuat. Sila cuba lagi."
        );
        return;
      }

      if (!result.orderId) {
        setCheckoutMessage(
          "ID pesanan tidak diterima. Semak Pesanan Saya sebelum mencuba lagi."
        );
        return;
      }

      setCheckoutOrderId(result.orderId);
      setCheckoutMessage(
        "Pesanan berjaya dibuat. Membuka halaman pembayaran..."
      );
      setCart([]);
      window.location.assign("/pesanan");
    } catch (error) {
      console.error("Ralat checkout:", error);
      setCheckoutMessage(
        "Sambungan terganggu. Semak Pesanan Saya sebelum mencuba lagi."
      );
    } finally {
      setCheckoutLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-white text-[#071332] [font-family:Segoe_UI,Arial,sans-serif] pb-20 md:pb-0">
      <Header
        search={search}
        setSearch={setSearch}
        cartCount={cart.length}
        onCart={() => setShowCart(true)}
      />

      <nav className={`border-b border-slate-100 bg-white ${menu ? "max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(71px+env(safe-area-inset-bottom))] max-md:z-30 max-md:shadow-lg" : "max-md:hidden"}`}>
        <div className="mx-auto flex max-w-7xl items-center gap-7 px-4 py-2 text-xs font-semibold text-slate-600 lg:px-8">
          <span className="hidden items-center gap-3 rounded-full bg-linear-to-b from-orange-500 to-orange-600 px-5 py-2 text-sm text-white md:flex">
            <Menu size={17} /> Kategori eBook
          </span>
          <Link href="/" aria-current="page" className="hidden border-b-2 border-orange-500 py-2 text-sm text-orange-600 md:block">Utama</Link>

          <div
            className={`${menu ? "flex" : "hidden"} flex-wrap gap-4 md:flex md:gap-8`}
          >
            {categories.slice(1, 7).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setCategory(item);
                  scrollToCatalog();
                  setMenu(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-2 text-orange-900 hover:text-orange-600 md:bg-white md:text-sm md:text-slate-900"
              >
                <span className="md:hidden"><CategoryIcon name={item} /></span> {item}
              </button>
            ))}
          </div>
        </div>
      </nav>

      <main className="mx-auto flex max-w-[1312px] flex-col px-2 sm:px-4">
        <section aria-labelledby="marketplace-title"
          className="relative my-2 flex aspect-[1.62] min-h-48 items-center rounded-2xl bg-orange-50 bg-[url('/mykarya-mobile.webp')] bg-cover bg-center pl-[5%] md:aspect-[3.2] md:bg-[url('/mykarya-desktop.webp')] md:pl-[6%]">
          <div>
            <h1 id="marketplace-title" className="text-[6.6vw] font-extrabold leading-[1.02] tracking-[-0.045em] md:text-[min(4.85vw,64px)]">
              Temui Karya,<br />
              <span className="text-[#e54a00]">Luaskan Dunia.</span>
            </h1>
            <p className="mt-2 max-w-[49vw] text-[clamp(12px,3.45vw,20px)] font-medium leading-[1.22] md:max-w-[min(34vw,420px)] md:text-[min(1.82vw,23px)]">
              Ilmu, inspirasi dan cerita. Semuanya di hujung jari anda.
            </p>
            <button type="button" onClick={scrollToCatalog}
              className="mt-4 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold sm:px-8 sm:text-base lg:py-3 lg:text-xl bg-linear-to-b from-[#ff8100] to-[#ec4800] text-white shadow-md shadow-orange-200 hover:brightness-95">
              Terokai eBook <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
          {featuredBook && (
            <Link href={`/ebook/${encodeURIComponent(String(featuredBook.id))}`}
              aria-label={`Lihat butiran ${featuredBook.title}`}
              className="absolute inset-y-0 right-0 w-[38%] rounded-2xl md:w-1/2" />
          )}
        </section>
        <section
          aria-label="Cara pembelian eBook"
          className="mx-auto grid w-full max-md:order-last max-w-7xl grid-cols-3 divide-x divide-orange-200 rounded-2xl bg-orange-50 py-3 shadow-sm"
        >
          {[
            {
              icon: Download,
              title: "100% Digital",
              sub: "Tanpa penghantaran fizikal",
            },
            {
              icon: ShieldCheck,
              title: "Akses Selepas Bayaran",
              sub: "Selepas pembayaran disahkan",
            },
            {
              icon: BookOpen,
              title: "Baca & Muat Turun",
              sub: "Baca online atau simpan PDF",
            },
          ].map(({ icon: Icon, title, sub }) => (
            <div
              key={title}
              className="flex items-center justify-center gap-3 max-md:flex-col max-md:gap-2 max-md:text-center"
            >
              <span className="text-orange-600">
                <Icon size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[11px] font-bold leading-snug text-slate-900 sm:text-sm">
                  {title}
                </h3>
                <p className="mt-1 hidden text-xs text-slate-500 xl:block">
                  {sub}
                </p>
              </div>
            </div>
          ))}
        </section>


        <section
          id="katalog"
          className="mx-auto w-full max-w-7xl scroll-mt-40 px-1 pt-5 pb-8 lg:px-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-[22px] font-extrabold tracking-tight before:h-5 before:w-1 before:rounded-full before:bg-orange-500 sm:text-3xl sm:before:h-7 sm:before:w-1.5">
                Koleksi eBook
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              {filtered.length} eBook
            </span>
          </div>

          <div className="mb-2 flex gap-2 overflow-x-auto pb-2">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
                className={`inline-flex shrink-0 items-center rounded-full px-4 py-2 text-xs sm:text-sm sm:px-6 font-semibold transition ${
                  category === item
                    ? "bg-linear-to-b from-[#ff8100] to-[#ec4800] text-white shadow-md shadow-orange-200 hover:brightness-95"
                    : "bg-slate-50 text-slate-900 shadow-sm ring-1 ring-inset ring-slate-200 hover:bg-orange-50"
                }`}
              >
                {item}
              </button>
            ))}
          </div>

          {filtered.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map((book) => (
                <BookCard
                  key={book.id}
                  book={book}
                  onAdd={toggleCart}
                  inCart={cart.includes(book.id)}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-white p-12 text-center text-slate-500">
              Tiada eBook ditemui. Cuba kata kunci atau kategori lain.
            </div>
          )}
        </section>

        <section
          id="jadi-penjual"
          className="scroll-mt-40 bg-slate-900 px-4 py-14 text-white"
        >
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                Bersama MyKarya
              </p>
              <h2 className="mt-2 text-2xl font-extrabold sm:text-3xl">
                Ada eBook untuk dijual?
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-300">
                Jual eBook anda melalui MyKarya. Daftar akaun dan
                hantar permohonan penjual untuk semakan Admin.
              </p>
            </div>

            <Link
              href="/jadi-penjual"
              className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
            >
              <CheckCircle2 size={17} />
              Mohon Jadi Penjual
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-6 sm:py-8">
  <div className="mx-auto max-w-6xl text-center">
    <p className="text-lg font-extrabold text-slate-900">
      My<span className="text-orange-500">Karya</span>
    </p>

    <p className="mt-1 text-xs text-slate-600 sm:text-sm">
      Temui Karya, Luaskan Dunia.
    </p>

    <nav
      aria-label="Pautan footer"
      className="mx-auto mt-4 grid max-w-sm grid-cols-2 gap-x-3 text-xs sm:flex sm:max-w-none sm:flex-wrap sm:justify-center sm:gap-x-6 sm:text-sm"
    >
      <Link
        href="/akaun"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Akaun Saya
      </Link>

      <Link
        href="/pesanan"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Pesanan Saya
      </Link>

      <Link
        href="/bantuan"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Bantuan Pembeli
      </Link>

      <Link
        href="/polisi-refund"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Polisi Bayaran Balik
      </Link>

      <Link
        href="/maklumat-penjual"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Maklumat Penjual
      </Link>

      <Link
        href="/jadi-penjual"
        className="flex min-h-10 items-center justify-center font-medium text-slate-600 hover:text-indigo-600"
      >
        Jadi Penjual
      </Link>
    </nav>

    <p className="mt-4 text-xs text-slate-500">
      {"\u00A9"} {new Date().getFullYear()} MyKarya.
    </p>
  </div>
</footer>

      <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_#17212e09] md:hidden">
        {[
          { href: "/", icon: House, label: "Utama" },
          { href: "/pesanan", icon: ClipboardList, label: "Pesanan" },
          { href: "/akaun", icon: UserRound, label: "Akaun" },
        ].map(({ href, icon: Icon, label }) => (
          <Link key={href} href={href} aria-current={href === "/" ? "page" : undefined}
            className="flex flex-1 flex-col items-center gap-1 py-3 text-[13px] font-semibold text-slate-500 aria-[current=page]:text-orange-700">
            <Icon size={24} aria-hidden="true" /> {label}
          </Link>
        ))}
        <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu}
          className="flex flex-1 flex-col items-center gap-1 py-3 text-[13px] font-semibold text-slate-500 aria-expanded:text-orange-700">
          <Menu size={24} /> Kategori
        </button>
      </nav>

      {showCart && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          onClick={() => setShowCart(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Troli saya"
            className="flex h-full w-full max-w-md flex-col bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Troli Saya ({cart.length})
              </h2>
              <button
                type="button"
                aria-label="Tutup troli"
                onClick={() => setShowCart(false)}
              >
                <X />
              </button>
            </div>

            <div className="mt-6 flex-1 space-y-4 overflow-y-auto">
              {cartBooks.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Troli anda masih kosong.
                </p>
              ) : (
                cartBooks.map((book) => (
                  <div
                    key={book.id}
                    className="flex items-center justify-between gap-3 border-b pb-3"
                  >
                    <div>
                      <p className="text-sm font-bold">{book.title}</p>
                      <p className="text-sm font-semibold text-orange-600">
                        {rm(book.price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={checkoutLoading}
                      onClick={() => toggleCart(book.id)}
                      className="text-xs text-red-600 disabled:opacity-50"
                    >
                      Buang
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="border-t pt-4">
              <div className="flex justify-between font-bold">
                <span>Jumlah</span>
                <span>{rm(cartTotal)}</span>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                Teruskan pembayaran di halaman Pesanan Saya.
                Selepas bayaran disahkan, eBook boleh dibaca online
                dan dimuat turun.
              </p>

              <Link
                href="/maklumat-pembeli"
                className="mt-3 inline-block text-sm font-semibold text-orange-600 underline"
              >
                Lengkapkan maklumat pembeli
              </Link>

              {checkoutMessage && (
                <div
                  role="status"
                  className="mt-3 rounded-xl bg-slate-100 p-3 text-sm text-slate-700"
                >
                  <p>{checkoutMessage}</p>

                  {checkoutOrderId && (
                    <p className="mt-2 break-all text-xs">
                      ID Pesanan: {checkoutOrderId}
                    </p>
                  )}

                  {needsLogin && (
                    <Link
                      href="/login"
                      className="mt-3 inline-block font-bold text-orange-600 underline"
                    >
                      Log Masuk
                    </Link>
                  )}

                  <Link
                    href="/pesanan"
                    className="mt-3 block font-bold text-orange-600 underline"
                  >
                    Lihat Pesanan Saya
                  </Link>
                </div>
              )}

              <button
                type="button"
                onClick={handleCheckout}
                disabled={
                  checkoutLoading ||
                  cart.length === 0 ||
                  checkoutOrderId !== null
                }
                className="mt-4 w-full rounded-xl bg-orange-500 p-3 text-sm font-bold text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                {checkoutLoading
                  ? "Memproses pesanan..."
                  : checkoutOrderId
                  ? "Pesanan Telah Dibuat"
                  : "Teruskan ke Pembayaran"}
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="fixed bottom-0 left-0 right-0 z-20 flex justify-around border-t bg-white p-3 text-[10px] text-slate-600 sm:hidden">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="flex flex-col items-center gap-1"
        >
          <BookOpen size={19} />
          Utama
        </button>
        <button
          type="button"
          onClick={scrollToCatalog}
          className="flex flex-col items-center gap-1"
        >
          <ChevronRight size={19} />
          Katalog
        </button>
        <button
          type="button"
          onClick={() => setShowCart(true)}
          className="flex flex-col items-center gap-1"
        >
          <Store size={19} />
          Troli ({cart.length})
        </button>
      </div>

      <div className="h-14 sm:hidden" />
    </div>
  );
}
