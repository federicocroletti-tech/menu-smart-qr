import { createWhatsAppUrl } from './whatsapp.util';

describe('createWhatsAppUrl', () => {
  it('normalizes a valid E.164 WhatsApp number and encodes the complete message', () => {
    expect(
      createWhatsAppUrl(
        { whatsapp: '+39 333 1234567', phone: '+39 02 1234567' },
        'Hello & welcome\n€',
      ),
    ).toBe(`https://wa.me/393331234567?text=${encodeURIComponent('Hello & welcome\n€')}`);
  });

  it('does not use a regular phone number as a WhatsApp fallback', () => {
    expect(createWhatsAppUrl({ phone: '+39 02 1234567' }, 'Hello')).toBeNull();
  });

  it.each(['', '123', '+1234567', '+0123456789', '+39abc12345678'])(
    'rejects an absent or invalid WhatsApp number: %s',
    (whatsapp) => {
      expect(createWhatsAppUrl({ whatsapp }, 'Hello')).toBeNull();
    },
  );

  it('rejects a valid number when the message is empty', () => {
    expect(createWhatsAppUrl({ whatsapp: '+39 333 1234567' }, '')).toBe(
      'https://wa.me/393331234567?text=',
    );
  });
});
