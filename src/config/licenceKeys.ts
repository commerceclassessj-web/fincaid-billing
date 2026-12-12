// Public keys of the Admin Activator (hex, 64 characters each).
// Only the PUBLIC key goes here. The secret key never leaves Rahul's laptop (Activator → "Signing key").
// Keys made by an Activator whose public key is not listed here are rejected.
export const LICENCE_PUBLIC_KEYS: string[] = [
  'bfe4181f66538ce800b556d9b2ab8935ad0602ed77e4f36151683549aac72f65', // Rahul's Activator, made 12 Dec 2026
]

// WhatsApp number (with 91) and email that "Request licence key" sends to. Empty = user picks the app/contact.
export const LICENCE_CONTACT = { whatsapp: '', email: '' }
