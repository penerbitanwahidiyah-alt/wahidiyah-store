// Membuat Super Admin pertama (sekali jalan). Tidak ada kredensial di repositori.
// Pemakaian (nilai dari environment, bukan argumen baris perintah):
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   SUPER_ADMIN_EMAIL=... SUPER_ADMIN_NAME="..." SUPER_ADMIN_PASSWORD=... \
//   node scripts/create-super-admin.mjs
// Setelah login pertama, ganti kata sandi. Jangan simpan service_role di berkas yang di-commit.

const need = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPER_ADMIN_EMAIL',
  'SUPER_ADMIN_NAME',
  'SUPER_ADMIN_PASSWORD',
];
const missing = need.filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error(`Environment belum lengkap: ${missing.join(', ')}`);
  process.exit(2);
}

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_NAME,
  SUPER_ADMIN_PASSWORD,
} = process.env;
if (SUPER_ADMIN_PASSWORD.length < 10 || SUPER_ADMIN_PASSWORD.length > 72) {
  console.error('Kata sandi harus 10 sampai 72 karakter.');
  process.exit(2);
}

const headers = {
  apikey: SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};
const base = SUPABASE_URL.replace(/\/$/, '');
const email = SUPER_ADMIN_EMAIL.trim().toLowerCase();

const authRes = await fetch(`${base}/auth/v1/admin/users`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    password: SUPER_ADMIN_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: SUPER_ADMIN_NAME },
  }),
});
if (!authRes.ok) {
  console.error(`Gagal membuat akun auth (HTTP ${authRes.status}).`);
  process.exit(1);
}
const user = await authRes.json();

const profileRes = await fetch(`${base}/rest/v1/profiles`, {
  method: 'POST',
  headers: { ...headers, Prefer: 'return=minimal' },
  body: JSON.stringify({ id: user.id, email, full_name: SUPER_ADMIN_NAME, role: 'super_admin' }),
});
if (!profileRes.ok) {
  // Kompensasi: hapus akun auth agar tidak ada akun tanpa profil.
  await fetch(`${base}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers });
  console.error(`Gagal membuat profil (HTTP ${profileRes.status}); akun auth dibatalkan.`);
  process.exit(1);
}
console.log(`Super Admin dibuat: ${email} (id ${user.id}). Segera ganti kata sandi.`);
