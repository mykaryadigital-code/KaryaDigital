"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ebookCategories, isEbookPriceValid } from "@/lib/ebook-draft";
import { createClient } from "@/lib/supabase/client";

type Draft = {
  id: string;
  title: string | null;
  description: string | null;
  category: string | null;
  price: number | string | null;
};

const dashboard = "/penjual/dashboard";
const inputClass =
  "mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60";

export default function EditEbookForm({ draft }: { draft: Draft }) {
  const [title, setTitle] = useState(draft.title ?? "");
  const [description, setDescription] = useState(draft.description ?? "");
  const [category, setCategory] = useState(draft.category ?? "");
  const [price, setPrice] = useState(String(draft.price ?? ""));
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || saved) return;

    setError("");
    const cleanTitle = title.trim();
    const cleanCategory = category.trim();

    if (!cleanTitle || cleanTitle.length > 200) {
      setError("Tajuk eBook mesti antara 1 hingga 200 aksara.");
      return;
    }
    if (!ebookCategories.includes(cleanCategory)) {
      setError("Sila pilih kategori.");
      return;
    }
    if (!isEbookPriceValid(price)) {
      setError("Masukkan harga minimum RM5 dengan maksimum dua tempat perpuluhan.");
      return;
    }

    submitting.current = true;
    setSaving(true);
    try {
      const { data: editedId, error: saveError } = await createClient().rpc("edit_ebook_draft", {
        p_ebook_id: draft.id,
        p_title: cleanTitle,
        p_description: description.trim(),
        p_category: cleanCategory,
        p_price: price,
      });
      if (saveError || editedId !== draft.id) {
        setError(
          saveError?.code === "42501"
            ? "Draf tidak lagi tersedia untuk diedit. Kembali ke dashboard untuk menyemak status."
            : saveError?.code === "22023"
              ? saveError.message
              : "Perubahan tidak dapat disahkan. Semak semula draf sebelum mencuba lagi."
        );
        return;
      }
      setSaved(true);
    } catch {
      setError("Gagal menyimpan perubahan. Sila cuba lagi.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Edit Draf eBook</h1>
        <form onSubmit={save} className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <fieldset disabled={saving || saved} className="space-y-5">
            <label className="block text-sm font-semibold text-slate-800">
              Tajuk eBook
              <input className={inputClass} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              Penerangan eBook
              <textarea className={inputClass} value={description} onChange={(event) => setDescription(event.target.value)} rows={5} />
            </label>
            <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
              <label className="block text-sm font-semibold text-slate-800">
                Kategori
                <select className={inputClass} value={category} onChange={(event) => setCategory(event.target.value)} required>
                  <option value="">Pilih kategori</option>
                  {category && !ebookCategories.includes(category) && (
                    <option value={category} disabled>{category}</option>
                  )}
                  {ebookCategories.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-semibold text-slate-800">
                Harga (RM)
                <input className={inputClass} type="number" inputMode="decimal" min="5" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} required />
              </label>
            </div>
          </fieldset>
          {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
          {saved && <p role="status" className="mt-5 rounded-xl bg-green-50 p-4 text-sm text-green-800">Perubahan draf berjaya disimpan.</p>}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            {!saved && (
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                {saving ? "Sedang menyimpan..." : "Simpan Perubahan"}
              </button>
            )}
            <Link href={dashboard} className="rounded-xl border border-slate-300 px-5 py-3 text-center text-sm font-semibold text-slate-700 hover:bg-slate-50">
              {saved ? "Kembali ke Dashboard" : "Batal"}
            </Link>
          </div>
        </form>
      </div>
    </main>
  );
}
