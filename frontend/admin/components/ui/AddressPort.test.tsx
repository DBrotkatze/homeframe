/**
 * An address and its port as two fields, each with a keyboard that fits it
 * (#366): the number pad with its dot for the address, the plain number pad
 * for the port, the colon drawn between. Made-up addresses.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

// The admin's English words, as the admin has them.
import '../../lib/adminEnglishWords';
import { AddressPort, joinAddress, splitAddress } from './AddressPort';

let latest = '';
function Harness({ start = '' }: { start?: string }) {
  const [value, setValue] = useState(start);
  latest = value;
  return <AddressPort label="IP address & Port" value={value} onChange={setValue} hostPlaceholder="192.0.2.40" portPlaceholder="37123" />;
}

describe('an address and its port', () => {
  it('splits and joins at the last colon', () => {
    expect(splitAddress('192.0.2.40:37123')).toEqual(['192.0.2.40', '37123']);
    expect(splitAddress('192.0.2.40')).toEqual(['192.0.2.40', '']);
    expect(joinAddress('192.0.2.40', '')).toBe('192.0.2.40');
    expect(joinAddress('tv.local', '5555')).toBe('tv.local:5555');
  });

  it('asks for keyboards that fit what is typed, never one without a way to type it', () => {
    render(<Harness />);
    const host = screen.getByRole('textbox', { name: 'IP address & Port: address' });
    const port = screen.getByRole('textbox', { name: 'IP address & Port: port' });
    expect(host.getAttribute('inputmode')).toBe('decimal');
    expect(port.getAttribute('inputmode')).toBe('numeric');
    expect(port.getAttribute('pattern')).toBe('[0-9]*');
    expect(screen.getByRole('group', { name: 'IP address & Port' })).toBeTruthy();
  });

  it('makes one value of the two, and takes an address pasted whole', () => {
    render(<Harness />);
    const host = screen.getByRole('textbox', { name: 'IP address & Port: address' }) as HTMLInputElement;
    const port = screen.getByRole('textbox', { name: 'IP address & Port: port' }) as HTMLInputElement;
    fireEvent.change(host, { target: { value: '192.0.2.40' } });
    expect(latest).toBe('192.0.2.40');
    fireEvent.change(port, { target: { value: '37a123' } });
    expect(latest).toBe('192.0.2.40:37123');
    fireEvent.change(host, { target: { value: ' 192.0.2.41:41234 ' } });
    expect(latest).toBe('192.0.2.41:41234');
    expect(host.value).toBe('192.0.2.41');
    expect(port.value).toBe('41234');
  });
});
