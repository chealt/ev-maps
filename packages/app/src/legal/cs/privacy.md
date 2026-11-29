---
title: Zásady ochrany osobních údajů
updated: 2026-11-29
---

EV Maps (ev.chealt.com, „my“) je mapa nabíjecích stanic pro elektromobily.
Tyto zásady vysvětlují, jaké osobní údaje zpracováváme, proč, jak dlouho a jaká
máte práva.

## Kdo jsme

EV Maps provozuje chealt, který odpovídá za vaše osobní údaje (správce).
Kontakt: [info@chealt.com](mailto:info@chealt.com).

## Co zpracováváme

### Když používáte mapu

- **Technické údaje.** Náš poskytovatel hostingu, Cloudflare, zpracovává vaši IP
  adresu a podrobnosti každého požadavku (například stránku, prohlížeč a čas),
  aby mohl stránky doručit a chránit je před zneužitím.
- **Chyby.** Když se na stránkách nebo na našem serveru něco pokazí, uložíme
  chybu spolu se stránkou, vaším prohlížečem a přibližnou zemí, a pokud jste
  přihlášeni, i s identifikátorem vašeho účtu, abychom ji mohli opravit. Vaši IP
  adresu s ní neukládáme.
- **Statistiky používání.** Za každý den počítáme, jak často se stránky
  zobrazují a funkce používají (například otevření nabíječky nebo použití
  filtru) a z kterých zemí. Jsou to pouze součty: žádné cookies, žádné
  identifikátory, nic, co by nám o vás něco řeklo.
- **Výkon.** Měříme, jak rychle se stránky načítají a reagují (Core Web Vitals)
  a jak dlouho trvají požadavky stránek, přes náš server až po jeho databázi,
  s druhem stránky a adresou požadavku. Žádné cookies, žádné identifikátory.
- **Jazyk a země.** Když otevřete ev.chealt.com, použijeme jazyk vašeho
  prohlížeče a vaši přibližnou zemi, odvozenou z IP adresy, abychom vás poslali
  na správnou stránku. Neukládáme je.
- **Mapa, vyhledávání míst a trasy.** Mapu, návrhy míst a plánování tras
  poskytuje Google Maps Platform. Váš prohlížeč posílá tyto požadavky (například
  viditelnou oblast mapy, místa, která hledáte, a trasu, kterou plánujete) přímo
  společnosti Google.
- **Nabíječky podél trasy.** Když plánujete trasu, její linie se pošle na náš
  server, aby našel nabíječky podél ní. Neukládáme ji.
- **Vaše poloha.** Pouze pokud ji povolíte v prohlížeči. Používá se ve vašem
  prohlížeči k vystředění mapy a, pokud se tak rozhodnete, jako začátek trasy.
- **Nastavení ve vašem prohlížeči.** Váš motiv, poloha mapy a filtry se ukládají
  ve vašem prohlížeči (local storage a IndexedDB), zvolený jazyk v cookie a
  stránky a údaje o nabíječkách ukládá do mezipaměti service worker, aby stránky
  fungovaly offline. Zůstávají ve vašem zařízení; v prohlížeči je můžete
  kdykoli vymazat.

### Když se přihlásíte

Když se přihlásíte přes Google, GitHub, Microsoft nebo Apple, obdržíme od
daného poskytovatele vaše jméno, e-mailovou adresu, profilový obrázek a
identifikátor účtu. Ukládáme je v naší databázi spolu s vašimi relacemi
přihlášení, včetně IP adresy a prohlížeče každé relace. Relační cookie vás
udržuje přihlášené.

Když se přihlásíte e-mailovou adresou, uložíme adresu a pošleme vám přihlašovací
odkaz přes našeho poskytovatele e-mailů; otevřením odkazu adresu potvrdíte a
poprvé si tak vytvoříte účet. Pokud přidáte přístupový klíč, uložíme jeho
veřejný klíč, identifikátor a typ (nikdy váš otisk prstu, obličej ani zámek
obrazovky, které zůstávají ve vašem zařízení).

Pokud si nastavíte upozornění na nízkou cenu nabíječky, uložíme nabíječku, její
název a váš jazyk a přes našeho poskytovatele e-mailů vám pošleme e-mail, až
bude její cena blízko nejnižší. Upozornění vypnete v detailech nabíječky.

