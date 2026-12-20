-- MyKarya one-argument checkout. REVIEW ONLY. Default outcome is rollback.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.ebooks IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.orders, public.order_items, public.seller_earnings IN SHARE MODE;
DO $guard$
BEGIN
 IF current_user <> 'postgres' OR NOT EXISTS (
   SELECT 1 FROM pg_policy WHERE polrelid='public.ebooks'::regclass
   AND polname='buyers_read_purchased_ebooks' AND polcmd='r'
 ) OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.ebooks'::regclass)
 THEN RAISE EXCEPTION 'Owner, RLS or buyer policy mismatch'; END IF;
 IF NOT has_table_privilege('authenticated','public.ebooks','INSERT')
 OR NOT has_table_privilege('authenticated','public.ebooks','DELETE')
 OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace
 AND proname IN ('review_ebook','submit_ebook_for_review') AND NOT prosecdef)
 THEN RAISE EXCEPTION 'Review original grants and review RPCs before proceeding'; END IF;
END;
$guard$;
CREATE TEMP TABLE mk_original ON COMMIT DROP AS
SELECT id, to_jsonb(e) AS row_data FROM public.ebooks e;
CREATE TEMP TABLE mk_protected ON COMMIT DROP AS
SELECT (SELECT count(*) FROM public.orders) orders_n,
 (SELECT count(*) FROM public.order_items) items_n,
 (SELECT count(*) FROM public.seller_earnings) earnings_n,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_policy p
  WHERE polrelid='public.ebooks'::regclass) policies;
-- Preserve the legacy draft insert via only the fields sent by 1f9a006.
-- No direct write to the new state columns.
REVOKE INSERT, UPDATE, DELETE ON public.ebooks FROM anon, authenticated;
GRANT INSERT (seller_id,title,description,category,price,cover_path,pdf_path,access_type,status)
 ON public.ebooks TO authenticated;
DO $guard$
BEGIN
 IF has_any_column_privilege('authenticated','public.ebooks','UPDATE')
 OR has_any_column_privilege('anon','public.ebooks','INSERT,UPDATE')
 OR has_table_privilege('anon','public.ebooks','DELETE')
 THEN RAISE EXCEPTION 'Unexpected write grants'; END IF;
END;
$guard$;


-- 0001 ownership checks

CREATE FUNCTION public.ebook_asset_is_owned(
  p_bucket text,
  p_path text,
  p_seller_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = p_bucket
      AND o.name = p_path
      AND o.owner_id = p_seller_id::text
      AND to_jsonb(o)->>'archived_at' IS NULL
      AND split_part(p_path, '/', 1) = p_seller_id::text
      AND p_path ~ CASE p_bucket
        WHEN 'ebook-pdfs' THEN
          '^[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$'
        WHEN 'ebook-covers' THEN
          '^[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$'
      END
  );
$$;

REVOKE ALL ON FUNCTION public.ebook_asset_is_owned(text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ebook_asset_is_owned(text, text, uuid)
  TO service_role;

CREATE FUNCTION public.enforce_ebook_asset_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.seller_id IS NOT DISTINCT FROM OLD.seller_id
      AND NEW.pdf_path IS NOT DISTINCT FROM OLD.pdf_path
      AND NEW.cover_path IS NOT DISTINCT FROM OLD.cover_path
      AND (
        NEW.status IS NOT DISTINCT FROM OLD.status
        OR (NEW.status IN ('pending', 'approved')) IS NOT TRUE
      )
    THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NOT public.ebook_asset_is_owned('ebook-pdfs', NEW.pdf_path, NEW.seller_id)
    OR NOT public.ebook_asset_is_owned('ebook-covers', NEW.cover_path, NEW.seller_id)
  THEN
    RAISE EXCEPTION 'PDF atau kulit eBook tidak sah untuk penjual ini.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_ebook_asset_ownership()
  FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  ownership_rpc regprocedure := 'public.ebook_asset_is_owned(text,text,uuid)'::regprocedure;
  ownership_trigger regprocedure := 'public.enforce_ebook_asset_ownership()'::regprocedure;
BEGIN
  -- Pin the expected owner to the trusted Supabase migration role.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid IN (ownership_rpc, ownership_trigger)
      AND pg_catalog.pg_get_userbyid(p.proowner) <> 'postgres'
  ) OR pg_catalog.pg_has_role('anon', 'postgres', 'MEMBER')
    OR pg_catalog.pg_has_role('authenticated', 'postgres', 'MEMBER')
    OR pg_catalog.pg_has_role('service_role', 'postgres', 'MEMBER')
  THEN
    RAISE EXCEPTION 'Unexpected owner for SECURITY DEFINER eBook functions';
  END IF;

  IF pg_catalog.has_function_privilege('anon', ownership_rpc, 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', ownership_rpc, 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', ownership_rpc, 'EXECUTE')
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
      WHERE p.oid = ownership_rpc
        AND acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    )
  THEN
    RAISE EXCEPTION 'Unexpected EXECUTE privileges on ebook_asset_is_owned';
  END IF;
