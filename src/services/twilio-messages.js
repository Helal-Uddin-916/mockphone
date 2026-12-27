// Twilio messages: client.messages.create(...)
import { fullNumber, notYet, randomId, remindCountryCode, reply, twilioError } from './shared.js';
import { smsParts } from '../text.js';
import { isAddress, sendReports } from './twilio-reports.js';

export function twilioMessages(req, res, path, body, deliver) {
  const account = path.match(/^\/2010-04-01\/Accounts\/([^/]+)\/Messages\.json$/)?.[1];
  if (!account || req.method !== 'POST') return notYet(req, res, `Twilio ${path}`);
  const form = new URLSearchParams(body);
  const [to, text] = [form.get('To'), form.get('Body')];
  const from = form.get('From') ?? form.get('MessagingServiceSid');
  if (!to) return twilioError(res, 400, 21604, "A 'To' phone number is required.");
  if (!from) return twilioError(res, 400, 21603, "A 'From' phone number is required.");
  if (!text) return twilioError(res, 400, 21602, 'Message body is required.');
  if (!fullNumber(to)) return twilioError(res, 400, 21211, `Invalid 'To' Phone Number: ${to}`);

  const address = form.get('StatusCallback');
  if (address && !isAddress(address)) return twilioError(res, 400, 21609, `The 'StatusCallback' URL ${address} is not a valid URL.`);

  remindCountryCode(to);
  const app = to.startsWith('whatsapp:') ? 'whatsapp' : 'sms';
  // https://www.twilio.com/docs/api/errors/20429
  if (deliver.refuses?.({ app, to: fullNumber(to) })) return twilioError(res, 429, 20429, 'Too Many Requests');
  const outcome = deliver({ app, to: fullNumber(to), from: from.replace('whatsapp:', ''), text, realText: true });
  const sid = randomId('SM');
  const now = new Date().toUTCString().replace('GMT', '+0000');
  // With a Messaging Service, Twilio first says "accepted", because it still has to choose the sender.
  // Then the number of parts is not known yet either: https://www.twilio.com/docs/messaging/api/message-resource
  const viaService = form.has('MessagingServiceSid');
  reply(res, 201, {
    account_sid: account, api_version: '2010-04-01', body: text, date_created: now, date_sent: null, date_updated: now,
    direction: 'outbound-api', error_code: null, error_message: null, from: form.get('From'),
    messaging_service_sid: form.get('MessagingServiceSid'), num_media: '0', num_segments: viaService ? '0' : String(app === 'sms' ? smsParts(text).parts : 1), price: null, price_unit: 'USD',
    sid, status: viaService ? 'accepted' : 'queued', subresource_uris: { media: `/2010-04-01/Accounts/${account}/Messages/${sid}/Media.json` }, to,
    uri: `/2010-04-01/Accounts/${account}/Messages/${sid}.json`,
  });
  if (address) sendReports({ address, authorization: req.headers.authorization, app, viaService, outcome, fields: { AccountSid: account, From: form.get('From') ?? '+15005550006', ...(app === 'whatsapp' && { ChannelPrefix: 'whatsapp' }), MessageSid: sid, SmsSid: sid, To: to } });
}
