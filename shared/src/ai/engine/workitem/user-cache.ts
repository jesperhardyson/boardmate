// Shared by the process's ADO caches (people, type appearance, default team).
//
// The key is always org + user + project (scopeKey in auth/caller.ts): projectId
// comes from the client and resolveAccess does not check the project's ACL in ADO.
// A shared key on project alone would let anyone in the organization read another
// project's data from the cache without asking ADO, and a key without the org
// would reuse one org's data in another (the ADO user id is the same across orgs).

/** Removes expired entries — called before every `set`, so per-user keys
 * don't grow without bound. */
export function sweepExpired<K, V>(map: Map<K, V>, now: number, expires: (v: V) => number): void {
  for (const [key, value] of map) {
    if (expires(value) <= now) map.delete(key);
  }
}
