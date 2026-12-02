'use client';

import { useEffect } from 'react';

interface SpotnoteMountProps {
  /** Pass true only when the signed-in user is allowed by the host app's admin setting. */
  enabled: boolean;
  /** Optional build identifier (defaults to NEXT_PUBLIC_APP_BUILD). */
  build?: string;
  /** Optional widget locale (defaults to pt-BR). */
  locale?: 'pt-BR' | 'en';
}

export function SpotnoteMount({ enabled, build, locale = 'pt-BR' }: SpotnoteMountProps) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    void import('@fonchaves/spotnote-widget');
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  return (
    <spotnote-widget
      endpoint="/api/spotnote"
      build={build ?? process.env.NEXT_PUBLIC_APP_BUILD ?? ''}
      locale={locale}
    />
  );
}
