/**
 * An id, shown only while "Show ids" is on (#359, lib/showIds.ts): names
 * everywhere by default. Marked `data-advanced`, where the admin crawl lets an
 * id be an id.
 */

import { useShowIds } from '../../lib/showIds';

export function ShownId({ id, className }: { id: string | null | undefined; className?: string }) {
  const on = useShowIds();
  if (!on || !id) return null;
  return <code className={['hda-id', className ?? ''].filter(Boolean).join(' ')} data-advanced="" data-shown-id="" dir="ltr">{id}</code>;
}
