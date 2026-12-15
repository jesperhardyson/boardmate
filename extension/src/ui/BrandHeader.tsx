import { brandMark } from "./brand";

export interface BrandHeaderProps {
  subtitle: string;
  /** Small badge after the name (e.g. "Organization"). */
  badge?: string;
}

export function BrandHeader({ subtitle, badge }: BrandHeaderProps) {
  return (
    <header className="dt-header">
      <img
        className="dt-avatar"
        src={brandMark()}
        alt=""
        width={44}
        height={44}
      />
      <div>
        <h1 className="dt-title">
          Boardmate
          {badge && <span className="dt-title-badge">{badge}</span>}
        </h1>
        <p className="dt-subtitle">{subtitle}</p>
      </div>
    </header>
  );
}