Pokud místo toho zvolíte push oznámení, uložíme push odběr vašeho prohlížeče
(adresu u jeho push služby, např. Googlu, Mozilly nebo Applu, a klíče k
šifrování) a oznámení pošleme šifrovaně přes tuto službu. Odběr smažeme, když
vypnete poslední push upozornění.

Pokud zvolíte SMS, uložíme vaše telefonní číslo, jakmile ho potvrdíte kódem,
který vám pošleme v SMS, a upozornění posíláme na něj. Kód a zprávy posílá
Twilio. Číslo uchováváme, dokud nás nepožádáte o jeho smazání nebo nesmažete
účet; jeho smazání vypne vaše SMS upozornění.

### Když podpoříte EV Maps

Když podpoříte EV Maps přes GitHub Sponsors nebo Ko-fi, platforma nám to sdělí:
datum, částku a měnu, úroveň, zda jde o měsíční nebo zrušenou podporu, a vaše
uživatelské jméno na GitHubu nebo e-mailovou adresu zadanou na Ko-fi. Ukládáme je,
abychom mohli počítat podporovatele, a pokud odpovídají vašemu účtu (stejný účet
GitHub nebo stejná ověřená e-mailová adresa), abychom vám poděkovali v nabídce
účtu. Samotná platba zůstává u platformy podle jejích zásad ochrany soukromí.

## Proč je zpracováváme

Podle obecného nařízení EU o ochraně osobních údajů (GDPR):

- **Abychom poskytli službu, o kterou žádáte,** včetně vašeho účtu (čl. 6
  odst. 1 písm. b), smlouva).
- **Abychom udrželi službu bezpečnou a zabránili zneužití,** například pomocí
  logů a limitů požadavků (čl. 6 odst. 1 písm. f), oprávněné zájmy).
- **Vaši polohu** pouze s vaším souhlasem, který udělujete a odvoláváte ve svém
  prohlížeči (čl. 6 odst. 1 písm. a)).

Osobní údaje neprodáváme, nepoužíváme je k reklamě a neprofilujeme vás.

## Cookies a podobné technologie

Používáme pouze to, co stránky potřebují ke svému fungování: relační cookie,
dokud jste přihlášeni, krátkodobou cookie během přihlašování a cookie pro
zvolený jazyk. Nepoužíváme žádné reklamní ani analytické cookies.

## Kdo další zpracovává vaše údaje

- **Cloudflare, Inc.** hostuje stránky a jejich databázi a chrání je, naším
  jménem.
- **Google LLC** poskytuje mapu, vyhledávání míst, plánování tras a přihlášení
  přes Google, podle [Zásad ochrany soukromí
  Google](https://policies.google.com/privacy).
- **GitHub, Microsoft a Apple** zpracovávají vaše údaje, když se přes ně
  přihlásíte, podle svých vlastních zásad ochrany soukromí.
- **Resend, Inc.** posílá přihlašovací e-maily, naším jménem.
- **Twilio Inc.** posílá kódy a cenová upozornění v SMS, naším jménem.

Některé z těchto společností sídlí ve Spojených státech. Předávání údajů se
opírá o rámec EU–USA pro ochranu osobních údajů nebo o standardní smluvní
doložky Evropské komise.

## Jak dlouho je uchováváme

- **Údaje účtu:** dokud nás nepožádáte o smazání účtu.
- **Relace přihlášení:** dokud nevyprší (7 dní bez použití) nebo dokud se
  neodhlásíte.
- **Logy serveru:** několik dní u Cloudflare.
- **Chyby:** 30 dní.
- **Podpora:** dokud svůj účet nesmažete nebo nás nepožádáte o jejich smazání.
- **Statistiky používání:** přibližně 13 měsíců.
- **Měření výkonu:** 14 dní.

## Vaše práva

Můžete nás požádat o přístup ke svým osobním údajům a o jejich opravu, výmaz,
omezení zpracování nebo export a můžete vznést námitku proti jejich zpracování.
Pokud se opíráme o váš souhlas, můžete ho kdykoli odvolat. Chcete-li tato práva
uplatnit nebo nechat smazat svůj účet, napište na
[info@chealt.com](mailto:info@chealt.com) z e-mailové adresy svého účtu. Můžete
také podat stížnost u dozorového úřadu pro ochranu osobních údajů ve své zemi.

## Děti

EV Maps není určeno dětem mladším 16 let a vědomě nezpracováváme jejich údaje.

## Změny

Když se tyto zásady změní, aktualizujeme tuto stránku a datum výše.
