// Sharing the app: the browser's share sheet where there is one, or a link to copy and an
// email to send. Nothing is sent by the app itself.

export const APP = 'Overlay Maker';
export const SHARE_TEXT =
  'Make titles, lower thirds and side-by-side clips for your videos, right in the browser. No ads or accounts.';
const EMAIL_SUBJECT = 'A tool for video titles and overlays';

/** The app's address, without anything after it. */
export const appUrl = (): string => location.origin + location.pathname;

/** A ready-made link that opens a new email with the app's address filled in. */
export function emailLink(url = appUrl()): string {
  const body = encodeURIComponent(`${SHARE_TEXT} ${url}`);
  return `mailto:?subject=${encodeURIComponent(EMAIL_SUBJECT)}&body=${body}`;
}

/**
 * Opens the browser's share sheet. Returns false when there isn't one, so the caller can
 * offer the link and email instead. Closing the sheet without sharing is fine.
 */
export async function openShareSheet(url = appUrl()): Promise<boolean> {
  if (typeof navigator.share !== 'function') return false;
  try {
    await navigator.share({ title: APP, text: SHARE_TEXT, url });
  } catch {
    // The person closed the share sheet, or the browser refused: nothing to do.
  }
  return true;
}

/** Copies the app's address. Returns whether it worked. */
export async function copyLink(url = appUrl()): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
