---
title: Integritetspolicy
updated: 2026-11-29
---

EV Maps (ev.chealt.com, "vi") är en karta över laddstationer för elbilar. Den här
policyn förklarar vilka personuppgifter vi behandlar, varför, hur länge och vilka
rättigheter du har.

## Vilka vi är

EV Maps drivs av chealt, som ansvarar för dina personuppgifter
(personuppgiftsansvarig). Kontakt: [info@chealt.com](mailto:info@chealt.com).

## Vad vi behandlar

### När du använder kartan

- **Tekniska uppgifter.** Vår webbhotellsleverantör, Cloudflare, behandlar din
  IP-adress och uppgifterna om varje förfrågan (till exempel sidan, webbläsaren
  och tiden) för att leverera webbplatsen och skydda den mot missbruk.
- **Fel.** När något går fel på webbplatsen eller på vår server sparar vi felet
  med sidan, din webbläsare och ditt ungefärliga land, och din kontoidentifierare
  om du är inloggad, för att kunna åtgärda det. Vi sparar inte din IP-adress med
  det.
- **Användningsstatistik.** Vi räknar, per dag, hur ofta sidor visas och
  funktioner används (till exempel att öppna en laddstation eller använda ett
  filter), och från vilka länder. Det är bara summor: inga kakor, inga
  identifierare, inget som säger något om dig.
- **Prestanda.** Vi mäter hur snabbt sidor laddas och svarar (Core Web Vitals)
  och hur lång tid webbplatsens förfrågningar tar, via vår server till dess
  databas, med typen av sida och förfrågans adress. Inga kakor, inga
  identifierare.
- **Språk och land.** När du öppnar ev.chealt.com använder vi din webbläsares
  språk och ditt ungefärliga land, som härleds från din IP-adress, för att skicka
  dig till rätt sida. Vi sparar dem inte.
- **Karta, platssökning och rutter.** Kartan, platsförslagen och
  ruttplaneringen tillhandahålls av Google Maps Platform. Din webbläsare skickar
  dessa förfrågningar (till exempel det synliga kartområdet, platserna du söker
  efter och rutten du planerar) direkt till Google.
- **Laddstationer längs en rutt.** När du planerar en rutt skickas dess linje
  till vår server för att hitta laddstationerna längs den. Vi sparar den inte.
- **Din plats.** Bara om du tillåter det i din webbläsare. Den används i din
  webbläsare för att centrera kartan och, om du vill, som start för en rutt.
- **Inställningar i din webbläsare.** Ditt tema, kartans position och dina
  filter sparas i din webbläsare (local storage och IndexedDB), ditt valda språk
  i en kaka, och sidor och laddstationsdata cachas av en service worker så att
  webbplatsen fungerar offline. De stannar på din enhet; du kan rensa dem i din
  webbläsare när som helst.

### När du loggar in

När du loggar in med Google, GitHub, Microsoft eller Apple får vi ditt namn, din
e-postadress, din profilbild och din kontoidentifierare från den leverantören. Vi
sparar dem i vår databas tillsammans med dina inloggningssessioner, inklusive
varje sessions IP-adress och webbläsare. En sessionskaka håller dig inloggad.

När du loggar in med din e-postadress sparar vi adressen och skickar en
inloggningslänk till dig via vår e-postleverantör; när du öppnar länken bekräftas
adressen och ditt konto skapas första gången. Om du lägger till en nyckel
(passkey) sparar vi dess publika nyckel, identifierare och typ (aldrig ditt
fingeravtryck, ansikte eller skärmlås, som stannar på din enhet).

Om du ställer in en avisering om lågt pris för en laddare sparar vi laddaren,
dess namn och ditt språk, och mejlar dig via vår e-postleverantör när priset är
nära det lägsta. Stäng av aviseringen i laddarens detaljer för att stoppa den.

