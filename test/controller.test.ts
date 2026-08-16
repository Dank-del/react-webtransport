import { describe, expect, test } from "bun:test";
import { WebTransportClientError, WebTransportController, nativeTransportFactory } from "../src";
import { Deferred, FakeTransport, fakeFactory } from "./fake-transport";

describe("WebTransportController", () => {
  test("connects once, shares the datagram writer, and closes idempotently", async () => {
    const transports: FakeTransport[] = [];
    const controller = new WebTransportController({
      url: "https://localhost:4433/wt/echo/",
      transportFactory: fakeFactory(transports),
    });

    const first = controller.connect();
    const second = controller.connect();
    await until(() => transports.length === 1);
    expect(transports).toHaveLength(1);
    transports[0]?.accept();
    await Promise.all([first, second]);

    expect(controller.store.state.status).toBe("connected");
    expect(controller.store.state.maxDatagramSize).toBe(1200);
    await controller.sendDatagram(new Uint8Array([1, 2, 3]));
    expect(transports[0]?.sentDatagrams).toEqual([new Uint8Array([1, 2, 3])]);

    await controller.close({ closeCode: 7, reason: "done" });
    await controller.close();
    expect(transports[0]?.closeCalls).toBe(1);
    expect(controller.store.state.status).toBe("closed");
  });

  test("resolves a fresh URL on every reconnect", async () => {
    const transports: FakeTransport[] = [];
    const urls: string[] = [];
    let ticket = 0;
    const controller = new WebTransportController({
      url: async () => `https://localhost:4433/wt/echo/?ticket=${++ticket}`,
      transportFactory: (url) => {
        urls.push(url);
        const transport = new FakeTransport();
        transports.push(transport);
        return transport;
      },
    });

    const connected = controller.connect();
    await until(() => transports.length === 1);
    transports[0]?.accept();
    await connected;

    const reconnected = controller.reconnect();
    await until(() => transports.length === 2);
    transports[1]?.accept();
    await reconnected;

    expect(urls).toEqual([
      "https://localhost:4433/wt/echo/?ticket=1",
      "https://localhost:4433/wt/echo/?ticket=2",
    ]);
  });

  test("fans out raw and JSON datagrams from one reader", async () => {
    const transport = new FakeTransport();
    const controller = new WebTransportController({
      url: "https://localhost/",
      transportFactory: () => transport,
    });
    const raw: Uint8Array[] = [];
    const json: unknown[] = [];
    const jsonErrors: Error[] = [];
    controller.onDatagram((data) => raw.push(data));
    controller.onJson((value) => json.push(value));
    controller.onJsonError(({ error }) => jsonErrors.push(error));

    const connecting = controller.connect();
    transport.accept();
    await connecting;
    transport.receiveDatagram(new TextEncoder().encode('{"ok":true}'));
    transport.receiveDatagram(new Uint8Array([255]));
    await until(() => raw.length === 2);

    expect(raw).toHaveLength(2);
    expect(json).toEqual([{ ok: true }]);
    expect(jsonErrors).toHaveLength(1);
    await controller.close();
  });

  test("sends JSON and exposes raw client-created streams", async () => {
    const transport = new FakeTransport();
    const controller = new WebTransportController({
      url: "https://localhost/",
      transportFactory: () => transport,
    });
    const connecting = controller.connect();
    transport.accept();
    await connecting;

    await controller.sendJson({ message: "hello" });
    await controller.createBidirectionalStream();
    await controller.createUnidirectionalStream();

    expect(new TextDecoder().decode(transport.sentDatagrams[0])).toBe('{"message":"hello"}');
    expect(transport.bidirectionalStreams).toHaveLength(1);
    expect(transport.unidirectionalStreams).toHaveLength(1);
    await controller.close();
  });

  test("rejects operations while disconnected with a typed error", async () => {
    const controller = new WebTransportController({
      url: "https://localhost/",
      transportFactory: () => new FakeTransport(),
    });

    try {
      await controller.sendDatagram(new Uint8Array([1]));
      throw new Error("Expected sendDatagram to reject");
    } catch (error) {
      expect(error).toBeInstanceOf(WebTransportClientError);
      expect((error as WebTransportClientError).code).toBe("NOT_CONNECTED");
    }
  });

  test("ignores completion from a connection closed while still opening", async () => {
    const transport = new FakeTransport();
    const controller = new WebTransportController({
      url: "https://localhost/",
      transportFactory: () => transport,
    });

    const connecting = controller.connect();
    await controller.close();
    transport.accept();
    await connecting;

    expect(controller.store.state.status).toBe("closed");
    expect(controller.store.state.transport).toBeNull();
  });

  test("reconnect supersedes an in-flight URL resolution", async () => {
    const firstUrl = new Deferred<string>();
    const transports: FakeTransport[] = [];
    let resolverCalls = 0;
    const controller = new WebTransportController({
      url: () => {
        resolverCalls += 1;
        return resolverCalls === 1 ? firstUrl.promise : "https://localhost/new-ticket";
      },
      transportFactory: fakeFactory(transports),
    });

    const firstConnection = controller.connect();
    await until(() => resolverCalls === 1);
    const reconnection = controller.reconnect();
    await until(() => resolverCalls === 2 && transports.length === 1);
    transports[0]?.accept();
    await reconnection;

    firstUrl.resolve("https://localhost/stale-ticket");
    await firstConnection;
    expect(controller.store.state.status).toBe("connected");
    expect(transports).toHaveLength(1);
    await controller.close();
  });

  test("marks clean remote closes as closed", async () => {
    const transport = new FakeTransport();
    const controller = new WebTransportController({
      url: "https://localhost/",
      transportFactory: () => transport,
    });
    const connecting = controller.connect();
    transport.accept();
    await connecting;
    transport.remoteClose({ closeCode: 42, reason: "server done" });
    await until(() => controller.store.state.status === "closed");

    expect(controller.store.state.lastCloseInfo).toEqual({
      closeCode: 42,
      reason: "server done",
    });
  });

  test("reports native WebTransport as unsupported without touching browser globals at import", () => {
    const original = globalThis.WebTransport;
    Reflect.deleteProperty(globalThis, "WebTransport");
    try {
      expect(() => nativeTransportFactory("https://localhost/")).toThrow(
        "WebTransport is not available",
      );
    } finally {
      if (original) Object.assign(globalThis, { WebTransport: original });
    }
  });
});

async function until(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await Bun.sleep(1);
  }
  throw new Error("Condition was not met");
}
