// Sends the sign-in link emails (Better Auth's magic link, packages/worker/
// src/auth.js) and the cheap price alerts with Resend's API
// (https://resend.com), as EMAIL_FROM. Without RESEND_API_KEY, e.g. locally,
// the email is only logged, and the page can't offer email sign-in.

// The sign-in email, in the language of the page the link returns to.
const MESSAGES = {
  en: {
    subject: "Your EV Maps sign-in link",
    text: "Open this link to sign in to EV Maps:\n\n{url}\n\nIt works once, within 15 minutes. If you didn't ask for it, ignore this email.",
  },
  pl: {
    subject: "Twój link do logowania w EV Maps",
    text: "Otwórz ten link, aby zalogować się do EV Maps:\n\n{url}\n\nDziała jeden raz, przez 15 minut. Jeśli to nie Ty o niego prosiłeś, zignoruj tę wiadomość.",
  },
  hu: {
    subject: "Az EV Maps bejelentkezési linked",
    text: "Nyisd meg ezt a linket az EV Maps-be való bejelentkezéshez:\n\n{url}\n\nEgyszer használható, 15 percig. Ha nem te kérted, hagyd figyelmen kívül ezt a levelet.",
  },
  es: {
    subject: "Tu enlace de inicio de sesión de EV Maps",
    text: "Abre este enlace para iniciar sesión en EV Maps:\n\n{url}\n\nFunciona una vez, durante 15 minutos. Si no lo has pedido tú, ignora este correo.",
  },
  de: {
    subject: "Dein Anmeldelink für EV Maps",
    text: "Öffne diesen Link, um dich bei EV Maps anzumelden:\n\n{url}\n\nEr funktioniert einmal, 15 Minuten lang. Wenn du ihn nicht angefordert hast, ignoriere diese E-Mail.",
  },
  fr: {
    subject: "Ton lien de connexion à EV Maps",
    text: "Ouvre ce lien pour te connecter à EV Maps :\n\n{url}\n\nIl fonctionne une seule fois, pendant 15 minutes. Si tu ne l'as pas demandé, ignore cet e-mail.",
  },
  sk: {
    subject: "Váš prihlasovací odkaz do EV Maps",
    text: "Otvorte tento odkaz a prihláste sa do EV Maps:\n\n{url}\n\nFunguje raz, počas 15 minút. Ak ste oň nežiadali, tento e-mail ignorujte.",
  },
  cs: {
    subject: "Váš přihlašovací odkaz do EV Maps",
    text: "Otevřete tento odkaz a přihlaste se do EV Maps:\n\n{url}\n\nFunguje jednou, po dobu 15 minut. Pokud jste o něj nežádali, tento e-mail ignorujte.",
  },
  nb: {
    subject: "Innloggingslenken din til EV Maps",
    text: "Åpne denne lenken for å logge inn på EV Maps:\n\n{url}\n\nDen fungerer én gang, innen 15 minutter. Hvis du ikke ba om den, kan du se bort fra denne e-posten.",
  },
  sv: {
    subject: "Din inloggningslänk till EV Maps",
    text: "Öppna den här länken för att logga in på EV Maps:\n\n{url}\n\nDen fungerar en gång, inom 15 minuter. Om du inte bad om den kan du bortse från det här mejlet.",
  },
  pt: {
    subject: "A sua ligação de início de sessão no EV Maps",
    text: "Abra esta ligação para iniciar sessão no EV Maps:\n\n{url}\n\nFunciona uma vez, durante 15 minutos. Se não a pediu, ignore este e-mail.",
  },
  it: {
    subject: "Il Suo link di accesso a EV Maps",
    text: "Apra questo link per accedere a EV Maps:\n\n{url}\n\nFunziona una sola volta, entro 15 minuti. Se non l'ha richiesto, ignori questa email.",
  },
  da: {
    subject: "Dit loginlink til EV Maps",
    text: "Åbn dette link for at logge ind på EV Maps:\n\n{url}\n\nDet virker én gang, inden for 15 minutter. Hvis du ikke har bedt om det, kan du se bort fra denne e-mail.",
  },
};

