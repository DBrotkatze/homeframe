/**
 * What the status board says (backend core/dependency_status.py), in the
 * admin's language (#332).
 *
 * A status carries its English (`message`, `fix`) and, from a server that
 * knows them, word ids (`message_id`, `fix_id`: `admin.status.*`) with the
 * values that go in them (`params`). A value is put in as it is, a list is
 * joined the language's way ("A, B and C"), and `{ id, params }` is a word of
 * its own (a list of those too). An id no catalog holds (a newer server), or
 * an older server with no id, says the server's English; so does an error a
 * library gave, which has no id.
 */

import { formatList, hasMessage, t } from '../../src/core/i18n.js';

/** The words of one status, as the server sends them. */
export interface StatusWords {
  message?: string;
  fix?: string;
  message_id?: string;
  fix_id?: string;
  params?: Record<string, unknown>;
}

interface Word { id: string; params?: Record<string, unknown> }

const isWord = (value: unknown): value is Word =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as Word).id === 'string';

/** A param as it goes in a sentence, or null when a word in it has no catalog yet. */
function resolve(value: unknown): unknown {
  if (isWord(value)) return say(value.id, value.params);
  if (Array.isArray(value)) {
    const items = value.map(resolve);
    return items.some((item) => item === null) ? null : formatList(items.map(String));
  }
  return value;
}

function say(id: string, params: Record<string, unknown> = {}): string | null {
  if (!hasMessage(id)) return null;
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    const found = resolve(value);
    if (found === null) return null;
    values[key] = found;
  }
  return t(id, values) || null;
}

/** The sentence `id` with `params` in it, or `english` when it cannot be said. */
export function statusText(id: string | undefined, params: Record<string, unknown> | undefined, english: string): string {
  return (id && say(id, params)) || english;
}

export function statusMessage(status: StatusWords): string {
  return statusText(status.message_id, status.params, status.message ?? '');
}

export function statusFix(status: StatusWords): string {
  return statusText(status.fix_id, status.params, status.fix ?? '');
}
