
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CircleDollarSign,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  ShoppingBag,
  Store,
  TrendingUp,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import SellerEarningsSummary from "./SellerEarningsSummary";
type EbookStatus =
  | "draft"
  | "pending"
  | "approved"
  | "rejected";

type Ebook = {
  id: string;
  title: string;
  category: string;
  price: number;
  cover_path: string | null;
  status: EbookStatus;
  sale_status: "published" | "unpublished" | "archived" | null;
  sales_blocked_at: string | null;
  created_at: string;
  draft_delete_eligible: boolean;
};

const ebookColumns =
  "id, title, category, price, cover_path, status, sale_status, sales_blocked_at, created_at, draft_delete_eligible";

const rm = (value: number) =>
  new Intl.NumberFormat("ms-MY", {
    style: "currency",
    currency: "MYR",
  }).format(value);

const statusLabels: Record<EbookStatus, string> = {
  draft: "Draf",
  pending: "Menunggu Semakan",
  approved: "Diluluskan",
  rejected: "Ditolak",
};

const statusStyles: Record<EbookStatus, string> = {
  draft: "bg-amber-100 text-amber-700",
  pending: "bg-blue-100 text-blue-700",
  approved: "bg-emerald-100 text-emerald-700",
  rejected: "bg-red-100 text-red-700",
};

// Kelayakan awal untuk eBook milik penjual. RPC mengesahkan harga dan aset.
function saleView(book: Ebook) {
  const approved = book.status === "approved";
  const sale = approved ? book.sale_status : null;
  const clear = book.sales_blocked_at === null;
  const blocked = typeof book.sales_blocked_at === "string" &&
    Number.isFinite(Date.parse(book.sales_blocked_at));
  const published = sale === "published";
  const unpublished = sale === "unpublished";
  const archived = sale === "archived";

  return {
    selling: published && clear,
    unpublished,
    archived,
    publication: !approved ? "Tidak berkenaan"
      : published ? "Diterbitkan"
      : unpublished ? "Tidak Diterbitkan"
      : archived ? "Diarkibkan" : "Tidak diketahui",
    restriction: clear ? "Tiada Sekatan" : blocked ? "Disekat Admin" : "Tidak diketahui",
    blocked,
    eligible: {
      unpublish: published,
      publish: unpublished && clear && Number.isFinite(book.price) &&
        book.price >= 5 && Number(book.price.toFixed(2)) === book.price,
      archive: published || unpublished,
      restore: archived,
    },
  };
}

type SaleAction = "publish" | "unpublish" | "archive" | "restore";
type SalePrompt = { book: Ebook; action: SaleAction };
type SaleFeedback = {
  busy?: SaleAction | "read";
  needsRead?: boolean;
  message: string;
};

const saleActions = {
  publish: {
    label: "Terbit Semula", title: "Terbitkan semula eBook ini?", busy: "Sedang menerbitkan…",
    rpc: "publish_ebook", expected: "published", success: "eBook berjaya diterbitkan semula.",
    description: (book: Ebook) => `akan tersedia semula untuk pembelian pada harga ${rm(book.price)} selepas penerbitan berjaya.`,
  },
  unpublish: {
    label: "Nyahterbit", title: "Nyahterbit eBook ini?", busy: "Sedang menyahterbitkan…",
    rpc: "unpublish_ebook", expected: "unpublished", success: "eBook berjaya dinyahterbitkan.",
    description: () => "tidak lagi tersedia untuk jualan baharu. Pembeli terdahulu kekal mempunyai akses.",
  },
  archive: {
    label: "Arkib", title: "Arkibkan eBook ini?", busy: "Sedang mengarkibkan…",
    rpc: "archive_ebook", expected: "archived", success: "eBook berjaya diarkibkan.",
    description: () => "akan diarkibkan dan tidak tersedia untuk jualan baharu. Fail, sejarah pembelian dan akses pembeli terdahulu kekal. Anda boleh memulihkannya kemudian.",
  },
  restore: {
    label: "Pulihkan", title: "Pulihkan eBook daripada arkib?", busy: "Sedang memulihkan…",
    rpc: "restore_archived_ebook", expected: "unpublished", success: "eBook dipulihkan dan belum diterbitkan.",
    description: () => "akan kembali kepada status Tidak Diterbitkan. Jualan hanya dibuka apabila anda memilih Terbit Semula dan eBook memenuhi syarat.",
  },
} as const;

