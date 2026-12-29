/**
 * An address and its port as two fields (#366): what Android's wireless
 * debugging shows as "192.0.2.40:37123", typed with a keyboard that fits each
 * part. A phone's number pad has no colon (an iPhone's "decimal" pad is digits
 * and a dot), and a keyboard that has one (`url`) opens on letters. So the
 * address takes the number pad with its dot, the port the plain number pad,
 * and the colon is drawn between them.
 *
 * The value stays one string, "host:port" (or just "host"), so whatever reads
 * it (parseAddress) is unchanged. An address pasted whole, colon and port and
 * all, goes into both fields.
 */

import { Input } from './ad';
import { t } from '../../../src/core/i18n.js';

/** "192.0.2.40:37123" → ["192.0.2.40", "37123"]; no colon: no port. */
export function splitAddress(value: string): [string, string] {
  const at = value.lastIndexOf(':');
  return at < 0 ? [value, ''] : [value.slice(0, at), value.slice(at + 1)];
}

/** The one string again: no port, no colon. */
export function joinAddress(host: string, port: string): string {
  return port ? `${host}:${port}` : host;
}

export function AddressPort({ value, onChange, label, hostPlaceholder, portPlaceholder }: {
  value: string;
  onChange: (next: string) => void;
  /** The field's own label ("IP address & Port"), for each part's name. */
  label: string;
  hostPlaceholder: string;
  portPlaceholder: string;
}) {
  const [host, port] = splitAddress(value);
  return (
    <span className="flex items-center gap-xs" role="group" aria-label={label}>
      <Input
        mono
        inputMode="decimal"
        autoCapitalize="off"
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1"
        aria-label={t('admin.pair.address.host', { field: label })}
        value={host}
        placeholder={hostPlaceholder}
        // Pasted whole ("192.0.2.40:37123"): both parts at once.
        onChange={(event) => onChange(event.target.value.includes(':') ? event.target.value.trim() : joinAddress(event.target.value, port))}
      />
      <span aria-hidden="true" className="font-mono text-ink-2">:</span>
      <Input
        mono
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={5}
        className="w-24 flex-none"
        aria-label={t('admin.pair.address.port', { field: label })}
        value={port}
        placeholder={portPlaceholder}
        onChange={(event) => onChange(joinAddress(host, event.target.value.replace(/\D/g, '')))}
      />
    </span>
  );
}
