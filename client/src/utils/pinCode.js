// PIN codes are not stored in their own column; they live inside the saved
// address text. Extract the first Indian six-digit PIN so the celebration tabs
// can filter by it without changing the database schema.
export function extractPinCode(address) {
  const text = String(address || '').toUpperCase();
  if (!text) return '';
  // Accept the common OCR slip where "0" was typed as the letter "O".
  const match = text.match(/\b([1-9][0-9O]{5})\b/);
  return match ? match[1].replace(/O/g, '0') : '';
}
