import { offBody, offLink, offTitle } from "../i18n/en-project-off";

/**
 * Boardmate is off for the project: shown up front on every AI surface (whose inputs are then disabled),
 * and when a call answers "not enabled" (api/project-off.ts). `href` = the project settings page.
 */
export function ProjectOffNotice({ href }: { href?: string }) {
  return (
    <div className="dt-note dt-off" role="status">
      <strong>{offTitle()}</strong>
      <p>{offBody()}</p>
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {offLink()}
        </a>
      )}
    </div>
  );
}
