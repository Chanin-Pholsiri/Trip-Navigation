/**
 * WebSocket service for real-time group location sharing.
 *
 * Usage:
 *   const ws = new TripWebSocket({ userId, tripId, onBroadcast });
 *   ws.connect();
 *   ws.sendLocation({ lat, lng, shareLocation });
 *   ws.disconnect();
 */

export type UserLocation = {
  userId: string;
  lat: number;
  lng: number;
  shareLocation: boolean;
};

export type LocationBroadcast = {
  type: "location_broadcast";
  tripId: string;
  users: UserLocation[];
};

type LocationUpdatePayload = {
  lat: number;
  lng: number;
  shareLocation: boolean;
};

export type WsConnectionStatus = "connecting" | "connected" | "disconnected" | "error";

type TripWebSocketOptions = {
  userId: string;
  tripId: string;
  onBroadcast: (data: LocationBroadcast) => void;
  onStatusChange?: (status: WsConnectionStatus) => void;
};

const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_BASE_URL ?? "ws://localhost:8080";

const RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECT_ATTEMPTS = 5;

export class TripWebSocket {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = true;
  private lastPayload: LocationUpdatePayload | null = null;

  constructor(private readonly opts: TripWebSocketOptions) {}

  /** Open the WebSocket connection. */
  connect(): void {
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;
    this._open();
  }

  /** Close the connection and stop any reconnection attempts. */
  disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.opts.onStatusChange?.("disconnected");
  }

  /** Send a location update to the server. */
  sendLocation(payload: LocationUpdatePayload): void {
    this.lastPayload = payload;

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const message = {
      type: "location_update",
      userId: this.opts.userId,
      tripId: this.opts.tripId,
      lat: payload.lat,
      lng: payload.lng,
      shareLocation: payload.shareLocation,
    };

    this.ws.send(JSON.stringify(message));
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  // — private ----------------------------------------------------------------

  private _open(): void {
    const url = `${WS_BASE_URL}/ws?userId=${encodeURIComponent(
      this.opts.userId
    )}&tripId=${encodeURIComponent(this.opts.tripId)}`;

    this.opts.onStatusChange?.("connecting");
    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.opts.onStatusChange?.("connected");

      // Re-send the last known location immediately after reconnect.
      if (this.lastPayload) {
        this.sendLocation(this.lastPayload);
      }
    };

    this.ws.onmessage = (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as LocationBroadcast;
        if (data.type === "location_broadcast") {
          this.opts.onBroadcast(data);
        }
      } catch {
        // Ignore malformed messages.
      }
    };

    this.ws.onerror = () => {
      this.opts.onStatusChange?.("error");
    };

    this.ws.onclose = () => {
      this.ws = null;
      if (
        this.shouldReconnect &&
        this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS
      ) {
        this.reconnectAttempts++;
        this.opts.onStatusChange?.("connecting");
        this.reconnectTimer = setTimeout(() => {
          this._open();
        }, RECONNECT_DELAY_MS);
      } else {
        this.opts.onStatusChange?.("disconnected");
      }
    };
  }
}
