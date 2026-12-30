import { t } from "../i18n";
import type { ReactNode } from "react";

type HeaderProps = { eyebrow: string; title: string; subtitle: string; children?: ReactNode };

export function PageHeader({ eyebrow, title, subtitle, children }: HeaderProps) {
  return (
    <header>
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      {children}
    </header>
  );
}

type NoticeProps = { error?: string; message?: ReactNode; inline?: boolean };

export function Notice({ error, message, inline }: NoticeProps) {
  if (!error && !message) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`notice ${error ? "error" : "success"}${inline ? "" : " page-notice"}`}
    >
      {error || message}
    </div>
  );
}

export function LoadingState({ error, children }: { error?: string; children: ReactNode }) {
  if (error) return <Notice inline error={error} />;
  return (
    <div className="empty" role="status">
      {children}
    </div>
  );
}

type RefreshProps = { onClick: () => void; disabled?: boolean; children?: ReactNode };

export function RefreshButton({ onClick, disabled, children = t("刷新状态") }: RefreshProps) {
  return (
    <button type="button" className="refresh" disabled={disabled} onClick={onClick}>
      ↻ {children}
    </button>
  );
}
