import { t } from "../i18n/en-ui";

export function Spinner() {
  return (
    <div className="dt-loading" role="status" aria-label={t("ui.loading")}>
      <div className="dt-spinner" />
    </div>
  );
}
