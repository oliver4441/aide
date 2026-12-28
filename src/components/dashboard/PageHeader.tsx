import type { ReactNode } from "react";

interface PageHeaderProps {
  kicker?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

/** Shared interior page header so every dashboard route opens the same way. */
export default function PageHeader({ kicker, title, description, actions }: PageHeaderProps) {
  return (
    <header className="dash-page-head">
      <div className="dash-page-head-copy">
        {kicker && <p className="dash-page-kicker">{kicker}</p>}
        <h1 className="dash-page-title">{title}</h1>
        {description && <p className="dash-page-copy">{description}</p>}
      </div>
      {actions && <div className="dash-page-actions">{actions}</div>}
    </header>
  );
}
