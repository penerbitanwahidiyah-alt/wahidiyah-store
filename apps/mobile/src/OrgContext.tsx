import React, { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import type { OrgCode, Range } from './services/api';

interface Ctx {
  org: OrgCode;
  setOrg: (o: OrgCode) => void;
  range: Range;
  setRange: (r: Range) => void;
}
const C = createContext<Ctx | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const [org, setOrg] = useState<OrgCode>(null);
  const [range, setRange] = useState<Range>('today');
  return <C.Provider value={{ org, setOrg, range, setRange }}>{children}</C.Provider>;
}
export function useOrg(): Ctx {
  const v = useContext(C);
  if (!v) throw new Error('useOrg harus di dalam OrgProvider');
  return v;
}
