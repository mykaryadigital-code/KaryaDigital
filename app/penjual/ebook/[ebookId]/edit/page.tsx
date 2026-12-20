import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import EditEbookForm from "./EditEbookForm";

export const metadata = { title: "Edit Draf eBook | MyKarya" };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailableDraft = "/penjual/dashboard?notice=draft-unavailable";

export default async function EditEbookPage({
  params,
}: {
  params: Promise<{ ebookId: string }>;
}) {
  const { ebookId } = await params;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");
  if (!uuidPattern.test(ebookId)) redirect(unavailableDraft);

  const { data: draft, error } = await supabase
    .from("ebooks")
    .select("id, title, description, category, price")
    .eq("id", ebookId)
    .eq("seller_id", user.id)
    .eq("status", "draft")
    .maybeSingle();

  if (error) throw new Error("Gagal membaca draf eBook.");
  if (!draft) redirect(unavailableDraft);

  return <EditEbookForm draft={draft} />;
}
