import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { clearToasts } from './src/lib/toast';

afterEach(() => clearToasts());
