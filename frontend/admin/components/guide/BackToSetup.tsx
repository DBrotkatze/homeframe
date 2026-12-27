/**
 * The way back into the guided setup from a page it sent somebody to (#332).
 *
 * First screen opens the page that adds a screen; the guide is full screen and
 * that page is not, so without this the person setting up has no way back but
 * the address bar. The guide notes where it sent them (this tab only, for this
 * session), and Add a screen shows "Back to setup" while the note stands.
 */

import { ArrowLeft } from 'lucide-react';

import { t } from '../../../src/core/i18n.js';

const KEY = 'homeframe.guide.return';

/** Called as the guide sends somebody off to add a screen. */
export function rememberGuide(): void {
  try {
    window.sessionStorage.setItem(KEY, '1');
  } catch {
    /* private mode: no way back is shown, as before */
  }
}

/** Whether a page was opened from the guide. */
export function fromGuide(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Back in the guide: the note has done its job. */
export function forgetGuide(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept, nothing to clear */
  }
}

export function BackToSetup() {
  if (!fromGuide()) return null;
  return (
    <a className="hda-back" href="#/settings/guide">
      <ArrowLeft className="hda-flip-rtl" aria-hidden="true" />
      {t('admin.guide.backToSetup')}
    </a>
  );
}
