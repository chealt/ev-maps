// The ev-maps-notifications Worker: its RPC interface (other Workers call these
// through a service binding, e.g. `env.EMAIL.sendSignInLink(...)`, so only
// this Worker holds RESEND_API_KEY) and the hourly cheap price alert cron
// (src/price-alerts.js). It answers no HTTP requests.
import { WorkerEntrypoint } from "cloudflare:workers";
import { canSendEmail, sendPriceAlertEmail, sendSignInLink } from "./email.js";
import { notifyCheapPrices } from "./price-alerts.js";

class NotificationsWorker extends WorkerEntrypoint {
  canSendEmail() {
    return canSendEmail(this.env);
  }

  async sendSignInLink({ email, url }) {
    await sendSignInLink(this.env, { email, url });
  }

  async sendPriceAlertEmail({ email, lang, charger, price, min, url }) {
    await sendPriceAlertEmail(this.env, { email, lang, charger, price, min, url });
  }

  async scheduled() {
    await notifyCheapPrices(this.env);
  }

  fetch() {
    return new Response("Not found", { status: 404 });
  }
}

export default NotificationsWorker;
