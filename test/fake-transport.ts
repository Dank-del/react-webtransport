import type {
  TransportFactory,
  WebTransportBidirectionalStreamLike,
  WebTransportLike,
} from "../src";
import {
  ReadableStream as NodeReadableStream,
  WritableStream as NodeWritableStream,
} from "node:stream/web";

export class Deferred<T> {
  readonly promise: Promise<T>;
  resolve!: (value: T | PromiseLike<T>) => void;
  reject!: (reason?: unknown) => void;

  constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

export class FakeTransport implements WebTransportLike {
  readonly readyDeferred = new Deferred<void>();
  readonly closedDeferred = new Deferred<WebTransportCloseInfo>();
  readonly ready = this.readyDeferred.promise;
  readonly closed = this.closedDeferred.promise;
  readonly sentDatagrams: Uint8Array[] = [];
  readonly bidirectionalStreams: WebTransportBidirectionalStreamLike[] = [];
  readonly unidirectionalStreams: WritableStream<Uint8Array>[] = [];
  readonly datagrams;
  closeCalls = 0;

  private datagramController!: ReadableStreamDefaultController<Uint8Array>;

  constructor(readonly maxDatagramSize = 1200) {
    this.datagrams = {
      maxDatagramSize,
      readable: new NodeReadableStream<Uint8Array>({
        start: (controller) => {
          this.datagramController = controller;
        },
      }),
      writable: new NodeWritableStream<Uint8Array>({
        write: (data) => {
          this.sentDatagrams.push(new Uint8Array(data));
        },
      }),
    } as unknown as WebTransportLike["datagrams"];
  }

  accept(): void {
    this.readyDeferred.resolve();
  }

  receiveDatagram(data: Uint8Array): void {
    this.datagramController.enqueue(data);
  }

  remoteClose(info: WebTransportCloseInfo = {}): void {
    this.datagramController.close();
    this.closedDeferred.resolve(info);
  }

  close(): void {
    this.closeCalls += 1;
    this.remoteClose({ closeCode: 0, reason: "client closed" });
  }

  async createBidirectionalStream(): Promise<WebTransportBidirectionalStreamLike> {
    const stream = {
      readable: new NodeReadableStream<Uint8Array>(),
      writable: new NodeWritableStream<Uint8Array>(),
    } as unknown as WebTransportBidirectionalStreamLike;
    this.bidirectionalStreams.push(stream);
    return stream;
  }

  async createUnidirectionalStream(): Promise<WritableStream<Uint8Array>> {
    const stream = new NodeWritableStream<Uint8Array>() as WritableStream<Uint8Array>;
    this.unidirectionalStreams.push(stream);
    return stream;
  }
}

export function fakeFactory(transports: FakeTransport[]): TransportFactory {
  return () => {
    const transport = new FakeTransport();
    transports.push(transport);
    return transport;
  };
}
