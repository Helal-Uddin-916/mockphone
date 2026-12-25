// A normal Playwright test, like any developer would write it. It logs in to the example shop.
import { expect, test } from '@playwright/test';
import { waitForOtp } from 'mockphone/test';

const ways = { SMS: ['Send OTP by SMS', 'sms'], WhatsApp: ['Send OTP on WhatsApp', 'whatsapp'], 'Twilio Verify': ['Send with Twilio Verify', 'sms'], MSG91: ['Send with MSG91', 'sms'] };

for (const [name, [button, app]] of Object.entries(ways)) {
  test(`log in with ${name}`, async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Mobile number').fill('98765 43210');

    const start = Date.now();
    await page.getByRole('button', { name: button }).click();
    const otp = await waitForOtp('+919876543210', { after: start, app });

    await page.getByLabel('6-digit OTP').fill(otp);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page.getByText('You are logged in')).toBeVisible();
  });
}
