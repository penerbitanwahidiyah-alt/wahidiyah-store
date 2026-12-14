import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';
import { clearToasts } from './src/lib/toast';
import { resetOfflineDbForTests } from './src/offline/db';

afterEach(async () => {
  clearToasts();
  await resetOfflineDbForTests();
});
