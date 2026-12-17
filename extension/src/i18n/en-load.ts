// The startup error's retry (ui/retry-error.tsx). A constant of its own, so only the entries that offer a retry carry it.
import { tr } from "./en";
export const LOAD_RETRY = "Try again";

export const loadRetry = (): string => tr("load", "LOAD_RETRY") ?? LOAD_RETRY;
