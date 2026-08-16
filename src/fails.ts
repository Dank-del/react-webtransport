"use client";

import { WebTransportPolyfill } from "@fails-components/webtransport";
import type { TransportFactory, WebTransportLike } from "./types";

/**
 * Uses the fails-components implementation. Its WebSocket fallback requires the
 * matching fails-components server and is not implemented by channels-webtransport.
 */
export const failsTransportFactory: TransportFactory = (url, options) =>
  new WebTransportPolyfill(
    url,
    options as ConstructorParameters<typeof WebTransportPolyfill>[1],
  ) as unknown as WebTransportLike;
