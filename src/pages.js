// Decides which pages and requests the phone may use.

/** Is this the address of a page on this computer? Example: localhost:3000 */
export const isLocal = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:\d+)?$/.test(host);

/**
 * Does this request really come from this computer? The Host header alone is not proof: someone on the
 * same Wi-Fi can write "localhost" in it. The network address (and the tunnel's own header) cannot lie like that.
 */
export function isFromThisComputer(req) {
  const forwarded = req.headers['x-forwarded-host'];
  return isLocal(req.headers.host) && (!forwarded || isLocal(forwarded)) && /^(::1$|(::ffff:)?127\.)/.test(req.socket?.remoteAddress ?? '');
}

/**
 * A page can have security rules (Content-Security-Policy) about which scripts may run and which addresses
 * they may call. Returns false if those rules would block the phone, which comes from the page's own address.
 * How the rules work: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy
 */
export function rulesAllowPhone(header, host) {
  const policies = [header ?? []].flat().join(',').split(',').filter((policy) => policy.trim());
  return policies.every((policy) => {
    const rules = new Map();
    for (const part of policy.split(';')) {
      const [name, ...sources] = part.trim().toLowerCase().split(/\s+/);
      if (name && !rules.has(name)) rules.set(name, sources); // a repeated rule is ignored, like in browsers
    }
    if (rules.has('require-trusted-types-for')) return false;
    const scripts = rules.get('script-src-elem') ?? rules.get('script-src') ?? rules.get('default-src');
    const calls = rules.get('connect-src') ?? rules.get('default-src');
    // With 'strict-dynamic' only scripts with a secret word (a nonce) may run, even if 'self' is also there.
    return !scripts?.includes("'strict-dynamic'") && includesPage(scripts, host) && includesPage(calls, host);
  });
}

function includesPage(sources, host = '') {
  if (!sources) return true; // there is no rule
  const [, name, port = ''] = host.match(/^(.*?)(?::(\d+))?$/);
  return sources.some((source) => {
    if (["'self'", '*', 'http:'].includes(source)) return true;
    const [, sourceName, sourcePort = ''] = source.match(/^(?:https?:\/\/)?([^/:]+|\[[^\]]+\])(?::(\d+|\*))?\/?$/) ?? [];
    return sourceName === name && (sourcePort === '*' || sourcePort === port);
  });
}