function visibleActions(book: Ebook): SaleAction[] {
  if (book.status !== "approved") return [];
  if (book.sale_status === "published") return ["unpublish", "archive"];
  if (book.sale_status === "unpublished") return ["publish", "archive"];
  if (book.sale_status === "archived") return ["restore"];
  return [];
}

function saleDisabledReason(book: Ebook, action: SaleAction) {
  const view = saleView(book);
  if (book.sales_blocked_at !== null && !view.blocked) return "Status sekatan belum disahkan.";
  if (action === "publish" && view.blocked) return "Jualan disekat oleh admin.";
  if (!view.eligible[action]) return "Semak harga minimum RM5.00 dan maksimum dua tempat perpuluhan.";
  return "";
}

function BookStatus({ book }: { book: Ebook }) {
  const view = saleView(book);
  const known = Object.prototype.hasOwnProperty.call(statusLabels, book.status);
  const neutral = "bg-slate-100 text-slate-700";
  const rows = [
    ["Kelulusan", known ? statusLabels[book.status] : "Tidak diketahui",
      known ? statusStyles[book.status] : neutral],
    ["Penerbitan", view.publication, view.selling ? "bg-emerald-100 text-emerald-700" : neutral],
    ["Sekatan", view.restriction, view.blocked ? "bg-red-100 text-red-700" : neutral],
  ];

  return (
    <dl className="grid gap-2 text-xs xl:grid-cols-3">
      {rows.map(([label, value, style]) => (
        <div key={label} className="flex flex-wrap items-center justify-between gap-1 xl:flex-col xl:items-start">
          <dt className="text-slate-500">{label}</dt>
          <dd className={`rounded-full px-2.5 py-1 font-semibold ${style}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

type SaleRecord = {
  order_id: string;
  ebook_id: string;
  ebook_title: string;
  sale_amount: number;
  payment_status: string;
  sold_at: string;
};

export default function SellerDashboard() {
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [books, setBooks] = useState<Ebook[]>([]);
  const [salesStats, setSalesStats] = useState({
    paid_orders: 0,
    ebooks_sold: 0,
    gross_sales: 0,
  });
  const [salesHistory, setSalesHistory] = useState<SaleRecord[]>([]);
  const [salesLoading, setSalesLoading] = useState(true);
  const [salesError, setSalesError] = useState("");
  const [search, setSearch] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const saleDialog = useRef<HTMLDialogElement>(null);
  const [prompt, setPrompt] = useState<SalePrompt | null>(null);
  const [feedback, setFeedback] = useState<Record<string, SaleFeedback>>({});
  // Kekalkan kunci walaupun kad ditapis keluar daripada carian.
  const inFlight = useRef(new Set<string>());
  const pendingRead = useRef(new Set<string>());

  useEffect(() => {
    if (prompt) saleDialog.current?.showModal();
  }, [prompt]);
  const deleteInFlight = useRef(false);
  const [draftToDelete, setDraftToDelete] = useState<Ebook | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  
const [submittingId, setSubmittingId] = useState<string | null>(null);
const [successMessage, setSuccessMessage] = useState("");


  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;

    async function loadBooks() {
      setLoading(true);
      setSellerId(null);
      setError("");
      setSalesLoading(true);
      setSalesError("");

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          throw new Error(
            "Sesi login tamat. Sila login semula."
          );
        }

        const { data, error: queryError } =
          await supabase
            .from("ebooks")
            .select(ebookColumns)
            .eq("seller_id", user.id)
            .order("created_at", {
              ascending: false,
            });

        if (queryError) {
          throw new Error("Senarai eBook gagal dimuatkan. Sila muat semula halaman.");
        }

        if (active) {
          setSellerId(user.id);
          setBooks((data ?? []) as Ebook[]);
        }

        // Kedua-dua RPC menghadkan rekod kepada penjual yang sedang login.
        const [statsResult, historyResult] = await Promise.all([
          supabase.rpc("get_seller_sales_stats"),
          supabase.rpc("get_seller_sales_history"),
        ]);

        if (active) {
          if (statsResult.error) {
            setSalesError("Statistik jualan gagal dimuatkan: " + statsResult.error.message);
          } else {
            const row = statsResult.data?.[0];
            setSalesStats({
              paid_orders: Number(row?.paid_orders ?? 0),
              ebooks_sold: Number(row?.ebooks_sold ?? 0),
              gross_sales: Number(row?.gross_sales ?? 0),
            });
          }

          if (historyResult.error) {
            setSalesError((current) =>
              [current, "Sejarah jualan gagal dimuatkan: " + historyResult.error.message]
                .filter(Boolean)
                .join(" ")
            );
          } else {
            setSalesHistory((historyResult.data ?? []) as SaleRecord[]);
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Gagal mendapatkan senarai eBook."
          );
          setSalesError("Statistik dan sejarah jualan tidak dapat dimuatkan.");
        }
      } finally {
        if (active) {
          setLoading(false);
          setSalesLoading(false);
        }
      }
    }

    loadBooks();

    return () => {
      active = false;
    };
  }, [supabase]);

  const [archivedOnly, setArchivedOnly] = useState(false);
  const filtered = useMemo(
    () =>
      books.filter((book) =>
        (!archivedOnly || saleView(book).archived) &&
        `${book.title} ${book.category}`
          .toLowerCase()
          .includes(search.toLowerCase())
      ),
    [books, search, archivedOnly]
  );

  const approvedCount = books.filter(
    (book) => book.status === "approved"
  ).length;

  const summary = useMemo(() => {
    const counts = { selling: 0, unpublished: 0, archived: 0 };
    for (const book of books) {
      const view = saleView(book);
      if (view.selling) counts.selling++;
      if (view.unpublished) counts.unpublished++;
      if (view.archived) counts.archived++;
    }
    return counts;
  }, [books]);

  async function readSellerBook(id: string) {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== sellerId) return null;
    const { data, error } = await supabase.from("ebooks")
      .select(ebookColumns).eq("id", id).eq("seller_id", user.id).single();
    return error || data?.id !== id ? null : data as Ebook;
  }

  async function handleSale(book: Ebook, action?: SaleAction) {
    const { id } = book;
    if (!sellerId || inFlight.current.has(id)) return;
    if (action && (pendingRead.current.has(id) || !visibleActions(book).includes(action) ||
        saleDisabledReason(book, action))) return;

    inFlight.current.add(id);
    if (action) saleDialog.current?.close();
    const report = (state: SaleFeedback) =>
      setFeedback((current) => ({ ...current, [id]: state }));
    const replaceBook = (fresh: Ebook) => {
      // Kekalkan kad dan mesej kelihatan selepas keluar daripada arkib.
      if (saleView(book).archived && !saleView(fresh).archived) setArchivedOnly(false);
      setBooks((current) => current.map((item) => item.id === id ? fresh : item));
    };

    // Selepas penghantaran, hanya bacaan yang berjaya boleh membuka kunci ini.
    pendingRead.current.add(id);
    report({ busy: action ?? "read", message: "" });
    let failure = "Status belum dapat disahkan. Semak semula atau log masuk semula jika sesi tamat.";
    let rejection = "";
    try {
      if (action) {
        const fresh = await readSellerBook(id);
        if (!fresh) throw new Error();
        if (fresh.sale_status !== book.sale_status || fresh.sales_blocked_at !== book.sales_blocked_at ||
            !visibleActions(fresh).includes(action) || saleDisabledReason(fresh, action) ||
            (action === "publish" && fresh.price !== book.price)) {
          replaceBook(fresh);
          pendingRead.current.delete(id);
          report({ message: "Maklumat eBook berubah. Semak kad terkini sebelum meneruskan." });
          return;
        }

        failure = "Keputusan tindakan belum diketahui. Semak semula status sebelum meneruskan.";
        const { data, error, status } = await supabase.rpc(
          saleActions[action].rpc,
          { p_ebook_id: id }
        );
        if (error) {
          if (error.code === "42501") rejection = "Akses ditolak atau eBook tidak tersedia.";
          else if (error.code === "23514") rejection = "Status berubah atau syarat jualan tidak dipenuhi.";
          else if (status === 401 || error.code === "PGRST301") rejection = "Sesi tidak sah. Sila log masuk semula.";
          else if (status >= 400 && status < 500 && status !== 408) rejection = "Permintaan ditolak. Semak maklumat eBook.";
          else throw new Error();
          failure = rejection + " Status terkini belum dapat disahkan.";
        } else {
          if (data !== id) throw new Error();
          failure = "Tindakan berjaya tetapi status terkini belum dapat dimuatkan.";
        }
      }

      const updated = await readSellerBook(id);
      if (!updated) throw new Error();
      replaceBook(updated);
      pendingRead.current.delete(id);
      let message = "Status terkini telah dimuatkan.";
      if (action && !rejection) {
        message = updated.status !== "approved" || updated.sale_status !== saleActions[action].expected ||
          updated.sales_blocked_at !== book.sales_blocked_at
          ? "Status berubah lagi. Semak maklumat terkini pada kad."
          : saleActions[action].success;
      }
      report({ message: rejection || message });
    } catch {
      report({ needsRead: true, message: failure });
    } finally {
      inFlight.current.delete(id);
    }
  }

  function confirmDelete(book: Ebook) {
    setDeleteError("");
    setDraftToDelete(book);
    deleteDialog.current?.showModal();
  }

  async function deleteDraft() {
    if (!sellerId || !draftToDelete || deleteInFlight.current || submittingId === draftToDelete.id) return;
    if (!books.some((book) => book.id === draftToDelete.id &&
      book.status === "draft" && book.draft_delete_eligible === true)) {
      setDeleteError("Draf eBook tidak tersedia untuk dipadam.");
      return;
    }

    deleteInFlight.current = true;
    setDeleting(true);
    setDeleteError("");
    setSuccessMessage("");

    try {
      const { data: deletedId, error: rpcError } = await supabase.rpc("delete_ebook_draft", {
        p_ebook_id: draftToDelete.id,
      });

      if (rpcError) {
        setDeleteError(
          rpcError.code === "42501" || rpcError.code === "23503"
            ? "Draf eBook tidak tersedia untuk dipadam. Muat semula halaman untuk melihat status terkini."
            : "Gagal memadam draf eBook. Sila cuba lagi."
        );
        return;
      }

      if (deletedId !== draftToDelete.id) {
        setDeleteError("Pemadaman tidak dapat disahkan. Muat semula dashboard sebelum mencuba lagi.");
        return;
      }
      setBooks((current) => current.filter((book) => book.id !== draftToDelete.id));
      setSuccessMessage(`Draf “${draftToDelete.title}” berjaya dipadam.`);
      deleteDialog.current?.close();
    } catch {
      setDeleteError("Gagal memadam draf eBook. Sila cuba lagi.");
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  }

async function submitForReview(ebookId: string) {
  if (submittingId || !sellerId) return;

  const confirmed = window.confirm(
    "Hantar eBook ini untuk semakan Super Admin?"
  );

  if (!confirmed) return;

  setSubmittingId(ebookId);
  setError("");
  setSuccessMessage("");

  try {
    const { error: submitError } = await supabase.rpc(
      "submit_ebook_for_review",
      { p_ebook_id: ebookId }
    );

    if (submitError) {
      throw new Error(submitError.message);
    }

    const { data: updatedBook, error: refreshError } =
      await supabase
        .from("ebooks")
        .select(ebookColumns)
        .eq("seller_id", sellerId)
        .eq("id", ebookId)
        .single();

    if (refreshError || !updatedBook) {
      throw new Error(
        "eBook telah dihantar. Sila refresh dashboard untuk melihat status terkini."
      );
    }

    setBooks((current) =>
      current.map((book) =>
        book.id === ebookId
          ? (updatedBook as Ebook)
          : book
      )
    );

    setSuccessMessage(
      "eBook berjaya dihantar untuk semakan Super Admin."
    );
  } catch (err) {
    setError(
      err instanceof Error
        ? err.message
        : "Gagal menghantar eBook."
    );
  } finally {
    setSubmittingId(null);
  }
}

  function getCoverUrl(path: string | null) {
    if (!path) return null;

    const { data } = supabase.storage
      .from("ebook-covers")
      .getPublicUrl(path);

    return data.publicUrl;
  }

  const stats = [
    {
      label: "Jumlah Jualan",
      value: rm(salesStats.gross_sales),
      icon: CircleDollarSign,
    },
    {
      label: "eBook Terjual",
      value: String(salesStats.ebooks_sold),
      icon: ShoppingBag,
    },
    {
      label: "Jumlah eBook",
      value: sellerId ? String(books.length) : "\u2014",
      icon: BookOpen,
    },
    {
      label: "eBook Diluluskan",
      value: sellerId ? String(approvedCount) : "\u2014",
      icon: TrendingUp,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        {/* SIDEBAR */}
        <aside
          className={`${
            mobileMenu ? "block" : "hidden"
          } fixed inset-y-0 left-0 z-30 w-64 border-r bg-white p-5 shadow-lg md:static md:block md:shadow-none`}
        >
          <div className="mb-10 flex items-center justify-between">
            <Link
              href="/"
              className="flex items-center gap-2 text-xl font-extrabold text-indigo-700"
            >
              <BookOpen />
              <span className="text-slate-900">My<span className="text-orange-500">Karya</span></span>
            </Link>

            <button
              className="md:hidden"
              onClick={() => setMobileMenu(false)}
              aria-label="Tutup menu"
            >
              <X />
            </button>
          </div>

          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-400">
            Panel Penjual
          </p>

          <nav className="space-y-2 text-sm font-medium">
            <Link
              href="/penjual/dashboard"
              className="flex items-center gap-3 rounded-xl bg-indigo-50 px-4 py-3 text-indigo-700"
            >
              <LayoutDashboard size={19} />
              Dashboard
            </Link>

            <a
              href="#ebook"
              onClick={() => setMobileMenu(false)}
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <BookOpen size={19} />
              eBook Saya
            </a>

            <a
              href="#jualan"
              onClick={() => setMobileMenu(false)}
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <ShoppingBag size={19} />
              Jualan
            </a>
            <Link
              href="/penjual/bank"
              onClick={() => setMobileMenu(false)}
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <CircleDollarSign size={19} />
              Butiran Bank
            </Link>
                        <Link
              href="/penjual/payout"
              onClick={() => setMobileMenu(false)}
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <CircleDollarSign size={19} />
              Sejarah Payout
            </Link>
                        <Link
              href="/akaun"
              onClick={() => setMobileMenu(false)}
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <LayoutDashboard size={19} />
              Akaun Saya
            </Link>
            <Link
              href="/"
              className="flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-100"
            >
              <Store size={19} />
              Lihat Marketplace
            </Link>
          </nav>

          <div className="mt-10 rounded-xl bg-indigo-50 p-4 text-xs leading-relaxed text-indigo-900">
            <strong>Disambungkan ke Supabase</strong>
            <p className="mt-1">
              Senarai eBook, statistik dan sejarah jualan
              disambungkan ke Supabase. Hanya jualan berbayar
              milik kedai anda dipaparkan.
            </p>
          </div>
        </aside>

        {mobileMenu && (
          <button
            aria-label="Tutup menu"
            className="fixed inset-0 z-20 bg-black/30 md:hidden"
            onClick={() => setMobileMenu(false)}
          />
        )}

        {/* KANDUNGAN DASHBOARD */}
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-8 sm:py-8">
          <header className="mb-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMobileMenu(true)}
                aria-label="Buka menu"
                className="rounded-lg border bg-white p-2 md:hidden"
              >
                <Menu />
              </button>

              <div>
                <p className="text-sm text-slate-500">
                  Panel Penjual / Dashboard
                </p>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                  Selamat datang, Penjual 👋
                </h1>
              </div>
            </div>

            <Link
              href="/penjual/ebook/tambah"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-3 py-3 text-sm font-semibold text-white hover:bg-indigo-700 sm:px-5"
            >
              <Plus size={18} />
              <span className="hidden sm:inline">
                Tambah eBook
              </span>
              <span className="sm:hidden">Tambah</span>
            </Link>
          </header>

          {/* STATISTIK */}
          <section
            id="jualan"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5"
          >
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5"
              >
                <stat.icon
                  className="mb-4 text-indigo-600"
                  size={24}
                />

                <p className="text-xl font-extrabold sm:text-2xl">
                  {loading || salesLoading
                    ? "..."
                    : salesError && (stat.label === "Jumlah Jualan" || stat.label === "eBook Terjual") && salesStats.gross_sales === 0 && salesStats.ebooks_sold === 0
                      ? "—"
                      : stat.value}
                </p>

                <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                  {stat.label}
                </p>
              </div>
            ))}
          </section>
          <SellerEarningsSummary />

          {/* SEJARAH JUALAN */}
          {/* SEJARAH JUALAN */}
          <section className="mt-8 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6" aria-labelledby="sales-history-title">
            <div className="mb-5">
              <h2 id="sales-history-title" className="text-xl font-bold">Sejarah Jualan</h2>
              <p className="mt-1 text-sm text-slate-500">Rekod eBook terjual yang telah dibayar. Tarikh ialah tarikh pesanan dibuat.</p>
            </div>

            {salesError && (
              <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {salesError}
              </p>
            )}

            {salesLoading ? (
              <p className="py-6 text-sm text-slate-500">Sedang memuatkan sejarah jualan...</p>
            ) : salesHistory.length === 0 && !salesError ? (
              <p className="py-6 text-sm text-slate-500">Belum ada rekod jualan berbayar.</p>
            ) : salesHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="py-3 pr-4 font-medium">eBook</th>
                      <th className="py-3 pr-4 font-medium">Tarikh Pesanan</th>
                      <th className="py-3 pr-4 font-medium">Harga Jualan</th>
                      <th className="py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesHistory.map((sale) => (
                      <tr key={`${sale.order_id}-${sale.ebook_id}`} className="border-b border-slate-100 last:border-0">
                        <td className="py-4 pr-4 font-semibold">{sale.ebook_title}</td>
                        <td className="py-4 pr-4 text-slate-600">
                          {new Date(sale.sold_at).toLocaleString("ms-MY", {
                            timeZone: "Asia/Kuala_Lumpur",
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </td>
                        <td className="py-4 pr-4">{rm(Number(sale.sale_amount))}</td>
                        <td className="py-4">
                          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                            {sale.payment_status === "paid" ? "Dibayar" : sale.payment_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          {/* SENARAI EBOOK */}
          <section
            id="ebook"
            className="mt-8 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6"
          >
            <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-xl font-bold">
                  eBook Saya
                </h2>

                <p className="text-sm text-slate-500">
                  Urus senarai eBook kedai anda
                </p>
              </div>

              <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-slate-500">
                <Search size={18} />

                <input
                  className="w-full bg-transparent text-sm outline-none sm:w-52"
                  placeholder="Cari eBook..."
                  value={search}
                  onChange={(e) =>
                    setSearch(e.target.value)
                  }
                  aria-label="Cari eBook"
                />
              </label>
            </div>

            {successMessage && (
              <div
                role="status"
                className="mb-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700"
            >
                {successMessage}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <div>
              {!loading && sellerId && (
                <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">
                  <span>Sedang dijual <strong>{summary.selling}</strong></span>
                  <span>Tidak diterbitkan <strong>{summary.unpublished}</strong></span>
                  <span>Diarkibkan <strong>{summary.archived}</strong></span>
                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input type="checkbox" checked={archivedOnly}
                      onChange={(event) => setArchivedOnly(event.target.checked)}
                      className="h-4 w-4 accent-indigo-600" />
                    Arkib sahaja
                  </label>
                  {Object.values(feedback).some((item) => item.needsRead || item.busy) && (
                    <span className="w-full text-xs">Ringkasan menggunakan status terakhir yang disahkan.</span>
                  )}
                </div>
              )}
              <ul className="space-y-3 text-sm">
                  {filtered.map((book) => {
                    const actions = visibleActions(book);
                    const reason = actions.map((action) => saleDisabledReason(book, action)).find(Boolean);
                    const state = feedback[book.id];
                    const coverUrl = getCoverUrl(
                      book.cover_path
                    );

                    return (
                      <li
                        key={book.id}
                        className="grid min-w-0 gap-4 rounded-xl border border-slate-200 p-4 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center"
                      >
                          <div className="flex min-w-0 items-center gap-3">
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt={`Kulit ${book.title}`}
                                className="h-16 w-12 shrink-0 rounded-md border object-cover"
                              />
                            ) : (
                              <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                                <BookOpen size={22} />
                              </div>
                            )}

                            <div className="min-w-0 [overflow-wrap:anywhere]">
                              <h3 className="font-semibold">{book.title}</h3>
                              <p className="text-slate-600">{book.category}</p>
                              <p className="text-xs text-slate-500">
                                {rm(Number(book.price))} &middot; {new Date(book.created_at).toLocaleDateString("ms-MY")}
                              </p>
                            </div>
                          </div>
                          <BookStatus book={book} />

                          {(actions.length > 0 || state) && (
                            <div className="flex flex-wrap items-center gap-2 xl:col-span-2">
                              {actions.map((action) => (
                                <button
                                  key={action}
                                  type="button"
                                  disabled={!sellerId || !!saleDisabledReason(book, action) || !!state?.busy || state?.needsRead}
                                  onClick={() => setPrompt({ book, action })}
                                  className="rounded-lg border border-indigo-200 px-3 py-2 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                                >
                                  {state?.busy === action ? saleActions[action].busy : saleActions[action].label}
                                </button>
                              ))}
                              {reason && <span className="text-xs text-slate-600">{reason}</span>}
                              <span role="status" className="text-sm text-slate-700">
                                {state?.busy === "read" ? "Sedang menyemak…" : state?.message}
                              </span>
                              {state?.needsRead && (
                                <button type="button" onClick={() => handleSale(book)}
                                  className="rounded-lg border px-3 py-2 font-semibold text-indigo-700">
                                  Semak Semula
                                </button>
                              )}
                            </div>
                          )}

                          {book.status === "draft" && (
                            <div className="flex flex-wrap items-center gap-3 xl:col-span-2">
                              <Link
                                href={`/penjual/ebook/${book.id}/edit`}
                                prefetch={false}
                                aria-label={`Edit ${book.title}`}
                                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                              >
                                Edit
                              </Link>
                              <button
                                onClick={() => submitForReview(book.id)}
                                disabled={submittingId === book.id}
                                className="text-sm font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                              >
                                {submittingId === book.id
                                  ? "Menghantar..."
                                  : "Hantar untuk Semakan"}
                              </button>
                              {book.draft_delete_eligible ? (
                                <button
                                  type="button"
                                  onClick={() => confirmDelete(book)}
                                  disabled={submittingId === book.id}
                                  aria-label={`Padam draf ${book.title}`}
                                  className="text-sm font-semibold text-red-700 hover:text-red-900 disabled:opacity-50"
                                >
                                  Padam
                                </button>
                              ) : (
                                <span className="text-xs text-slate-500">
                                  Draf ini tidak layak dipadam.
                                </span>
                              )}
                            </div>
                          )}
                      </li>
                    );
                  })}
              </ul>

              {loading && (
                <p className="py-8 text-center text-slate-500">
                  Sedang memuatkan eBook...
                </p>
              )}

              {!loading &&
                sellerId &&
                !error &&
                filtered.length === 0 && (
                  <div className="py-10 text-center">
                    <BookOpen
                      className="mx-auto mb-3 text-slate-300"
                      size={40}
                    />

                    <p className="font-semibold text-slate-700">
                      {archivedOnly && !search
                        ? "Tiada eBook diarkibkan."
                        : search
                        ? "Tiada eBook sepadan dengan carian."
                        : "Belum ada eBook."}
                    </p>

                    {!search && !archivedOnly && (
                      <Link
                        href="/penjual/ebook/tambah"
                        className="mt-3 inline-block text-sm font-semibold text-indigo-600 hover:underline"
                      >
                        + Tambah eBook pertama
                      </Link>
                    )}
                  </div>
                )}
            </div>
          </section>
          <dialog
            ref={saleDialog}
            aria-labelledby="sale-title"
            aria-describedby="sale-description"
            onClose={() => setPrompt(null)}
            className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl backdrop:bg-slate-950/50"
          >
            {prompt && (
              <>
                <h2 id="sale-title" className="text-lg font-bold">
                  {saleActions[prompt.action].title}
                </h2>
                <p id="sale-description" className="mt-3 text-sm text-slate-700 [overflow-wrap:anywhere]">
                  <strong>{prompt.book.title}</strong>{" "}
                  {saleActions[prompt.action].description(prompt.book)}
                  {prompt.book.sales_blocked_at && " Sekatan admin kekal."}
                </p>
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button type="button" autoFocus onClick={() => saleDialog.current?.close()}
                    className="rounded-lg border px-4 py-2 text-sm font-semibold">
                    Batal
                  </button>
                  <button type="button" onClick={() => handleSale(prompt.book, prompt.action)}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
                    {saleActions[prompt.action].label}
                  </button>
                </div>
              </>
            )}
          </dialog>
          <dialog
            ref={deleteDialog}
            aria-labelledby="delete-draft-title"
            aria-describedby="delete-draft-description"
            onCancel={(event) => {
              if (deleteInFlight.current) event.preventDefault();
            }}
            onClose={() => setDraftToDelete(null)}
            className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-6 shadow-xl backdrop:bg-slate-950/50"
          >
            <h2 id="delete-draft-title" className="text-lg font-bold text-slate-900">
              Padam draf eBook?
            </h2>
            <p id="delete-draft-description" className="mt-2 break-words text-sm text-slate-700">
              Draf <strong>{draftToDelete?.title}</strong> akan dipadam.
              Tindakan ini tidak boleh dibatalkan.
            </p>
            {deleteError && <p role="alert" className="mt-4 text-sm text-red-700">{deleteError}</p>}
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                autoFocus
                disabled={deleting}
                onClick={() => deleteDialog.current?.close()}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={deleteDraft}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleting ? "Sedang memadam..." : "Padam Draf"}
              </button>
            </div>
          </dialog>
        </main>
      </div>
    </div>
  );
}