Om du väljer pushnotiser i stället sparar vi webbläsarens push-prenumeration (en
adress hos dess push-tjänst, till exempel Googles, Mozillas eller Apples, och
nycklarna för att kryptera) och skickar notisen krypterad via den tjänsten. Vi
raderar prenumerationen när du stänger av din sista push-avisering.

Om du väljer sms sparar vi ditt telefonnummer när du har bekräftat det med en
kod vi skickar till dig på sms, och skickar aviseringarna till det. Twilio
skickar koden och meddelandena. Vi sparar numret tills du ber oss radera det
eller raderar ditt konto; raderar du det stängs dina sms-aviseringar av.

### När du stöttar EV Maps

När du stöttar EV Maps via GitHub Sponsors eller Ko-fi berättar plattformen det
för oss: datum, belopp och valuta, nivå, om det är månatligt eller avslutat, och
ditt GitHub-användarnamn eller den e-postadress du gav Ko-fi. Vi sparar det för
att räkna supportrar och, om det matchar ditt konto (samma GitHub-konto eller
samma verifierade e-postadress), för att tacka dig i kontomenyn. Själva
betalningen stannar hos plattformen, enligt dess integritetspolicy.

## Varför vi behandlar dem

Enligt EU:s dataskyddsförordning (GDPR):

- **För att tillhandahålla tjänsten du ber om,** inklusive ditt konto (artikel
  6.1 b, avtal).
- **För att hålla tjänsten säker och förhindra missbruk,** till exempel med
  loggar och begränsningar av antalet förfrågningar (artikel 6.1 f, berättigat
  intresse).
- **Din plats,** bara med ditt samtycke, som du ger och återkallar i din
  webbläsare (artikel 6.1 a).

Vi säljer inte personuppgifter, använder dem inte för reklam och profilerar dig
inte.

## Kakor och liknande tekniker

Vi använder bara det som webbplatsen behöver för att fungera: en sessionskaka
medan du är inloggad, en kortlivad kaka under inloggningen och en kaka för
språket du valt. Vi använder inga reklam- eller analyskakor.

## Vilka andra som behandlar dina uppgifter

- **Cloudflare, Inc.** står för webbhotellet, databasen och skyddet av
  webbplatsen, för vår räkning.
- **Google LLC** tillhandahåller kartan, platssökningen, ruttplaneringen och
  inloggning med Google, enligt [Googles
  integritetspolicy](https://policies.google.com/privacy).
- **GitHub, Microsoft och Apple** behandlar dina uppgifter när du loggar in med
  dem, enligt sina egna integritetspolicyer.
- **Resend, Inc.** skickar inloggningsmejlen, för vår räkning.
- **Twilio Inc.** skickar koderna och prisaviseringarna på sms, för vår räkning.

Några av dessa företag finns i USA. Överföringar bygger på ramverket för
dataskydd mellan EU och USA (Data Privacy Framework) eller
Europeiska kommissionens standardavtalsklausuler.

## Hur länge vi sparar dem

- **Kontouppgifter:** tills du ber oss radera ditt konto.
- **Inloggningssessioner:** tills de löper ut (7 dagar utan användning) eller du
  loggar ut.
- **Serverloggar:** några dagar hos Cloudflare.
- **Fel:** 30 dagar.
- **Stöd:** tills du raderar ditt konto eller ber oss radera dem.
- **Användningsstatistik:** cirka 13 månader.
- **Prestandamätningar:** 14 dagar.

## Dina rättigheter

Du kan begära tillgång till dina personuppgifter och be oss rätta, radera,
begränsa eller exportera dem, och du kan invända mot behandlingen. När vi bygger
på ditt samtycke kan du återkalla det när som helst. För att använda dessa
rättigheter, eller för att få ditt konto raderat, mejla
[info@chealt.com](mailto:info@chealt.com) från ditt kontos e-postadress. Du kan
också klaga hos dataskyddsmyndigheten i ditt land.

## Barn

EV Maps är inte avsett för barn under 16 år, och vi behandlar inte medvetet
deras uppgifter.

## Ändringar

När den här policyn ändras uppdaterar vi den här sidan och datumet ovan.
