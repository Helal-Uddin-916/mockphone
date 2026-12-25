export interface WaitForOtpOptions {
  /** Only OTPs that came after this time. The default is the moment you call waitForOtp. */
  after?: number | Date;
  /** Only this app. The default is both. Twilio Verify sends by SMS or WhatsApp too. */
  app?: 'sms' | 'whatsapp';
  /** How long to wait, in milliseconds. The default is 10000 (10 seconds). */
  timeout?: number;
  /** The port of MockPhone. The default is MOCKPHONE_PORT, or 4000. */
  port?: number;
}

/** Waits for a new OTP on the virtual phone and returns it, like '482913'. */
export function waitForOtp(to: string, options?: WaitForOtpOptions): Promise<string>;
