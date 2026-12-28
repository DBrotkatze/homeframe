import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useReducer } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { onWords, registerCatalog, registerEnglishParts, t } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { Button, Table } from './ad';

registerCatalog('en', adminWords);

describe('a findable button (waits on a field before it)', () => {
  it('stays in the Tab order, says it is unavailable, and refuses the press', () => {
    const press = vi.fn();
    render(<Button findable disabled onClick={press}>Find the screen</Button>);
    const button = screen.getByRole('button', { name: 'Find the screen' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
  });

  it('acts as any button once it may', () => {
    const press = vi.fn();
    render(<Button findable onClick={press}>Create</Button>);
    const button = screen.getByRole('button', { name: 'Create' });
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(button);
    expect(press).toHaveBeenCalledOnce();
  });

  it('a plain disabled button is still disabled', () => {
    render(<Button disabled>Save</Button>);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('a table wider than its box', () => {
  it('its box takes the focus as a named region', () => {
    const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(900);
    const box = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    try {
      const { container } = render(
        <Table aria-label="Screens"><tbody><tr><td>Hall</td></tr></tbody></Table>,
      );
      const wrap = container.querySelector('.hda-table-wrap') as HTMLElement;
      expect(wrap.tabIndex).toBe(0);
      expect(wrap.getAttribute('role')).toBe('region');
      expect(wrap.getAttribute('aria-label')).toBe('Screens, scrolls sideways');
    } finally {
      wide.mockRestore();
      box.mockRestore();
    }
  });
});

describe('a table opened before its words arrive', () => {
  it('labels its cells with the heads once the words are in (#357)', async () => {
    // A page opened directly: its English part is still on its way, so its
    // heads say nothing at first, and the phone-width cards' labels with them.
    let arrive: (words: Record<string, string>) => void = () => {};
    const words = new Promise<Record<string, string>>((resolve) => { arrive = resolve; });
    registerEnglishParts({ '../i18n/en/admin/late357.json': () => words });
    function Page() {
      const [, redraw] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        const stop = onWords(() => redraw());
        return () => { stop(); };
      }, []);
      return (
        <Table>
          <thead><tr><th>{t('admin.late357.who')}</th><th>{t('admin.late357.may')}</th></tr></thead>
          <tbody><tr><td>Sam</td><td>Yes</td></tr></tbody>
        </Table>
      );
    }
    const { container } = render(<Page />);
    const cells = () => [...container.querySelectorAll('tbody td')].map((cell) => cell.getAttribute('data-label'));
    expect(cells()).toEqual(['', '']);

    arrive({ 'admin.late357.who': 'Person', 'admin.late357.may': 'Can open doors' });
    await waitFor(() => expect(cells()).toEqual(['Person', 'Can open doors']));
  });

  it('keeps a label the page set itself', () => {
    const { container } = render(
      <Table><thead><tr><th>Name</th></tr></thead><tbody><tr><td data-label="Own">Hall</td></tr></tbody></Table>,
    );
    expect(container.querySelector('td')?.getAttribute('data-label')).toBe('Own');
  });
});
