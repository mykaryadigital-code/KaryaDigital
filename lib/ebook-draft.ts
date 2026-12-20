export const ebookCategories = [
  "Bisnes & Keusahawanan",
  "Kewangan",
  "Pendidikan",
  "Motivasi & Pembangunan Diri",
  "Agama & Kerohanian",
  "Kesihatan & Gaya Hidup",
  "Keluarga & Perhubungan",
  "Novel & Fiksyen",
  "Teknologi",
  "Lain-lain",
];

export function isEbookPriceValid(price: string) {
  const numericPrice = Number(price);
  return /^\d+(\.\d{1,2})?$/.test(price) && Number.isFinite(numericPrice) && numericPrice >= 5;
}
