/** The fence's info string (```ts …) → language label: the first word in lowercase if
 * it is [a-z0-9+#-]{1,20}, otherwise "" (no label). */
export function codeLang(info: string): string {
  const word = info.trim().split(/[ \t]/)[0]!.toLowerCase();
  return /^[a-z0-9+#-]{1,20}$/.test(word) ? word : "";
}
