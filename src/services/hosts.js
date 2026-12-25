// The addresses that MockPhone answers for. Calls to any other address are not touched.
export const HOSTS = ['api.twilio.com', 'verify.twilio.com', 'graph.facebook.com', 'control.msg91.com', 'api.msg91.com'];

/** Is this a service that sends messages? Also true for Twilio's addresses in other regions, like api.dublin.ie1.twilio.com. */
export const sendsMessages = (host, more = []) => HOSTS.includes(host) || more.includes(host) || /^(api|verify)\.([\w-]+\.)*twilio\.com$/i.test(host ?? '');
