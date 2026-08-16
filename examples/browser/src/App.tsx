import { useMemo, useState } from "react";
import {
  WebTransportProvider,
  useWebTransport,
  useWebTransportDatagrams,
  useWebTransportStreams,
} from "react-webtransport";

const endpoint = import.meta.env.VITE_WEBTRANSPORT_URL ?? "https://127.0.0.1:4433/wt/echo/";

export function App() {
  const options = useMemo<WebTransportOptions>(() => {
    const encodedHash = import.meta.env.VITE_CERTIFICATE_HASH;
    if (!encodedHash) return {};
    return {
      serverCertificateHashes: [
        {
          algorithm: "sha-256",
          value: Uint8Array.from(atob(encodedHash), (character) => character.charCodeAt(0)),
        },
      ],
    };
  }, []);

  return (
    <WebTransportProvider autoConnect={false} url={endpoint} options={options}>
      <EchoPanel />
    </WebTransportProvider>
  );
}

function EchoPanel() {
  const { status, error, connect, reconnect, close } = useWebTransport();
  const [rawEcho, setRawEcho] = useState("waiting");
  const [jsonEcho, setJsonEcho] = useState("waiting");
  const [streamEcho, setStreamEcho] = useState("waiting");
  const [actionError, setActionError] = useState<string | null>(null);
  const { send, sendJson, maxDatagramSize } = useWebTransportDatagrams({
    onDatagram: (data) => setRawEcho(new TextDecoder().decode(data)),
    onJson: (value) => setJsonEcho(JSON.stringify(value)),
  });
  const { createBidirectionalStream } = useWebTransportStreams();

  const run = (action: () => Promise<unknown>) => {
    setActionError(null);
    void action().catch((cause: unknown) => {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    });
  };

  const sendStream = async () => {
    const stream = await createBidirectionalStream();
    const writer = stream.writable.getWriter();
    await writer.write(new TextEncoder().encode("hello stream"));
    await writer.close();

    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    setStreamEcho(new TextDecoder().decode(join(chunks)));
  };

  return (
    <main>
      <p className="eyebrow">Django Channels × React</p>
      <h1>WebTransport echo</h1>
      <p className="lede">A real HTTP/3 connection using react-webtransport.</p>

      <section className="status-card" aria-label="Connection details">
        <span>Status</span>
        <output aria-label="Connection status" data-status={status}>
          {status}
        </output>
        <small>Maximum datagram: {maxDatagramSize ?? "unknown"}</small>
      </section>

      <div className="actions">
        <button type="button" onClick={() => run(connect)}>
          Connect
        </button>
        <button type="button" onClick={() => run(reconnect)}>
          Reconnect
        </button>
        <button type="button" onClick={() => run(close)}>
          Close
        </button>
        <button
          type="button"
          onClick={() => run(() => send(new TextEncoder().encode("hello raw")))}
        >
          Send raw datagram
        </button>
        <button type="button" onClick={() => run(() => sendJson({ kind: "json", ok: true }))}>
          Send JSON datagram
        </button>
        <button type="button" onClick={() => run(sendStream)}>
          Send bidirectional stream
        </button>
      </div>

      <dl>
        <div>
          <dt>Raw echo</dt>
          <dd>{rawEcho}</dd>
        </div>
        <div>
          <dt>JSON echo</dt>
          <dd>{jsonEcho}</dd>
        </div>
        <div>
          <dt>Stream echo</dt>
          <dd>{streamEcho}</dd>
        </div>
      </dl>

      {(error || actionError) && <p role="alert">{actionError ?? error?.message}</p>}
    </main>
  );
}

function join(chunks: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