END;
$$;

CREATE TRIGGER enforce_ebook_asset_ownership
BEFORE INSERT OR UPDATE OF seller_id, pdf_path, cover_path, status ON public.ebooks
FOR EACH ROW
EXECUTE FUNCTION public.enforce_ebook_asset_ownership();

-- Abort rather than introducing a PDF access regression for existing eBooks.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.ebooks AS e
    WHERE NOT public.ebook_asset_is_owned('ebook-pdfs', e.pdf_path, e.seller_id)
       OR NOT public.ebook_asset_is_owned('ebook-covers', e.cover_path, e.seller_id)
  ) THEN
    RAISE EXCEPTION 'Existing eBook assets failed the ownership preflight';
  END IF;
END;
$$;

-- 0004 Edit



CREATE FUNCTION public.edit_ebook_draft(
  p_ebook_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_price text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seller_id uuid := auth.uid();
  -- Match the whitespace removed by JavaScript String.trim().
  v_whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  v_title text := pg_catalog.btrim(p_title, v_whitespace);
  v_category text := pg_catalog.btrim(p_category, v_whitespace);
  v_price numeric;
  v_ebook_id uuid;
BEGIN
  IF v_seller_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = v_seller_id AND p.role = 'seller'
  ) THEN
    RAISE EXCEPTION 'Hanya penjual yang diluluskan boleh edit draf eBook.'
      USING ERRCODE = '42501';
  END IF;

  IF v_title IS NULL OR pg_catalog.char_length(v_title) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Tajuk eBook mesti antara 1 hingga 200 aksara.'
      USING ERRCODE = '22023';
  END IF;

  IF v_category IS NULL OR v_category NOT IN (
    'Bisnes & Keusahawanan',
    'Kewangan',
    'Pendidikan',
    'Motivasi & Pembangunan Diri',
    'Agama & Kerohanian',
    'Kesihatan & Gaya Hidup',
    'Keluarga & Perhubungan',
    'Novel & Fiksyen',
    'Teknologi',
    'Lain-lain'
  ) THEN
    RAISE EXCEPTION 'Sila pilih kategori.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate the original format before a column type can round the price.
  IF p_price IS NULL OR p_price !~ '^[0-9]+([.][0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'Harga mesti dalam format perpuluhan dengan maksimum dua tempat perpuluhan.'
      USING ERRCODE = '22023';
  END IF;

  v_price := p_price::numeric;
  IF v_price < 5 THEN
    RAISE EXCEPTION 'Harga minimum eBook ialah RM5.'
      USING ERRCODE = '22023';
  END IF;

  -- Check ownership and draft status in the write, including after a concurrent change.
  UPDATE public.ebooks AS e
  SET title = v_title,
      description = pg_catalog.btrim(COALESCE(p_description, ''), v_whitespace),
      category = v_category,
      price = v_price
  WHERE e.id = p_ebook_id
    AND e.seller_id = v_seller_id
    AND e.status = 'draft'
  RETURNING e.id INTO v_ebook_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draf eBook tidak tersedia untuk diedit.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_ebook_id;
