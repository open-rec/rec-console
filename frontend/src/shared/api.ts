import { t, message as translateDetail } from "../i18n";
type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

export function errorMessage(reason: unknown, fallback = t("操作失败")): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

// FastAPI validation errors include the submitted input. Display only the field and reason.
function detailMessage(detail: unknown): string {
  if (typeof detail === "string") return translateDetail(detail);
  if (Array.isArray(detail)) return detail.map(detailMessage).filter(Boolean).join("；");
  if (!detail || typeof detail !== "object") return "";
  const { loc, msg, message, detail: nested } = detail as Record<string, unknown>;
  const field = Array.isArray(loc) ? loc.filter((part) => part !== "body").join(".") : "";
  const text = detailMessage(msg ?? message ?? nested);
  return field && text ? `${field} · ${text}` : text;
}

export async function api<T>(path: string, { method = "GET", body, signal }: RequestOptions = {}): Promise<T> {
  const request: RequestInit = { method, signal };
  if (body !== undefined) {
    request.headers = { "Content-Type": "application/json" };
    request.body = JSON.stringify(body);
  }
  const response = await fetch(path, request).catch((reason) => {
    if (signal?.aborted) throw reason;
    throw new Error(t("无法连接控制台服务，请检查网络后重试"));
  });
  if (!response.ok) {
    const reason = await response.json().catch(() => null);
    throw new Error(detailMessage(reason?.detail ?? reason?.message) || t("请求失败 ({0})", response.status));
  }
  if (response.status === 204) return undefined as T;
  try {
    return await response.json();
  } catch (reason) {
    if (signal?.aborted) throw reason;
    throw new Error(t("服务返回的数据格式异常"));
  }
}
