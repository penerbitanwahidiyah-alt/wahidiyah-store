-- =============================================================================
-- Seed Wahidiyah Store (dijalankan oleh `supabase db reset`, TIDAK oleh `supabase db push`).
--
-- Isi:
--   Konfigurasi awal (organisasi BTWP dan BUWP, sumber dana, kategori pengeluaran, visibility_settings)
--   berasal dari MIGRASI, bukan dari berkas ini.
--
--   Berkas ini hanya menambahkan DATA CONTOH untuk PENGEMBANGAN LOKAL dan staging:
--   4 kategori dan 6 produk dummy untuk organisasi BTWP, MBSW, dan BUWP.
--   JANGAN dijalankan terhadap basis data produksi (mis. `supabase db reset --linked`).
--
-- Sifat:
--   - Idempoten: ON CONFLICT DO NOTHING; boleh dijalankan berulang tanpa duplikat dan tanpa
--     menimpa harga atau nama yang sudah Anda ubah.
--   - Hanya organisasi yang SUDAH ADA yang diisi (organisasi yang belum ada, mis. MBSW, dilewati
--     tanpa galat dan tidak dibuat otomatis).
--   - created_by diambil dari public.profiles (Super Admin aktif lebih dulu, lalu akun aktif lain).
--     Bila belum ada akun sama sekali, tidak ada yang diisi; buat Super Admin pertama lalu jalankan ulang:
--       psql "$DATABASE_URL" -f supabase/seed.sql
--   - Stok produk dibiarkan 0: stok hanya boleh berubah lewat buku besar (adjust_stock).
-- =============================================================================

-- 4 kategori per organisasi
with actor as (
  select p.id
    from public.profiles p
   where p.is_active
   order by (p.role = 'super_admin') desc, p.created_at
   limit 1
), orgs as (
  select o.id
    from public.organizations o
   where o.code in ('BTWP', 'MBSW', 'BUWP')
), cats(name) as (
  values ('Makanan'), ('Minuman'), ('Snack'), ('Merchandise')
)
insert into public.categories (organization_id, name, created_by)
select orgs.id, cats.name, actor.id
  from orgs
 cross join cats
 cross join actor
on conflict do nothing;

-- 6 produk per organisasi
with actor as (
  select p.id
    from public.profiles p
   where p.is_active
   order by (p.role = 'super_admin') desc, p.created_at
   limit 1
), orgs as (
  select o.id
    from public.organizations o
   where o.code in ('BTWP', 'MBSW', 'BUWP')
), items(name, price, category) as (
  values
    ('Nasi Kotak', 25000, 'Makanan'),
    ('Air Mineral 600 ml', 4000, 'Minuman'),
    ('Kopi Susu', 12000, 'Minuman'),
    ('Keripik Singkong', 8000, 'Snack'),
    ('Kaos Event', 85000, 'Merchandise'),
    ('Stiker Pack', 10000, 'Merchandise')
)
insert into public.products (organization_id, category_id, name, price, created_by)
select orgs.id, c.id, items.name, items.price, actor.id
  from orgs
 cross join items
 cross join actor
  left join public.categories c
    on c.organization_id = orgs.id and lower(c.name) = lower(items.category)
on conflict do nothing;
