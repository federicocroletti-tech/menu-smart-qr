import type { ClientContacts } from '../models/client.model';

export function createWhatsAppUrl(
  contacts: ClientContacts,
  message: string,
): string | null {
  const phone = normalizeWhatsAppNumber(contacts.whatsapp);
  if (!phone) {
    return null;
  }

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function normalizeWhatsAppNumber(value: string | undefined): string | null {
  if (!value) {
    return null;
  }

  const formattedNumber = value.trim();
  if (!/^\+[0-9\s().-]+$/.test(formattedNumber)) {
    return null;
  }

  const digits = formattedNumber.replace(/\D/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    return null;
  }

  return digits;
}
