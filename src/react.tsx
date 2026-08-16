"use client";

import { useSelector } from "@tanstack/react-store";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo } from "react";
import { WebTransportController } from "./controller";
import type {
  TransportFactory,
  UseWebTransportDatagramsOptions,
  WebTransportControllerOptions,
  WebTransportUrl,
} from "./types";

const WebTransportContext = createContext<WebTransportController | null>(null);

export interface WebTransportProviderProps {
  readonly url: WebTransportUrl;
  readonly options?: WebTransportOptions;
  readonly transportFactory?: TransportFactory;
  readonly autoConnect?: boolean;
  readonly children: ReactNode;
}

export function WebTransportProvider({
  url,
  options,
  transportFactory,
  autoConnect = true,
  children,
}: WebTransportProviderProps) {
  const controller = useMemo(() => {
    const config: WebTransportControllerOptions = { url };
    if (options) Object.assign(config, { options });
    if (transportFactory) Object.assign(config, { transportFactory });
    return new WebTransportController(config);
  }, [url, options, transportFactory]);

  useEffect(() => {
    if (autoConnect) void controller.connect().catch(() => undefined);
    return () => void controller.close();
  }, [autoConnect, controller]);

  return <WebTransportContext.Provider value={controller}>{children}</WebTransportContext.Provider>;
}

export function useWebTransport() {
  const controller = useController();
  const state = useSelector(controller.store, (snapshot) => snapshot);
  const connect = useCallback(() => controller.connect(), [controller]);
  const reconnect = useCallback(() => controller.reconnect(), [controller]);
  const close = useCallback(
    (closeInfo?: WebTransportCloseInfo) => controller.close(closeInfo),
    [controller],
  );

  return useMemo(
    () => ({ ...state, controller, connect, reconnect, close }),
    [state, controller, connect, reconnect, close],
  );
}

export function useWebTransportDatagrams(options: UseWebTransportDatagramsOptions = {}) {
  const controller = useController();
  const maxDatagramSize = useSelector(controller.store, (snapshot) => snapshot.maxDatagramSize);

  useEffect(() => {
    const unsubscribers = [
      options.onDatagram ? controller.onDatagram(options.onDatagram) : null,
      options.onJson ? controller.onJson(options.onJson) : null,
      options.onJsonError ? controller.onJsonError(options.onJsonError) : null,
    ];

    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe?.();
    };
  }, [controller, options.onDatagram, options.onJson, options.onJsonError]);

  const send = useCallback((data: BufferSource) => controller.sendDatagram(data), [controller]);
  const sendJson = useCallback(
    (value: Parameters<WebTransportController["sendJson"]>[0]) => controller.sendJson(value),
    [controller],
  );

  return useMemo(() => ({ send, sendJson, maxDatagramSize }), [send, sendJson, maxDatagramSize]);
}

export function useWebTransportStreams() {
  const controller = useController();
  const createBidirectionalStream = useCallback(
    (options?: WebTransportSendStreamOptions) => controller.createBidirectionalStream(options),
    [controller],
  );
  const createUnidirectionalStream = useCallback(
    (options?: WebTransportSendStreamOptions) => controller.createUnidirectionalStream(options),
    [controller],
  );

  return useMemo(
    () => ({ createBidirectionalStream, createUnidirectionalStream }),
    [createBidirectionalStream, createUnidirectionalStream],
  );
}

function useController(): WebTransportController {
  const controller = useContext(WebTransportContext);
  if (!controller) {
    throw new Error("react-webtransport hooks must be used inside WebTransportProvider.");
  }
  return controller;
}
