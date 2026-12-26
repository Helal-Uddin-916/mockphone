// The addresses that MockPhone answers for. Calls to any other address are not touched.
export const HOSTS = ['api.twilio.com', 'verify.twilio.com', 'graph.facebook.com', 'control.msg91.com', 'api.msg91.com'];

/**
 * The name of a service in our lists. For most it is only the host. A service on this computer also needs its port,
 * because your website is on this computer too. It is always written like localhost:3001.
 */
export function serviceName(host, port) {
  const name = String(host ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  return ['localhost', '127.0.0.1', '::1'].includes(name) ? `localhost:${port}` : name;
}

/** Is this a service that sends messages? Also true for Twilio's addresses in other regions, like api.dublin.ie1.twilio.com. */
export const sendsMessages = (host, more = []) => HOSTS.includes(host) || more.includes(host) || /^(api|verify)\.([\w-]+\.)*twilio\.com$/i.test(host ?? '');
