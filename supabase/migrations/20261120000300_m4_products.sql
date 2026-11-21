-- Milestone 4: kategori dan produk per organisasi (PROD-1..7), bucket gambar produk.
-- stock_qty hanya boleh diubah RPC (Milestone 5/6): tidak ada hak INSERT/UPDATE kolom itu untuk klien.
-- Tidak ada hak DELETE sama sekali (produk dan kategori dinonaktifkan, bukan dihapus).

-- ---------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null,
  is_active boolean not null default true,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint categories_name_valid check (length(trim(name)) between 1 and 80),
  -- Diperlukan agar products dapat memastikan kategori berasal dari organisasi yang sama.
  constraint categories_id_org_key unique (id, organization_id)
);
create unique index categories_org_name_key on public.categories (organization_id, lower(name));

-- ---------------------------------------------------------------------------
-- products
-- ---------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  category_id uuid,
  name text not null,
  price numeric(14, 2) not null,
  image_path text,
  is_active boolean not null default true,
  stock_qty integer not null default 0,
  low_stock_threshold integer,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_name_valid check (length(trim(name)) between 1 and 120),
  constraint products_price_nonneg check (price >= 0),
  constraint products_threshold_nonneg check (low_stock_threshold is null or low_stock_threshold >= 0),
  constraint products_image_in_org_folder
    check (image_path is null or image_path like organization_id::text || '/%'),
  -- MATCH SIMPLE: bila category_id null, tidak diperiksa; bila terisi, harus kategori organisasi yang sama.
  constraint products_category_same_org
    foreign key (category_id, organization_id) references public.categories (id, organization_id)
);
create unique index products_org_name_key on public.products (organization_id, lower(name));
create index products_org_active_name_idx on public.products (organization_id, is_active, lower(name));
create index products_org_category_idx on public.products (organization_id, category_id);
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.categories force row level security;
alter table public.products enable row level security;
alter table public.products force row level security;

create policy categories_select on public.categories
  for select to authenticated using (public.can_view_org(organization_id));
create policy categories_insert on public.categories
  for insert to authenticated with check (public.has_perm(organization_id, 'product.manage'));
create policy categories_update on public.categories
  for update to authenticated
  using (public.has_perm(organization_id, 'product.manage'))
  with check (public.has_perm(organization_id, 'product.manage'));

create policy products_select on public.products
  for select to authenticated using (public.can_view_org(organization_id));
create policy products_insert on public.products
  for insert to authenticated with check (public.has_perm(organization_id, 'product.manage'));
create policy products_update on public.products
  for update to authenticated
  using (public.has_perm(organization_id, 'product.manage'))
  with check (public.has_perm(organization_id, 'product.manage'));

-- ---------------------------------------------------------------------------
-- Hak akses tabel (tanpa DELETE; stock_qty, organization_id, created_by tidak dapat ditulis klien)
-- ---------------------------------------------------------------------------
revoke all on public.categories, public.products from public, anon, authenticated;
grant select on public.categories, public.products to authenticated;
grant insert (organization_id, name, is_active) on public.categories to authenticated;
grant update (name, is_active) on public.categories to authenticated;
grant insert (organization_id, category_id, name, price, image_path, is_active, low_stock_threshold)
  on public.products to authenticated;
grant update (category_id, name, price, image_path, is_active, low_stock_threshold)
  on public.products to authenticated;

-- ---------------------------------------------------------------------------
-- Audit perubahan katalog (harga memengaruhi pendapatan, jadi harus terlacak)
-- ---------------------------------------------------------------------------
create function public.audit_categories_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('category.create', new.organization_id, 'category', new.id::text, null,
      jsonb_build_object('name', new.name, 'is_active', new.is_active));
  elsif new.name is distinct from old.name or new.is_active is distinct from old.is_active then
    perform public.write_audit('category.update', new.organization_id, 'category', new.id::text,
      jsonb_build_object('name', old.name, 'is_active', old.is_active),
      jsonb_build_object('name', new.name, 'is_active', new.is_active));
  end if;
  return new;
end;
$$;

create function public.audit_products_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('product.create', new.organization_id, 'product', new.id::text, null,
      jsonb_build_object('name', new.name, 'price', new.price, 'category_id', new.category_id,
                         'is_active', new.is_active));
  elsif new.name is distinct from old.name
     or new.price is distinct from old.price
     or new.category_id is distinct from old.category_id
     or new.is_active is distinct from old.is_active
     or new.low_stock_threshold is distinct from old.low_stock_threshold
     or new.image_path is distinct from old.image_path then
    perform public.write_audit('product.update', new.organization_id, 'product', new.id::text,
      jsonb_build_object('name', old.name, 'price', old.price, 'category_id', old.category_id,
                         'is_active', old.is_active, 'low_stock_threshold', old.low_stock_threshold,
                         'image_path', old.image_path),
      jsonb_build_object('name', new.name, 'price', new.price, 'category_id', new.category_id,
                         'is_active', new.is_active, 'low_stock_threshold', new.low_stock_threshold,
                         'image_path', new.image_path));
  end if;
  return new;
end;
$$;

create trigger categories_audit
  after insert or update on public.categories
  for each row execute function public.audit_categories_change();
create trigger products_audit
  after insert or update on public.products
  for each row execute function public.audit_products_change();

-- ---------------------------------------------------------------------------
-- Storage: bucket privat product-images, path wajib "<organization_id>/<berkas>"
-- ---------------------------------------------------------------------------
-- Mengembalikan id organisasi bila folder pertama path = id organisasi yang ada; selain itu null.
-- Tidak ada cast teks ke uuid (aman terhadap path sembarang).
create function public.path_org(p_path text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.id from public.organizations o where o.id::text = split_part(p_path, '/', 1);
$$;
revoke execute on function public.path_org(text) from public, anon;
grant execute on function public.path_org(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy product_images_select on storage.objects
  for select to authenticated
  using (bucket_id = 'product-images' and public.can_view_org(public.path_org(name)));

create policy product_images_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    and public.path_org(name) is not null
    and public.has_perm(public.path_org(name), 'product.manage')
  );

create policy product_images_update on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and public.has_perm(public.path_org(name), 'product.manage'))
  with check (
    bucket_id = 'product-images'
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    and public.path_org(name) is not null
    and public.has_perm(public.path_org(name), 'product.manage')
  );

create policy product_images_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and public.has_perm(public.path_org(name), 'product.manage'));
