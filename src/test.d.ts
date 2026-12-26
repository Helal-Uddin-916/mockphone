export interface WaitOptions {
  /** Only messages that came after this time. The default is the moment you call the function. */
  after?: number | Date;
  /** Only this app. The default is both. Twilio Verify sends by SMS or WhatsApp too. */
  app?: 'sms' | 'whatsapp';
  /** How long to wait, in milliseconds. The default is 10000 (10 seconds). */
  timeout?: number;
  /** The port of MockPhone. The default is MOCKPHONE_PORT, or 4000. */
  port?: number;
}

/** Waits for a new OTP on the virtual phone and returns it, like '482913'. */
export function waitForOtp(to: string, options?: WaitOptions): Promise<string>;

export interface PhoneMessage {
  /** The full number that got the message, like '+919876543210'. */
  to: string;
  /** Who sent it, as the phone shows it. */
  from: string;
  text: string;
  app: 'sms' | 'whatsapp';
  /** The OTP in the message, or null. */
  code: string | null;
  /** When it came, in milliseconds, like Date.now(). */
  time: number;
  /** How many SMS this message counts as. Only for an SMS whose real text MockPhone knows. */
  parts?: number;
  /** A mistake that can stop the real SMS. Only for MSG91 templates from your config file. */
  note?: string;
}

/** Waits for a new message on the virtual phone, with or without an OTP, and returns all of it. */
export function waitForMessage(to: string, options?: WaitOptions): Promise<PhoneMessage>;
