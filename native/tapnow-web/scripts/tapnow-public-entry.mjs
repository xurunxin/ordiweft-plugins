const origin = 'https://app.tapnow.ai';

// Read published bootstrap metadata; never execute inline or downloaded scripts.
export function publishedEntry(html) {
  const candidates = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const src = match[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (src) {
      if (/\/assets\/index-[^/]+\.js(?:[?#]|$)/.test(src)) candidates.push(src);
      continue;
    }
    for (const entry of match[2].matchAll(/"entry"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
      candidates.push(JSON.parse(entry[1]));
    }
  }
  const urls = new Set(candidates.map(raw => {
    const u = new URL(raw, origin);
    if (u.origin !== origin || u.username || u.password || u.search || u.hash ||
        !/^\/assets\/index-[\w-]+\.js$/.test(u.pathname)) {
      throw Error('Unexpected published entry URL');
    }
    return u.href;
  }));
  if (urls.size !== 1) throw Error('Published entry script missing or ambiguous');
  return [...urls][0];
}
