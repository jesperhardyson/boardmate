const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * The greeting's first line by time of day and weekday (the user's local
 * time): "Good morning Anna!", "Hi Anna! Almost the weekend." etc. Without a name: no name.
 */
export function greetingLine(now: Date, first: string | undefined): string {
  const h = now.getHours();
  const day = now.getDay();
  const hello = h >= 5 && h < 10 ? "Good morning" : h >= 17 && h < 23 ? "Good evening" : "Hi";
  const line = first ? `${hello} ${first}!` : `${hello}!`;
  if (day === 0 || day === 6) return `${line} Have a nice weekend.`;
  if (day === 5 && h >= 12) return `${line} Almost the weekend.`;
  return line;
}

/** "Friday 15:42" — the user's local weekday and time, for the conversation notice. */
export function clientTimeLabel(now: Date): string {
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${WEEKDAYS[now.getDay()]} ${hh}:${mm}`;
}
