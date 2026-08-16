import { readFile } from "node:fs/promises";
import { Http3Server, quicheLoaded } from "@fails-components/webtransport";

const [certificatePath, privateKeyPath] = process.argv.slice(2);
if (!certificatePath || !privateKeyPath) {
  throw new Error("Usage: node scripts/e2e-server.mjs CERTIFICATE PRIVATE_KEY");
}

await quicheLoaded;

const server = new Http3Server({
  host: "127.0.0.1",
  port: 4433,
  secret: "react-webtransport-local-e2e",
  cert: await readFile(certificatePath, "utf8"),
  privKey: await readFile(privateKeyPath, "utf8"),
});

const sessions = server.sessionStream("/wt/echo/");
const sessionReader = sessions.getReader();

async function echoBidirectionalStreams(session) {
  const reader = session.incomingBidirectionalStreams.getReader();
  for (;;) {
    const { done, value: stream } = await reader.read();
    if (done) return;
    void stream.readable.pipeTo(stream.writable);
  }
}

async function acceptSessions() {
  for (;;) {
    const { done, value: session } = await sessionReader.read();
    if (done) return;
    await session.ready;
    void session.datagrams.readable.pipeTo(session.datagrams.writable);
    void echoBidirectionalStreams(session);
  }
}

void acceptSessions();
server.startServer();
await server.ready;
console.log("WebTransport echo listening on udp://127.0.0.1:4433");

async function shutdown() {
  await server.stopServer();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
