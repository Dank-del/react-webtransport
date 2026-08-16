import { Store } from "@tanstack/react-store";
import mitt, { type Emitter } from "mitt";
import { toError, WebTransportClientError } from "./errors";
import type {
  JsonDatagramError,
  JsonValue,
  TransportFactory,
  WebTransportBidirectionalStreamLike,
  WebTransportControllerOptions,
  WebTransportLike,
  WebTransportState,
} from "./types";

type ControllerEvents = {
  datagram: Uint8Array;
  json: JsonValue;
  jsonError: JsonDatagramError;
};

const initialState: WebTransportState = {
  status: "idle",
  error: null,
  transport: null,
  maxDatagramSize: null,
  lastCloseInfo: null,
};

export const nativeTransportFactory: TransportFactory = (url, options) => {
  if (typeof WebTransport !== "function") {
    throw new WebTransportClientError(
      "UNSUPPORTED",
      "WebTransport is not available in this browser.",
    );
  }

  return new WebTransport(url, options) as unknown as WebTransportLike;
};

export class WebTransportController {
  readonly store = new Store<WebTransportState>(initialState);

  private readonly url;
  private readonly options;
  private readonly transportFactory;
  private readonly events: Emitter<ControllerEvents> = mitt<ControllerEvents>();
  private transport: WebTransportLike | null = null;
  private datagramReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private datagramWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private connectPromise: Promise<void> | null = null;
  private generation = 0;
  private jsonSubscriberCount = 0;

  constructor(config: WebTransportControllerOptions) {
    this.url = config.url;
    this.options = config.options;
    this.transportFactory = config.transportFactory ?? nativeTransportFactory;
  }

  async connect(): Promise<void> {
    if (this.store.state.status === "connected") return;
    if (this.connectPromise) return this.connectPromise;

    const generation = ++this.generation;
    const promise = this.open(generation);
    this.connectPromise = promise;

    try {
      await promise;
    } finally {
      if (this.connectPromise === promise) this.connectPromise = null;
    }
  }

  async reconnect(): Promise<void> {
    await this.close();
    await this.connect();
  }

  async close(closeInfo?: WebTransportCloseInfo): Promise<void> {
    const generation = ++this.generation;
    this.connectPromise = null;
    const transport = this.transport;
    this.transport = null;

    if (!transport) {
      this.setState({
        status: "closed",
        error: null,
        transport: null,
        maxDatagramSize: null,
        lastCloseInfo: closeInfo ?? null,
      });
      return;
    }

    this.setState({ status: "closing", transport: null, maxDatagramSize: null });
    await this.releaseDatagrams();

    try {
      transport.close(closeInfo);
      await transport.closed;
    } catch {
      // A caller-requested close is complete even when the browser reports a transport error.
    }

    if (generation === this.generation) {
      this.setState({
        status: "closed",
        error: null,
        transport: null,
        maxDatagramSize: null,
        lastCloseInfo: closeInfo ?? null,
      });
    }
  }

  async sendDatagram(data: BufferSource): Promise<void> {
    const writer = this.connectedWriter();
    await writer.ready;
    await writer.write(copyBufferSource(data));
  }

  async sendJson(value: JsonValue): Promise<void> {
    await this.sendDatagram(new TextEncoder().encode(JSON.stringify(value)));
  }

  async createBidirectionalStream(
    options?: WebTransportSendStreamOptions,
  ): Promise<WebTransportBidirectionalStreamLike> {
    return this.connectedTransport().createBidirectionalStream(options);
  }

  async createUnidirectionalStream(
    options?: WebTransportSendStreamOptions,
  ): Promise<WritableStream<Uint8Array>> {
    return this.connectedTransport().createUnidirectionalStream(options);
  }

  onDatagram(listener: (data: Uint8Array) => void): () => void {
    this.events.on("datagram", listener);
    return () => this.events.off("datagram", listener);
  }

  onJson(listener: (value: JsonValue) => void): () => void {
    this.jsonSubscriberCount += 1;
    this.events.on("json", listener);
    let active = true;

    return () => {
      if (!active) return;
      active = false;
      this.jsonSubscriberCount -= 1;
      this.events.off("json", listener);
    };
  }

  onJsonError(listener: (event: JsonDatagramError) => void): () => void {
    this.jsonSubscriberCount += 1;
    this.events.on("jsonError", listener);
    let active = true;

    return () => {
      if (!active) return;
      active = false;
      this.jsonSubscriberCount -= 1;
      this.events.off("jsonError", listener);
    };
  }