END;
$$;

ALTER FUNCTION public.edit_ebook_draft(uuid, text, text, text, text)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.edit_ebook_draft(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.edit_ebook_draft(uuid, text, text, text, text)
  TO authenticated;

DO $$
DECLARE
  draft_rpc pg_catalog.regprocedure :=
    'public.edit_ebook_draft(uuid,text,text,text,text)'::pg_catalog.regprocedure;
  authenticated_oid oid := 'authenticated'::pg_catalog.regrole;
BEGIN
  IF NOT pg_catalog.has_function_privilege('authenticated', draft_rpc, 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', draft_rpc, 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', draft_rpc, 'EXECUTE')
    OR pg_catalog.pg_has_role('authenticated', 'postgres', 'MEMBER')
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
      WHERE p.oid = draft_rpc
        AND acl.privilege_type = 'EXECUTE'
        AND acl.grantee NOT IN (p.proowner, authenticated_oid)
    )
  THEN
    RAISE EXCEPTION 'Unexpected EXECUTE privileges on edit_ebook_draft';
  END IF;
END;
$$;

-- 0005 Delete



-- Confirm that concurrent references are protected by existing foreign keys.
-- The baseline order_items schema is managed outside these migration files.
DO $$
DECLARE
  v_child pg_catalog.regclass;
BEGIN
  FOREACH v_child IN ARRAY ARRAY[
    'public.order_items'::pg_catalog.regclass,
    'public.seller_earnings'::pg_catalog.regclass
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint AS c
      JOIN pg_catalog.pg_attribute AS child
        ON child.attrelid = c.conrelid AND child.attname = 'ebook_id'
      JOIN pg_catalog.pg_attribute AS parent
        ON parent.attrelid = c.confrelid AND parent.attname = 'id'
      WHERE c.contype = 'f'
        AND c.conrelid = v_child
        AND c.confrelid = 'public.ebooks'::pg_catalog.regclass
        AND c.conkey = ARRAY[child.attnum]
        AND c.confkey = ARRAY[parent.attnum]
        AND c.convalidated
        AND c.confdeltype IN ('a', 'r')
    ) THEN
      RAISE EXCEPTION 'Expected a validated, non-cascading eBook foreign key on %', v_child;
    END IF;
  END LOOP;
END;
$$;

-- Existing rows have unknown status history and remain ineligible.
ALTER TABLE public.ebooks
  ADD COLUMN draft_delete_eligible boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.ebooks.draft_delete_eligible IS
  'True only for eBooks created as drafts after Phase D that have never left draft status.';

CREATE FUNCTION public.track_ebook_draft_delete_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.draft_delete_eligible := NEW.status IS NOT DISTINCT FROM 'draft';
  ELSE
    NEW.draft_delete_eligible := OLD.draft_delete_eligible
      AND OLD.status IS NOT DISTINCT FROM 'draft'
      AND NEW.status IS NOT DISTINCT FROM 'draft';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.track_ebook_draft_delete_eligibility()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER track_ebook_draft_delete_eligibility
  BEFORE INSERT OR UPDATE ON public.ebooks
  FOR EACH ROW EXECUTE FUNCTION public.track_ebook_draft_delete_eligibility();

