// WhatsApp for cheap price alerts (#481, #488), through Twilio: the alert,
// to the user's phone number confirmed for SMS (src/sms.js), from a WhatsApp
// sender. A message the business starts needs an approved template, so it's
// sent by the template's Content SID, with its variables: {{1}} the
// charger's name, {{2}} its price now and {{3}} the link to it.
//
// The Worker's TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN secrets (as for
// SMS), TWILIO_WHATSAPP_FROM, the WhatsApp sender's number in E.164 (or a
// Messaging Service SID), and TWILIO_WHATSAPP_CONTENT_SID, the template's
// (see docs/DEPLOYMENT.md). Without them, WhatsApp isn't offered
// (GET /api/price-alerts's whatsapp is false) and nothing is sent.

import { canSms, phoneOf, twilio } from "./sms.js";

// The phone is confirmed through SMS, so WhatsApp needs SMS too.
const canWhatsApp = (env) =>
  Boolean(canSms(env) && env.TWILIO_WHATSAPP_FROM && env.TWILIO_WHATSAPP_CONTENT_SID);

// The price alert's template message, to the user's number on WhatsApp.
// True when Twilio took it; false without WhatsApp set up or a number.
const sendPriceAlertWhatsApp = async (env, { userId, charger, price, url }, fetcher = fetch) => {
  if (!canWhatsApp(env)) {
    console.log(`Price alert WhatsApp for ${userId} (no Twilio configured): ${charger} ${price}`);
    return false;
  }
  const phone = await phoneOf(env.DB, userId);
  if (!phone) {
    return false;
  }
  const from = env.TWILIO_WHATSAPP_FROM;
  const response = await twilio(
    env,
    `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
    {
      To: `whatsapp:${phone}`,
      ...(from.startsWith("MG") ? { MessagingServiceSid: from } : { From: `whatsapp:${from}` }),
      ContentSid: env.TWILIO_WHATSAPP_CONTENT_SID,
      ContentVariables: JSON.stringify({ 1: charger, 2: price, 3: url }),
    },
    fetcher
  );
  if (!response.ok) {
    console.error(`WhatsApp failed: HTTP ${response.status}`);
  }
  return response.ok;
};

export { canWhatsApp, sendPriceAlertWhatsApp };
