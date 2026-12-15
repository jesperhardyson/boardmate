import { OFF_BODY, OFF_LINK, OFF_TITLE } from "../i18n/en-project-off";

/**
 * Boardmate is off for the project: shown up front on every AI surface (whose inputs are then disabled),
 * and when a call answers "not enabled" (api/project-off.ts). `href` = the project settings page.
 */
export function ProjectOffNotice({ href }: { href?: string }) {
  return (
    <div className="dt-note dt-off" role="status">
      <strong>{OFF_TITLE}</strong>
      <p>{OFF_BODY}</p>
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {OFF_LINK}
        </a>
      )}
    </div>
  );
}
