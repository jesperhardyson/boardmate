// Swedish translation of en-connection-test.ts: the same keys and {placeholders}; a missing key shows the English text.
(globalThis.__bmStrings ??= {})["connection-test"] = {
  "CONNECTION_TEST.test": "Testa anslutningen",
  "CONNECTION_TEST.tested.ok": "Ansluten.",
  "CONNECTION_TEST.tested.modelNotListed": "Ansluten, men modellen {model} finns inte i serverns modellista. Kontrollera namnet.",
  "CONNECTION_TEST.tested.blocked": "Webbläsaren nådde inte AI-tjänsten. Adressen kan vara fel, servern kan vara nere eller så tar den inte emot anrop från den här sidan.",
  "CONNECTION_TEST.tested.allowOrigin": "Tillåt {origin} i serverns CORS-inställningar.",
  "CONNECTION_TEST.tested.privateNetwork": "Adressen ligger på ett privat nätverk, så webbläsaren kan också blockera den: Chrome kan be dig tillåta åtkomst till enheter i det lokala nätverket.",
  "CONNECTION_TEST.tested.keyRefused.401": "AI-tjänsten godtog inte nyckeln. Den kan vara fel, ha gått ut eller ha tagits bort.",
  "CONNECTION_TEST.tested.keyRefused.403": "AI-tjänsten nekade anropet med den här nyckeln. Nyckeln kanske inte får använda den här modellen.",
  "CONNECTION_TEST.tested.needsKey": "AI-servern behöver en nyckel. Ange en och testa igen.",
  "CONNECTION_TEST.tested.notFound": "Inget hittades på den här adressen. Kontrollera adressen och modellen.",
  "CONNECTION_TEST.tested.timeout": "AI-tjänsten svarade inte i tid. Kontrollera adressen eller försök igen.",
  "CONNECTION_TEST.tested.status": "AI-tjänsten svarade med ett fel (status {status}).",
  "CONNECTION_TEST.tested.failed": "Testet kunde inte köras. Försök igen.",
} satisfies Record<string, string>;
