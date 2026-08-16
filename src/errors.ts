export type WebTransportClientErrorCode =
  | "UNSUPPORTED"
  | "URL_RESOLUTION_FAILED"
  | "CONNECTION_FAILED"
  | "NOT_CONNECTED";

export class WebTransportClientError extends Error {
  readonly code: WebTransportClientErrorCode;

  constructor(code: WebTransportClientErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "WebTransportClientError";
    this.code = code;
  }
}

export function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
