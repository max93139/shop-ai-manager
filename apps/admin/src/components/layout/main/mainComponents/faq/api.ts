import { useEffect, useMemo, useState } from 'react';
import { FaqApiError, latestOnly } from '@/utils/faqForm';

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export async function faqRequest<T = unknown>(path: string, method = 'GET', body?: object): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
  const res = await fetch(`${apiUrl}${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new FaqApiError(res.status, await res.json().catch(() => null));
  return res.json();
}

/** `items` is null until the first successful load, so a failure is never mistaken for an empty list. */
export function useFaqList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useMemo(
    () =>
      latestOnly(
        () => {
          setFailed(false);
          return faqRequest<T[]>(path);
        },
        setItems,
        () => setFailed(true),
      ),
    [path],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  return { items, failed, reload };
}
