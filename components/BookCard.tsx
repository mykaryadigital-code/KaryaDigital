import Link from "next/link";
import { Book, rm } from "@/data/books";
import { BookOpen, ShoppingCart } from "lucide-react";

export default function BookCard({
  book,
  onAdd,
  inCart,
}: {
  book: Book;
  onAdd: (id: number | string) => void;
  inCart: boolean;
}) {
  const productHref = `/ebook/${encodeURIComponent(String(book.id))}`;

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-linear-to-b from-white to-orange-50/30 shadow-md transition-shadow hover:shadow-md">
      <p title={book.category} className={`mx-3 mt-3 max-w-[85%] self-start truncate rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        book.category === "Pendidikan" ? "bg-sky-100 text-blue-800" : "bg-violet-100 text-violet-800"
      }`}>{book.category}</p>
      <Link
        href={productHref}
        aria-label={`Lihat butiran ${book.title}`}
        className="relative block aspect-[1.3] w-full shrink-0 overflow-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"
      >
        {book.coverUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={book.coverUrl}
            alt={`Kulit ${book.title}`}
            className="absolute inset-[5%] h-[90%] w-[90%] object-contain drop-shadow-md"
            loading="lazy"
          />
        ) : (
          <div
            className="absolute inset-0 flex h-full w-full flex-col items-center justify-center gap-5 p-5 text-center"
            style={{
              background: `linear-gradient(145deg, ${book.color}, #0e1d30)`,
              color: book.accent,
            }}
          >
            <BookOpen size={40} aria-hidden="true" />
            <strong className="break-words text-base leading-snug sm:text-xl">
              {book.title}
            </strong>
            <span className="text-[10px] font-semibold tracking-widest">
              <span className="text-white">MY</span><span className="text-orange-500">KARYA</span>
            </span>
          </div>
        )}

        {book.tag && (
          <span className="absolute left-3 top-3 rounded-full bg-amber-300 px-2.5 py-1 text-[10px] font-bold text-slate-900 shadow-sm">
            {book.tag}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col px-2 pb-3 sm:px-4">


        <h3 className="mx-1 min-h-9 text-sm font-bold leading-[1.18] sm:min-h-10 sm:text-base">
          <Link
            href={productHref}
            className="line-clamp-2 break-words hover:text-orange-700 hover:underline"
          >
            {book.title}
          </Link>
        </h3>

        <div className="mx-1 mt-auto pt-1 tabular-nums">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <strong className="text-lg font-extrabold text-orange-600 sm:text-xl">
              {rm(book.price)}
            </strong>
            {book.oldPrice && (
              <span className="text-xs text-slate-400 line-through">
                {rm(book.oldPrice)}
              </span>
            )}
          </div>

          <button
            type="button"
            aria-pressed={inCart}
            onClick={() => onAdd(book.id)}
            className={`-mx-1 mt-1 flex min-h-10 w-[calc(100%+0.5rem)] items-center justify-center gap-1 rounded-xl px-1 py-2.5 text-xs sm:gap-2 font-bold transition-colors sm:text-sm ${
              inCart
                ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                : "bg-linear-to-b from-[#ff8100] to-[#ec4800] text-white shadow-md shadow-orange-200 hover:brightness-95"
            }`}
          >
            <ShoppingCart size={16} aria-hidden="true" />
            {inCart ? "Buang dari Troli" : "Tambah ke Troli"}
          </button>
        </div>
      </div>
    </article>
  );
}
