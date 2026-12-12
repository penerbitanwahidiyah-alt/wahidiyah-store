export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
}

let items: ToastItem[] = [];
let listeners: ((items: ToastItem[]) => void)[] = [];
let nextId = 1;

function emit() {
  listeners.forEach((listener) => listener([...items]));
}

export function subscribeToasts(listener: (items: ToastItem[]) => void): () => void {
  listeners.push(listener);
  listener([...items]);

  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

export function showToast(type: ToastType, message: string) {
  const id = nextId++;

  items = [...items, { id, type, message }];
  emit();

  setTimeout(() => {
    dismissToast(id);
  }, 4000);
}

export function dismissToast(id: number) {
  items = items.filter((item) => item.id !== id);
  emit();
}

/** Mengosongkan semua toast (dipakai pengujian agar tidak bocor antar test). */
export function clearToasts() {
  items = [];
  emit();
}
