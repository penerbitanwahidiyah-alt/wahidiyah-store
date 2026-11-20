-- Uji asap pgTAP: memastikan basis data lokal dan pgTAP berjalan di CI.
-- Uji RLS, constraint, dan RPC ditambahkan bersama migrasinya mulai Milestone 2.
begin;
select plan(1);
select ok(true, 'pgTAP berjalan');
select * from finish();
rollback;