// The cheap price alert (packages/worker/src/price-alerts.js), in the
// language the alert was set in.
const PRICE_ALERT_MESSAGES = {
  en: {
    subject: "Cheap charging now at {charger}",
    text: "{charger} is at {price} now, close to its lowest price of the last 30 days ({min}).\n\n{url}\n\nTo stop these emails, turn the alert off in the charger's details.",
  },
  pl: {
    subject: "Tanie ładowanie teraz w {charger}",
    text: "{charger} kosztuje teraz {price}, blisko najniższej ceny z ostatnich 30 dni ({min}).\n\n{url}\n\nAby wyłączyć te wiadomości, wyłącz powiadomienie w szczegółach ładowarki.",
  },
  hu: {
    subject: "Most olcsó a töltés itt: {charger}",
    text: "{charger} most {price}, közel az elmúlt 30 nap legalacsonyabb árához ({min}).\n\n{url}\n\nHa nem kérsz több ilyen levelet, kapcsold ki az értesítést a töltő adatainál.",
  },
  es: {
    subject: "Carga barata ahora en {charger}",
    text: "{charger} está ahora a {price}, cerca de su precio más bajo de los últimos 30 días ({min}).\n\n{url}\n\nPara dejar de recibir estos correos, desactiva el aviso en los detalles del cargador.",
  },
  de: {
    subject: "Jetzt günstig laden bei {charger}",
    text: "{charger} kostet jetzt {price}, nahe am niedrigsten Preis der letzten 30 Tage ({min}).\n\n{url}\n\nUm diese E-Mails abzustellen, schalte die Benachrichtigung in den Details der Ladestation aus.",
  },
  fr: {
    subject: "Recharge pas chère maintenant à {charger}",
    text: "{charger} est à {price} maintenant, proche de son prix le plus bas des 30 derniers jours ({min}).\n\n{url}\n\nPour ne plus recevoir ces e-mails, désactive l'alerte dans les détails de la borne.",
  },
  sk: {
    subject: "Lacné nabíjanie teraz na {charger}",
    text: "{charger} stojí teraz {price}, blízko najnižšej ceny za posledných 30 dní ({min}).\n\n{url}\n\nAk tieto e-maily nechcete, vypnite upozornenie v detailoch nabíjačky.",
  },
  cs: {
    subject: "Levné nabíjení teď na {charger}",
    text: "{charger} stojí teď {price}, blízko nejnižší ceny za posledních 30 dní ({min}).\n\n{url}\n\nPokud tyto e-maily nechcete, vypněte upozornění v detailech nabíječky.",
  },
  nb: {
    subject: "Billig lading nå på {charger}",
    text: "{charger} koster nå {price}, nær den laveste prisen de siste 30 dagene ({min}).\n\n{url}\n\nFor å slutte å få disse e-postene, slå av varselet i laderens detaljer.",
  },
  sv: {
    subject: "Billig laddning nu på {charger}",
    text: "{charger} kostar nu {price}, nära det lägsta priset de senaste 30 dagarna ({min}).\n\n{url}\n\nFör att sluta få de här mejlen, stäng av aviseringen i laddarens detaljer.",
  },
  pt: {
    subject: "Carregamento barato agora em {charger}",
    text: "{charger} está agora a {price}, perto do preço mais baixo dos últimos 30 dias ({min}).\n\n{url}\n\nPara deixar de receber estes e-mails, desative o alerta nos detalhes do carregador.",
  },
  it: {
    subject: "Ricarica economica ora a {charger}",
    text: "{charger} costa ora {price}, vicino al prezzo più basso degli ultimi 30 giorni ({min}).\n\n{url}\n\nPer non ricevere più queste email, disattivi l'avviso nei dettagli della colonnina.",
  },
  da: {
    subject: "Billig opladning nu ved {charger}",
    text: "{charger} koster nu {price}, tæt på den laveste pris i de sidste 30 dage ({min}).\n\n{url}\n\nFor at stoppe disse e-mails skal du slå advarslen fra i laderens detaljer.",
  },
};

const RESEND_URL = "https://api.resend.com/emails";

// The sign-in email is in the language of the page the link returns to:
// the first part of its callback path, e.g. /hu/hu/ → hu.
const languageOf = (url) => {
  const callback = new URL(url).searchParams.get("callbackURL") ?? "";
  const lang = callback.split("/")[1];
  return Object.hasOwn(MESSAGES, lang) ? lang : "en";
};

const canSendEmail = (env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

// `fetcher` is fetch, which the tests replace.
const sendEmail = async (env, { to, subject, text }, fetcher) => {
  const response = await fetcher(RESEND_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to,
      subject,
      text,
    }),
  });
  if (!response.ok) {
    throw new Error(`Resend failed: ${response.status} ${await response.text()}`);
  }
};

const sendSignInLink = async (env, { email, url }, fetcher = fetch) => {
  if (!canSendEmail(env)) {
    console.log(`Sign-in link for ${email} (no email service configured): ${url}`);
    return;
  }
  const { subject, text } = MESSAGES[languageOf(url)];
  await sendEmail(env, { to: email, subject, text: text.replace("{url}", url) }, fetcher);
};

const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);

// The cheap price alert: `price` and `min` are formatted with their unit.
const sendPriceAlertEmail = async (
  env,
  { email, lang, charger, price, min, url },
  fetcher = fetch
) => {
  const messages = PRICE_ALERT_MESSAGES[lang] ?? PRICE_ALERT_MESSAGES.en;
  const values = { charger, price, min, url };
  if (!canSendEmail(env)) {
    console.log(`Price alert for ${email} (no email service configured): ${charger} ${price}`);
    return;
  }
  await sendEmail(
    env,
    { to: email, subject: fill(messages.subject, values), text: fill(messages.text, values) },
    fetcher
  );
};

const MESSAGES_LANGUAGES = Object.keys(MESSAGES).sort();

export {
  MESSAGES_LANGUAGES,
  PRICE_ALERT_MESSAGES,
  canSendEmail,
  fill,
  languageOf,
  sendPriceAlertEmail,
  sendSignInLink,
};
