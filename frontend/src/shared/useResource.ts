import { t } from "../i18n";
import { useEffect, useState } from "react";
import { api, errorMessage } from "./api";

type Resource<T> = { path: string; revision: number; data?: T; error: string };

// A refresh can keep the prior result visible, but a new target must never inherit it.
export function useResource<T>(path: string, refresh = 0) {
  const [result, setResult] = useState<Resource<T>>();
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, revision: refresh, data, error: "" });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setResult({ path, revision: refresh, error: errorMessage(reason, t("读取失败")) });
      });
    return () => controller.abort();
  }, [path, refresh]);

  const current = result?.path === path ? result : undefined;
  const loading = current?.revision !== refresh;
  return { data: current?.data, error: loading ? "" : (current?.error ?? ""), loading };
}
