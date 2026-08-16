export type WebTransportStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "closing"
  | "closed"
  | "error"
  | "unsupported";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type WebTransportUrl = string | (() => string | Promise<string>);

export interface WebTransportDatagramsLike {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  readonly maxDatagramSize?: number;
}

export interface WebTransportBidirectionalStreamLike {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
}

export interface WebTransportLike {
  readonly ready: Promise<void>;
  readonly closed: Promise<WebTransportCloseInfo>;
  readonly datagrams: WebTransportDatagramsLike;
  close(closeInfo?: WebTransportCloseInfo): void;
  createBidirectionalStream(
    options?: WebTransportSendStreamOptions,
  ): Promise<WebTransportBidirectionalStreamLike>;
  createUnidirectionalStream(
    options?: WebTransportSendStreamOptions,
  ): Promise<WritableStream<Uint8Array>>;
}

export type TransportFactory = (url: string, options?: WebTransportOptions) => WebTransportLike;

export interface WebTransportState {
  readonly status: WebTransportStatus;
  readonly error: Error | null;
  readonly transport: WebTransportLike | null;
  readonly maxDatagramSize: number | null;
  readonly lastCloseInfo: WebTransportCloseInfo | null;
}

export interface JsonDatagramError {
  readonly error: Error;
  readonly data: Uint8Array;
}

export interface WebTransportControllerOptions {
  readonly url: WebTransportUrl;
  readonly options?: WebTransportOptions;
  readonly transportFactory?: TransportFactory;
}

export interface UseWebTransportDatagramsOptions {
  readonly onDatagram?: (data: Uint8Array) => void;
  readonly onJson?: (value: JsonValue) => void;
  readonly onJsonError?: (event: JsonDatagramError) => void;
}
