-- SMS and WhatsApp price alerts are gone (Twilio removed): their alerts and
-- the confirmed phone numbers go too.
DELETE FROM price_alerts WHERE channel IN ('sms', 'whatsapp');
DROP TABLE IF EXISTS user_phones;
