import { t } from "../i18n";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Confirmation = { action: string; target: string; description: string; danger?: boolean };
type Confirm = (options: Confirmation) => Promise<boolean>;
const ConfirmContext = createContext<Confirm | null>(null);

export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("Missing ConfirmProvider");
  return confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<Confirmation | null>(null);
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useCallback<Confirm>((next) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      setOptions(next);
    });
  }, []);

  useEffect(() => {
    if (options) dialog.current?.showModal();
  }, [options]);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = null;
    },
    [],
  );

  function finish(accepted: boolean) {
    dialog.current?.close();
    pending.current?.(accepted);
    pending.current = null;
    setOptions(null);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <dialog
          ref={dialog}
          className="confirm-dialog"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-target confirm-description"
          onCancel={(event) => {
            event.preventDefault();
            finish(false);
          }}
        >
          <h2 id="confirm-title">{t("确认")}{options.action}？</h2>
          <code id="confirm-target">{options.target}</code>
          <p id="confirm-description">{options.description}</p>
          <div className="actions">
            <button type="button" autoFocus onClick={() => finish(false)}>
              {t("取消")}
            </button>
            <button type="button" className={options.danger ? "danger" : "primary"} onClick={() => finish(true)}>
              {t("确认")}{options.action}
            </button>
          </div>
        </dialog>
      )}
    </ConfirmContext.Provider>
  );
}
