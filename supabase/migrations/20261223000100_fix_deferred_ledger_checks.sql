-- Perbaikan: pemeriksaan buku besar yang tertunda (DEFERRABLE INITIALLY DEFERRED) harus melihat semua baris.
--
-- Di PostgreSQL 17 ke bawah, trigger tertunda dijalankan saat COMMIT dengan peran yang aktif saat itu
-- (authenticated), sehingga tunduk pada RLS. Kasir tanpa finance.view tidak dapat membaca
-- cash_transactions, akibatnya pemeriksaan membandingkan NULL dengan 0 dan menolak penjualan yang sah
-- (ALLOCATION_MISMATCH). PostgreSQL 18 menjalankan trigger dengan peran saat baris ditulis, sehingga
-- masalah ini tidak terlihat di sana.
--
-- Rollback: alter function ... security invoker.
alter function public.check_cash_allocation_sum() security definer;
alter function public.check_transaction_total() security definer;