CREATE FUNCTION public.delete_ebook_draft(p_ebook_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seller_id uuid := auth.uid();
  v_deleted_id uuid;
BEGIN
  IF v_seller_id IS NULL THEN
    RAISE EXCEPTION 'Hanya penjual yang diluluskan boleh memadam draf eBook.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.profiles AS p
  WHERE p.id = v_seller_id AND p.role = 'seller'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hanya penjual yang diluluskan boleh memadam draf eBook.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.ebooks AS e
  WHERE e.id = p_ebook_id
    AND e.seller_id = v_seller_id
    AND e.status = 'draft'
    AND e.draft_delete_eligible
    AND NOT EXISTS (
      SELECT 1 FROM public.order_items AS item WHERE item.ebook_id = e.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.seller_earnings AS earning WHERE earning.ebook_id = e.id
    )
  RETURNING e.id INTO v_deleted_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draf eBook tidak tersedia untuk dipadam.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_deleted_id;
END;
$$;

ALTER FUNCTION public.delete_ebook_draft(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.delete_ebook_draft(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_ebook_draft(uuid) TO authenticated;

DO $$
DECLARE
  v_rpc constant pg_catalog.regprocedure :=
    'public.delete_ebook_draft(uuid)'::pg_catalog.regprocedure;
  v_authenticated constant oid := 'authenticated'::pg_catalog.regrole;
BEGIN
  IF NOT pg_catalog.has_function_privilege('authenticated', v_rpc, 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', v_rpc, 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE')
    OR pg_catalog.pg_has_role('authenticated', 'postgres', 'MEMBER')
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
      WHERE p.oid = v_rpc
        AND acl.privilege_type = 'EXECUTE'
        AND acl.grantee NOT IN (p.proowner, v_authenticated)
    )
    OR pg_catalog.has_table_privilege('authenticated', 'public.ebooks', 'DELETE')
  THEN
    RAISE EXCEPTION 'Unexpected effective privileges for eBook draft deletion';
  END IF;
END;
$$;

-- 0006 status prerequisites and preservation

DO $$
DECLARE
  v_missing text;
  v_invalid text;
BEGIN
  SELECT string_agg(required.name, ', ' ORDER BY required.name)
  INTO v_missing
  FROM unnest(ARRAY[
    'enforce_ebook_asset_ownership',
    'enforce_ebook_price_before_write',
    'track_ebook_draft_delete_eligibility',
    'trg_prevent_sold_ebook_access_change'
  ]) AS required(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS t
    WHERE t.tgrelid = 'public.ebooks'::regclass
      AND t.tgname = required.name
      AND t.tgenabled IN ('O', 'A')
      AND NOT t.tgisinternal
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'E2A: trigger eBook hilang atau tidak aktif: %', v_missing;
  END IF;

  -- Match the legacy catalogue and checkout status predicate, then
  -- verify the checkout price rules and both Storage ownership checks.
  SELECT string_agg(e.id::text || ' (' || concat_ws(', ',
    CASE WHEN (e.price >= 5 AND e.price < 'Infinity'::numeric
      AND e.price = round(e.price, 2)) IS NOT TRUE THEN 'harga' END,
    CASE WHEN NOT public.ebook_asset_is_owned('ebook-pdfs', e.pdf_path, e.seller_id)
      THEN 'PDF' END,
    CASE WHEN NOT public.ebook_asset_is_owned('ebook-covers', e.cover_path, e.seller_id)
      THEN 'cover' END
  ) || ')', ', ' ORDER BY e.id)
  INTO v_invalid
  FROM public.ebooks AS e
  WHERE e.status = 'approved'
    AND ((e.price >= 5 AND e.price < 'Infinity'::numeric
      AND e.price = round(e.price, 2)) IS NOT TRUE
      OR NOT public.ebook_asset_is_owned('ebook-pdfs', e.pdf_path, e.seller_id)
      OR NOT public.ebook_asset_is_owned('ebook-covers', e.cover_path, e.seller_id));
  IF v_invalid IS NOT NULL THEN
    RAISE EXCEPTION 'E2A: backfill dihentikan. eBook approved tidak serasi: %', v_invalid;
  END IF;
END;
$$;

-- Check that table-level write grants have been constrained.
DO $$
DECLARE
  v_role text;
  v_privilege text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    FOREACH v_privilege IN ARRAY ARRAY['INSERT', 'UPDATE']
    LOOP
      IF pg_catalog.has_table_privilege(v_role, 'public.ebooks', v_privilege) THEN
        RAISE EXCEPTION 'E2A: % masih mempunyai hak % peringkat jadual pada public.ebooks. Semak grant sebelum meneruskan.',
          v_role, v_privilege;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

ALTER TABLE public.ebooks
  ADD COLUMN sale_status text NOT NULL DEFAULT 'unpublished',
  ADD COLUMN sales_blocked_at timestamptz,
  ADD COLUMN has_been_approved boolean,
  ADD CONSTRAINT ebooks_sale_status_values
    CHECK (sale_status IN ('published', 'unpublished', 'archived')),
  ADD CONSTRAINT ebooks_published_requires_approval
    CHECK (sale_status <> 'published'
      OR (status IS NOT DISTINCT FROM 'approved' AND sales_blocked_at IS NULL));

COMMENT ON COLUMN public.ebooks.has_been_approved IS
  'True once approval is proven, false for new never-approved rows, NULL for unknown legacy history.';
COMMENT ON COLUMN public.ebooks.sales_blocked_at IS
  'Non-sensitive sale block timestamp. Store actor and reason in a separate restricted audit table at cutover.';

DO $$
DECLARE
  v_before jsonb;
  v_after jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(e) - ARRAY['sale_status', 'sales_blocked_at',
    'has_been_approved'] ORDER BY e.id)
  INTO v_before FROM public.ebooks AS e;

  UPDATE public.ebooks
  SET sale_status = 'published', has_been_approved = true
  WHERE status = 'approved';

  SELECT jsonb_agg(to_jsonb(e) - ARRAY['sale_status', 'sales_blocked_at',
    'has_been_approved'] ORDER BY e.id)
  INTO v_after FROM public.ebooks AS e;

  IF v_before IS DISTINCT FROM v_after THEN
    RAISE EXCEPTION 'E2A: backfill mengubah kolum asal ebooks. Semak kesan sampingan trigger.';
  END IF;
END;
$$;

-- 0007 seller only

CREATE SCHEMA ebook_sale_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA ebook_sale_private FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION ebook_sale_private.require_actor(p_role text)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Tindakan ini tidak dibenarkan.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles AS p
  WHERE p.id = v_actor AND p.role::text = p_role
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tindakan ini tidak dibenarkan.' USING ERRCODE = '42501';
  END IF;
  RETURN v_actor;
END;
$$;

CREATE FUNCTION ebook_sale_private.change_sale(p_ebook_id uuid, p_action text)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_actor uuid := ebook_sale_private.require_actor('seller');
  v_ebook public.ebooks%ROWTYPE;
  v_next text;
BEGIN
  SELECT e.* INTO v_ebook FROM public.ebooks AS e
  WHERE e.id = p_ebook_id AND e.seller_id = v_actor
  FOR UPDATE;

  IF NOT FOUND OR v_ebook.status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'eBook tidak tersedia untuk tindakan ini.' USING ERRCODE = '42501';
  END IF;

  CASE
    WHEN p_action = 'unpublish' AND v_ebook.sale_status = 'published' THEN
      v_next := 'unpublished';
    WHEN p_action = 'publish' AND v_ebook.sale_status = 'unpublished' THEN
      IF v_ebook.sales_blocked_at IS NOT NULL
        OR (v_ebook.price >= 5 AND v_ebook.price < 'Infinity'::numeric
            AND v_ebook.price = round(v_ebook.price, 2)) IS NOT TRUE
        OR NOT public.ebook_asset_is_owned('ebook-pdfs', v_ebook.pdf_path, v_actor)
        OR NOT public.ebook_asset_is_owned('ebook-covers', v_ebook.cover_path, v_actor)
      THEN
        RAISE EXCEPTION 'eBook belum memenuhi syarat penerbitan.' USING ERRCODE = '23514';
      END IF;
      v_next := 'published';
    WHEN p_action = 'archive' AND v_ebook.sale_status IN ('published', 'unpublished') THEN
      v_next := 'archived';
    WHEN p_action = 'restore' AND v_ebook.sale_status = 'archived' THEN
      v_next := 'unpublished';
    ELSE
      RAISE EXCEPTION 'Peralihan status jualan tidak dibenarkan.' USING ERRCODE = '23514';
  END CASE;

  UPDATE public.ebooks
  SET sale_status = v_next, updated_at = clock_timestamp()
  WHERE id = p_ebook_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'eBook tidak tersedia untuk tindakan ini.' USING ERRCODE = '42501';
  END IF;
  RETURN p_ebook_id;
END;
$$;
CREATE FUNCTION public.unpublish_ebook(p_ebook_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT ebook_sale_private.change_sale(p_ebook_id, 'unpublish');
$$;

CREATE FUNCTION public.publish_ebook(p_ebook_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT ebook_sale_private.change_sale(p_ebook_id, 'publish');
$$;

CREATE FUNCTION public.archive_ebook(p_ebook_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT ebook_sale_private.change_sale(p_ebook_id, 'archive');
$$;

CREATE FUNCTION public.restore_archived_ebook(p_ebook_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT ebook_sale_private.change_sale(p_ebook_id, 'restore');
$$;

-- 0008 tested approval trigger only

CREATE FUNCTION public.sync_ebook_sale_on_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.has_been_approved := NEW.status IS NOT DISTINCT FROM 'approved';
    NEW.sale_status := 'unpublished';
    RETURN NEW;
  END IF;

  NEW.has_been_approved := CASE WHEN NEW.status IS NOT DISTINCT FROM 'approved'
    THEN true ELSE OLD.has_been_approved END;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  NEW.sales_blocked_at := OLD.sales_blocked_at;

  IF OLD.sale_status = 'archived' THEN
    NEW.sale_status := 'archived';
  ELSIF NEW.status = 'approved' THEN
    NEW.sale_status := 'unpublished';
    IF OLD.has_been_approved IS FALSE AND OLD.sale_status = 'unpublished'
      AND OLD.sales_blocked_at IS NULL
    THEN
      IF (NEW.price >= 5 AND NEW.price < 'Infinity'::numeric
        AND NEW.price = round(NEW.price, 2)) IS NOT TRUE
        OR NOT public.ebook_asset_is_owned('ebook-pdfs', NEW.pdf_path, NEW.seller_id)
        OR NOT public.ebook_asset_is_owned('ebook-covers', NEW.cover_path, NEW.seller_id)
      THEN
        RAISE EXCEPTION 'Harga atau aset eBook tidak sah untuk penerbitan automatik.' USING ERRCODE = '23514';
      END IF;
      NEW.sale_status := 'published';
    END IF;
  ELSIF NEW.sale_status = 'published' THEN
    NEW.sale_status := 'unpublished';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_ebook_sale_on_approval() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER sync_ebook_sale_on_approval
BEFORE INSERT OR UPDATE ON public.ebooks
FOR EACH ROW EXECUTE FUNCTION public.sync_ebook_sale_on_approval();


REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ebook_sale_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.unpublish_ebook(uuid),public.publish_ebook(uuid),
 public.archive_ebook(uuid),public.restore_archived_ebook(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
-- Require a closed ACL until checkout filtering is installed.
DO $guard$
BEGIN
 IF EXISTS (SELECT 1 FROM public.ebooks e FULL JOIN pg_temp.mk_original o ON e.id=o.id
   WHERE o.row_data IS DISTINCT FROM (to_jsonb(e) - ARRAY['draft_delete_eligible','sale_status','sales_blocked_at','has_been_approved'])
   OR e.draft_delete_eligible IS DISTINCT FROM false OR e.sales_blocked_at IS NOT NULL
   OR e.sale_status IS DISTINCT FROM CASE WHEN e.status='approved' THEN 'published' ELSE 'unpublished' END
   OR e.has_been_approved IS DISTINCT FROM CASE WHEN e.status='approved' THEN true ELSE NULL::boolean END)
 THEN RAISE EXCEPTION 'Original ebooks or new state mismatch'; END IF;
 IF EXISTS (SELECT 1 FROM pg_temp.mk_protected b WHERE
 b.orders_n <> (SELECT count(*) FROM public.orders) OR
 b.items_n <> (SELECT count(*) FROM public.order_items) OR
 b.earnings_n <> (SELECT count(*) FROM public.seller_earnings) OR
 b.policies IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
 FROM pg_policy p WHERE polrelid='public.ebooks'::regclass))
 THEN RAISE EXCEPTION 'Protected data or policies changed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p WHERE (p.pronamespace='ebook_sale_private'::regnamespace OR
 (p.pronamespace='public'::regnamespace AND p.proname IN
 ('publish_ebook','unpublish_ebook','archive_ebook','restore_archived_ebook')))
 AND (has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE')
 OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'Premature sale management grant'; END IF;
END;
$guard$;

-- Preserve the existing signature, ownership and grants. No new overload.
DO $guard$
BEGIN
 IF to_regprocedure('public.create_checkout_order(uuid[])') IS NULL
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
     AND proname='create_checkout_order') <> 1
 OR NOT has_function_privilege('authenticated','public.create_checkout_order(uuid[])','EXECUTE')
 OR has_function_privilege('anon','public.create_checkout_order(uuid[])','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected checkout interface or grants'; END IF;
END;
$guard$;

-- BEGIN CHECKOUT RPC
CREATE OR REPLACE FUNCTION public.create_checkout_order(
  p_ebook_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_buyer_id uuid;
  v_order_id uuid;
  v_total numeric(10,2);
  v_count integer;
  v_valid_count integer;
BEGIN
  v_buyer_id := auth.uid();

  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Sila log masuk dahulu.';
  END IF;

  IF p_ebook_ids IS NULL
     OR cardinality(p_ebook_ids) = 0
     OR cardinality(p_ebook_ids) > 20 THEN
    RAISE EXCEPTION
      'Troli mesti mempunyai 1 hingga 20 eBook.';
  END IF;

  SELECT count(DISTINCT item.ebook_id)
  INTO v_count
  FROM unnest(p_ebook_ids) AS item(ebook_id);

  IF v_count <> cardinality(p_ebook_ids) THEN
    RAISE EXCEPTION
      'Troli mengandungi ID kosong atau eBook berulang.';
  END IF;

  -- Kunci rekod supaya harga dan status tidak berubah
  -- antara pengiraan jumlah dan penyimpanan item.
  PERFORM e.id
  FROM public.ebooks e
  WHERE e.id = ANY(p_ebook_ids)
  ORDER BY e.id
  FOR SHARE;

  SELECT count(*), coalesce(sum(e.price), 0)
  INTO v_valid_count, v_total
  FROM public.ebooks e
  WHERE e.id = ANY(p_ebook_ids)
    AND e.status = 'approved'
    AND e.sale_status = 'published'
    AND e.sales_blocked_at IS NULL
    AND e.price >= 5
    AND e.price < 'Infinity'::numeric
    AND e.price = round(e.price, 2);

  IF v_valid_count <> v_count THEN
    RAISE EXCEPTION
      'Ada eBook yang tidak tersedia atau harganya tidak sah. Harga minimum setiap eBook ialah RM5.';
  END IF;

  INSERT INTO public.orders (
    buyer_id,
    total_amount,
    status
  )
  VALUES (
    v_buyer_id,
    v_total,
    'pending'
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id,
    ebook_id,
    price_at_purchase
  )
  SELECT
    v_order_id,
    e.id,
    e.price
  FROM public.ebooks e
  WHERE e.id = ANY(p_ebook_ids)
    AND e.status = 'approved'
    AND e.sale_status = 'published'
    AND e.sales_blocked_at IS NULL
    AND e.price >= 5
    AND e.price < 'Infinity'::numeric
    AND e.price = round(e.price, 2);

  RETURN v_order_id;
END;
$function$;
-- END CHECKOUT RPC

-- Seller actions from the existing dashboard. Do not alter buyer access policies.
GRANT EXECUTE ON FUNCTION public.unpublish_ebook(uuid), public.publish_ebook(uuid),
 public.archive_ebook(uuid), public.restore_archived_ebook(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
ROLLBACK;
