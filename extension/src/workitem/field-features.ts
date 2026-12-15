import type { Feature } from "@boardmate/shared";

const FIELD_FEATURE: Record<string, Feature> = {
  "System.Description": "description",
  "Microsoft.VSTS.Common.AcceptanceCriteria": "acceptance",
  "Microsoft.VSTS.TCM.ReproSteps": "repro",
};

/** Maps a field reference name to a Feature, or null for custom/unknown fields. */
export function featureForField(fieldRefName: string): Feature | null {
  return FIELD_FEATURE[fieldRefName] ?? null;
}

/** The inverse of featureForField — which field a Feature writes to, if any.
 * Only used for old templates without `target`. */
export function fieldForFeature(feature: Feature): string | null {
  const entry = Object.entries(FIELD_FEATURE).find(([, f]) => f === feature);
  return entry?.[0] ?? null;
}
