/** The management token lives in the URL fragment, which browsers never send to servers. */
export function tokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const token = params.get('token');
  return token && token.length >= 20 ? token : null;
}

export function managePath(reference: string, token: string): string {
  return `/manage/${encodeURIComponent(reference)}#token=${encodeURIComponent(token)}`;
}
