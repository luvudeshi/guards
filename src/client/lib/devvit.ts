import * as dv from '@devvit/web/client';

/**
 * Thin wrappers over @devvit/web/client that degrade gracefully in the local
 * preview harness (where there is no Reddit host).
 */
export const inReddit = (): boolean => typeof (globalThis as { devvit?: unknown }).devvit !== 'undefined';

export function toast(text: string) {
  if (inReddit()) dv.showToast(text);
  else console.info('[toast]', text);
}

export function expand(e: MouseEvent, entry: string, title?: string) {
  if (inReddit()) dv.requestExpandedMode(e, entry, title ? { title } : undefined);
  else window.location.href = `/${entry}.html`;
}

export function collapse(e: MouseEvent) {
  if (inReddit()) dv.exitExpandedMode(e);
}

export function isExpanded(): boolean {
  if (!inReddit()) return true;
  try {
    return dv.getWebViewMode() === 'expanded';
  } catch {
    return false;
  }
}

export function goTo(url: string) {
  if (inReddit()) dv.navigateTo(url);
  else window.open(url, '_blank');
}

export function loginPrompt() {
  if (inReddit()) dv.showLoginPrompt();
  else toast('Log in to save your streak.');
}

export type PostData = {
  n?: number;
  par?: number;
  difficulty?: string;
  outer?: [number, number][];
  holes?: [number, number][][];
};

export function postData(): PostData | null {
  if (!inReddit()) return null;
  return (dv.context?.postData as PostData | undefined) ?? null;
}
