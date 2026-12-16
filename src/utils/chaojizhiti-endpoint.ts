/** Preserve the user's gateway host, port and proxy path. */
export const buildChaojizhitiEndpoint = (endpoint: string): string => {
  const value = endpoint.trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return '';
    return url.href.replace(/\/+$/, '');
  } catch {
    return '';
  }
};
