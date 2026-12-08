// The ev-maps-email Worker's RPC interface: other Workers call these through
// a service binding (e.g. `env.EMAIL.sendSignInLink({ email, url })`), so
// only this Worker holds RESEND_API_KEY. It answers no HTTP requests.
import { WorkerEntrypoint } from "cloudflare:workers";
import { canSendEmail, sendPriceAlertEmail, sendSignInLink } from "./email.js";

class EmailWorker extends WorkerEntrypoint {
  canSendEmail() {
    return canSendEmail(this.env);
  }

  async sendSignInLink({ email, url }) {
    await sendSignInLink(this.env, { email, url });
  }

  async sendPriceAlertEmail({ email, lang, charger, price, min, url }) {
    await sendPriceAlertEmail(this.env, { email, lang, charger, price, min, url });
  }

  fetch() {
    return new Response("Not found", { status: 404 });
  }
}

export default EmailWorker;
