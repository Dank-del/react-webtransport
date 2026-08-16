import { expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { WebTransportProvider, useWebTransport, useWebTransportDatagrams } from "../src";
import { FakeTransport } from "./fake-transport";

test("provider shares one controller across hooks", async () => {
  const transport = new FakeTransport();

  function Harness() {
    const connection = useWebTransport();
    const datagrams = useWebTransportDatagrams();
    return (
      <div>
        <output aria-label="status">{connection.status}</output>
        <button type="button" onClick={() => void connection.connect()}>
          Connect
        </button>
        <button type="button" onClick={() => void datagrams.sendJson({ from: "react" })}>
          Send JSON
        </button>
      </div>
    );
  }

  render(
    <StrictMode>
      <WebTransportProvider
        autoConnect={false}
        url="https://localhost/"
        transportFactory={() => transport}
      >
        <Harness />
      </WebTransportProvider>
    </StrictMode>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  transport.accept();
  await waitFor(() => expect(screen.getByLabelText("status").textContent).toBe("connected"));
  fireEvent.click(screen.getByRole("button", { name: "Send JSON" }));
  await waitFor(() => expect(transport.sentDatagrams).toHaveLength(1));
  expect(new TextDecoder().decode(transport.sentDatagrams[0])).toBe('{"from":"react"}');
});

test("hooks fail clearly outside the provider", () => {
  function Invalid() {
    useWebTransport();
    return null;
  }

  expect(() => render(<Invalid />)).toThrow("must be used inside WebTransportProvider");
});
