import { toDecimalString } from '@wahidiyah/shared';
import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Input, MoneyInput, Skeleton } from '../../components/ui';
import { ForbiddenPage } from '../../app/pages';
import { validateImageFile } from '../../lib/image';
import { priceToMinor } from '../../lib/price';
import {
  createProduct,
  getProduct,
  listCategories,
  signedImageUrls,
  updateProduct,
  uploadProductImage,
} from '../../services/products';
import type { CategoryRow } from '../../services/products';
import { useCatalogAccess } from './useOrgGuard';

interface FormErrors {
  name?: string;
  price?: string;
  image?: string;
  form?: string;
}

/** W-05. Stok awal tidak diisi di sini: stok dikelola lewat Inventori agar tercatat sebagai pergerakan stok. */
export function ProductFormPage() {
  const { id } = useParams();
  const isEdit = id !== undefined;
  const navigate = useNavigate();
  const { orgId, orgCode, canManage } = useCatalogAccess();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!orgId || !canManage) return;
    let cancelled = false;
    (async () => {
      const cats = await listCategories(orgId);
      if (cancelled) return;
      if (!cats.ok) {
        setLoadError(cats.message);
        return setLoading(false);
      }
      setCategories(cats.categories);
      if (isEdit) {
        const res = await getProduct(id);
        if (cancelled) return;
        if (!res.ok) setLoadError(res.message);
        else if (!res.product || res.product.organization_id !== orgId)
          setLoadError('Produk tidak ditemukan.');
        else {
          const p = res.product;
          setName(p.name);
          setCategoryId(p.category_id ?? '');
          setPrice(priceToMinor(p.price));
          setIsActive(p.is_active);
          setImagePath(p.image_path);
          if (p.image_path)
            setImagePreview((await signedImageUrls([p.image_path]))[p.image_path] ?? null);
        }
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId, canManage, isEdit, id]);

  if (!canManage || !orgId) return <ForbiddenPage />;

  function onPickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const invalid = validateImageFile(file);
    if (invalid) {
      setErrors((prev) => ({ ...prev, image: invalid }));
      return;
    }
    setErrors((prev) => ({ ...prev, image: undefined }));
    setNewFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !orgId) return;
    const next: FormErrors = {};
    if (name.trim().length === 0) next.name = 'Nama produk wajib diisi.';
    else if (name.trim().length > 120) next.name = 'Nama produk maksimal 120 karakter.';
    if (price < 0) next.price = 'Harga tidak boleh negatif.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    let finalPath = imagePath;
    if (newFile) {
      const up = await uploadProductImage(orgId, newFile);
      if (!up.ok) {
        setBusy(false);
        return setErrors({ image: up.message });
      }
      finalPath = up.path;
    }
    const input = {
      category_id: categoryId === '' ? null : categoryId,
      name: name.trim(),
      price: toDecimalString(price),
      image_path: finalPath,
      is_active: isActive,
    };
    const res = isEdit ? await updateProduct(id, input) : await createProduct(orgId, input);
    setBusy(false);
    if (res.ok) navigate('/produk');
    else setErrors({ form: res.message });
  }

  if (loading) return <Skeleton className="h-64 max-w-xl" />;
  if (loadError) {
    return (
      <div
        role="alert"
        className="max-w-xl rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
      >
        {loadError}{' '}
        <Link className="underline" to="/produk">
          Kembali ke daftar
        </Link>
      </div>
    );
  }

  const selectableCategories = categories.filter((c) => c.is_active || c.id === categoryId);

  return (
    <div className="max-w-xl">
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/produk">
          Produk
        </Link>{' '}
        / {isEdit ? 'Ubah produk' : 'Produk baru'}
      </nav>
      <h1 className="mb-6 text-h1">{isEdit ? 'Ubah Produk' : 'Produk Baru'}</h1>
      <Card>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <Input
            label="Nama produk *"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <label className="flex flex-col gap-1 text-caption">
            Kategori
            <select
              className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Tanpa kategori</option>
              {selectableCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.is_active ? '' : ' (nonaktif)'}
                </option>
              ))}
            </select>
          </label>
          <MoneyInput
            label="Harga jual *"
            value={price}
            onChange={setPrice}
            error={errors.price}
            hint={isEdit ? 'Perubahan harga tidak mengubah transaksi lama.' : undefined}
          />
          <fieldset className="flex flex-col gap-1">
            <legend className="text-caption">Status</legend>
            <label className="flex items-center gap-2 text-body">
              <input
                type="radio"
                name="status"
                checked={isActive}
                onChange={() => setIsActive(true)}
              />{' '}
              Aktif
            </label>
            <label className="flex items-center gap-2 text-body">
              <input
                type="radio"
                name="status"
                checked={!isActive}
                onChange={() => setIsActive(false)}
              />{' '}
              Nonaktif (tidak muncul di kasir)
            </label>
          </fieldset>
          <div className="flex flex-col gap-2">
            <label htmlFor="product-image" className="text-caption">
              Gambar (JPG, PNG, atau WebP, maksimal 2 MB)
            </label>
            {imagePreview ? (
              <img
                src={imagePreview}
                alt="Pratinjau gambar produk"
                className="h-24 w-24 rounded-md object-cover"
              />
            ) : null}
            <input
              id="product-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={onPickFile}
            />
            {imagePath || newFile ? (
              <div>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setImagePath(null);
                    setNewFile(null);
                    setImagePreview(null);
                  }}
                >
                  Hapus gambar
                </Button>
              </div>
            ) : null}
            {errors.image ? (
              <p role="alert" className="text-caption text-danger">
                {errors.image}
              </p>
            ) : null}
          </div>
          <p className="text-caption text-ink-muted">
            Organisasi: {orgCode} (mengikuti organisasi yang dipilih).
          </p>
          {errors.form ? (
            <p role="alert" className="text-caption text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => navigate('/produk')}>
              Batal
            </Button>
            <Button type="submit" loading={busy}>
              Simpan
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
