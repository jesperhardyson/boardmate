// Swedish translation of en-node.ts: the same keys and {placeholders}; a missing key shows the English text.
(globalThis.__bmStrings ??= {})["node"] = {
  "chat.nodeTitleIteration": "Förslag: Ny iteration",
  "chat.nodeTitleArea": "Förslag: Nytt område",
  "chat.nodePathLabel": "Sökväg",
  "chat.nodeNameLabel": "Namn",
  "chat.nodeStartLabel": "Startdatum",
  "chat.nodeFinishLabel": "Slutdatum",
  "chat.nodeAddToTeam": "Lägg till i sprintarna för team {team}",
  "chat.nodeCreated": "✓ Skapad",
  "chat.nodeForbidden": "Du har inte behörighet att skapa sprintar eller områden i projektet.",
  "chat.nodeExists": "Det finns redan en med det namnet.",
  "chat.nodeMaybeCreated": "Sprinten eller området kan ha skapats — kontrollera i Azure DevOps innan du försöker igen.",
  "chat.nodeTeamFailed": "Skapad, men kunde inte läggas till i teamets sprintar: {error}",
  "chat.nodeCreateFailed": "kunde inte skapas ({status})",
  "chat.nodeUnexpected": "oväntat svar från Azure DevOps",
  "chat.nodeNoResponse": "Azure DevOps svarade inte",
  "chat.nodeCancelled": "förkastat — inget skapades",
} satisfies Record<string, string>;