  private async open(generation: number): Promise<void> {
    this.setState({
      status: "connecting",
      error: null,
      transport: null,
      maxDatagramSize: null,
      lastCloseInfo: null,
    });

    try {
      const url = await this.resolveUrl();
      if (generation !== this.generation) return;

      const transport = this.transportFactory(url, this.options);
      this.transport = transport;
      this.observeClosed(transport, generation);

      await transport.ready;
      if (generation !== this.generation || this.transport !== transport) return;

      this.datagramReader = transport.datagrams.readable.getReader();
      this.datagramWriter = transport.datagrams.writable.getWriter();
      this.setState({
        status: "connected",
        error: null,
        transport,
        maxDatagramSize: transport.datagrams.maxDatagramSize ?? null,
      });
      void this.readDatagrams(transport, generation);
    } catch (cause) {
      if (generation !== this.generation) return;

      const underlyingError = toError(cause);
      const error =
        cause instanceof WebTransportClientError
          ? cause
          : new WebTransportClientError(
              "CONNECTION_FAILED",
              `The WebTransport connection could not be established: ${underlyingError.message}`,
              { cause },
            );
      const status = error.code === "UNSUPPORTED" ? "unsupported" : "error";
      this.transport = null;
      await this.releaseDatagrams();
      this.setState({ status, error, transport: null, maxDatagramSize: null });
      throw error;
    }
  }

  private async resolveUrl(): Promise<string> {
    try {
      const url = typeof this.url === "function" ? await this.url() : this.url;
      if (!url.trim()) throw new Error("The resolved WebTransport URL is empty.");
      return url;
    } catch (cause) {
      throw new WebTransportClientError(
        "URL_RESOLUTION_FAILED",
        "The WebTransport URL could not be resolved.",
        { cause },
      );
    }
  }

  private observeClosed(transport: WebTransportLike, generation: number): void {
    void transport.closed.then(
      (closeInfo) => this.handleRemoteClose(transport, generation, closeInfo),
      (cause) => this.handleRemoteClose(transport, generation, null, toError(cause)),
    );
  }

  private handleRemoteClose(
    transport: WebTransportLike,
    generation: number,
    closeInfo: WebTransportCloseInfo | null,
    error: Error | null = null,
  ): void {
    if (generation !== this.generation || this.transport !== transport) return;

    this.generation += 1;
    this.transport = null;
    void this.releaseDatagrams();
    this.setState({
      status: error ? "error" : "closed",
      error,
      transport: null,
      maxDatagramSize: null,
      lastCloseInfo: closeInfo,
    });
  }

  private async readDatagrams(transport: WebTransportLike, generation: number): Promise<void> {
    const reader = this.datagramReader;
    if (!reader) return;

    try {
      while (generation === this.generation && this.transport === transport) {
        const { done, value } = await reader.read();
        if (done || generation !== this.generation || this.transport !== transport) return;

        const data = new Uint8Array(value);
        this.events.emit("datagram", data);
        if (this.jsonSubscriberCount > 0) this.emitJson(data);
      }
    } catch (cause) {
      if (generation !== this.generation || this.transport !== transport) return;
      this.handleRemoteClose(transport, generation, null, toError(cause));
    }
  }

  private emitJson(data: Uint8Array): void {
    try {
      this.events.emit("json", JSON.parse(new TextDecoder().decode(data)) as JsonValue);
    } catch (cause) {
      this.events.emit("jsonError", { error: toError(cause), data });
    }
  }

  private connectedTransport(): WebTransportLike {
    if (this.store.state.status !== "connected" || !this.transport) {
      throw new WebTransportClientError(
        "NOT_CONNECTED",
        "Connect the WebTransport session before using it.",
      );
    }
    return this.transport;
  }

  private connectedWriter(): WritableStreamDefaultWriter<Uint8Array> {
    this.connectedTransport();
    if (!this.datagramWriter) {
      throw new WebTransportClientError("NOT_CONNECTED", "The datagram writer is not available.");
    }
    return this.datagramWriter;
  }

  private async releaseDatagrams(): Promise<void> {
    const reader = this.datagramReader;
    this.datagramReader = null;
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // The stream may already have been closed by the transport.
      }
      reader.releaseLock();
    }

    const writer = this.datagramWriter;
    this.datagramWriter = null;
    if (writer) writer.releaseLock();
  }

  private setState(next: Partial<WebTransportState>): void {
    this.store.setState((previous) => ({ ...previous, ...next }));
  }
}

function copyBufferSource(data: BufferSource): Uint8Array {
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  }
  return new Uint8Array(data.slice(0));
}
