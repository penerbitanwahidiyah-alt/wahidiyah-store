import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App', () => {
  it('menampilkan halaman fondasi dan format rupiah dari paket shared', () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Wahidiyah Store' })).toBeInTheDocument();
    expect(screen.getByText('Rp150.000')).toBeInTheDocument();
  });
});
