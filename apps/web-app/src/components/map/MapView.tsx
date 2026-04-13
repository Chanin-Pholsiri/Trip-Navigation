"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { TripWebSocket, type UserLocation, type WsConnectionStatus } from "@/services/websocket";

// ─── Types ───────────────────────────────────────────────────────────────────

type LatLng = google.maps.LatLngLiteral;
type WsStatus = "idle" | WsConnectionStatus;

// ─── Constants ───────────────────────────────────────────────────────────────

const DEFAULT_CENTER: LatLng = { lat: 13.7563, lng: 100.5018 };
const LOCATION_SEND_INTERVAL_MS = 2000;

// ─── Google Maps loader ───────────────────────────────────────────────────────

/**
 * Load the Maps JS API the traditional way (script tag + libraries param).
 * All constructors (google.maps.Map, google.maps.Marker, etc.) are available
 * synchronously once the onload callback fires — no importLibrary() needed.
 *
 * Note: google.maps.importLibrary() is only available when using Google's
 * inline bootstrapper snippet, NOT a plain <script> tag. Using loading=async
 * on a plain script tag causes "importLibrary is not a function" at runtime.
 */
// Singleton promise — prevents concurrent calls from stacking duplicate listeners.
let mapsLoadPromise: Promise<void> | null = null;

function loadGoogleMapsApi(apiKey: string): Promise<void> {
  if (mapsLoadPromise) return mapsLoadPromise;

  mapsLoadPromise = new Promise((resolve, reject) => {
    if (typeof window === "undefined") return;
    if (window.google?.maps?.Map) { resolve(); return; }

    const script = document.createElement("script");
    script.id = "gmap-script";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      mapsLoadPromise = null; // allow retry on network error
      reject(new Error("Google Maps load failed"));
    };
    document.head.appendChild(script);
  });

  return mapsLoadPromise;
}

// ─── Marker helpers ───────────────────────────────────────────────────────────

const USER_COLORS = ["#4285f4", "#34a853", "#ea4335", "#fbbc04", "#9c27b0", "#00bcd4"];

function getMarkerIcon(color: string, isCurrentUser: boolean): google.maps.Symbol {
  return {
    path: google.maps.SymbolPath.CIRCLE,
    scale: isCurrentUser ? 10 : 8,
    fillColor: color,
    fillOpacity: 1,
    strokeColor: "#ffffff",
    strokeWeight: isCurrentUser ? 3 : 2,
  };
}

// ─── WS badge metadata ────────────────────────────────────────────────────────

const WS_COLOR: Record<WsStatus, string> = {
  idle: "#5f6368",
  connecting: "#fbbc04",
  connected: "#34a853",
  disconnected: "#80868b",
  error: "#ea4335",
};

const WS_LABEL: Record<WsStatus, string> = {
  idle: "ยังไม่เชื่อมต่อ",
  connecting: "กำลังเชื่อมต่อ…",
  connected: "เชื่อมต่อแล้ว",
  disconnected: "ตัดการเชื่อมต่อ",
  error: "เกิดข้อผิดพลาด",
};

function MiniToggle({ on }: { on: boolean }) {
  return (
    <div className={`gm-toggle-mini ${on ? "on" : ""}`}>
      <div className="gm-toggle-mini-knob" />
    </div>
  );
}

export default function MapView() {
  const stableId = useId();
  const [userId] = useState<string>(() => `user-${stableId.replace(/:/g, "")}`);

  const [tripInput, setTripInput] = useState<string>("trip-default");
  const [isJoined, setIsJoined] = useState<boolean>(false);

  const [shareLocation, setShareLocation] = useState<boolean>(true);
  const [viewGroupMap, setViewGroupMap] = useState<boolean>(true);

  const [currentPos, setCurrentPos] = useState<LatLng | null>(null);
  const [groupUsers, setGroupUsers] = useState<UserLocation[]>([]);

  const [statusText, setStatusText] = useState<string>("กำลังโหลดแผนที่…");
  const [wsStatus, setWsStatus] = useState<WsStatus>("idle");
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [sidebarView, setSidebarView] = useState<"menu" | "trip">("menu");

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompletePrediction[]>([]);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  const mapDivRef = useRef<HTMLDivElement>(null);

  const mapRef = useRef<google.maps.Map | null>(null);
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);
  const selfMarkerRef = useRef<google.maps.Marker | null>(null);
  const searchMarkerRef = useRef<google.maps.Marker | null>(null);
  const groupMarkersRef = useRef<Map<string, google.maps.Marker>>(new Map());

  const autocompleteServiceRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesServiceRef = useRef<google.maps.places.PlacesService | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wsRef = useRef<TripWebSocket | null>(null);
  const sendIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const colorMapRef = useRef<Map<string, string>>(new Map());

  // ── Colour assignment ────────────────────────────────────────────────────────

  const getColor = useCallback((uid: string): string => {
    if (!colorMapRef.current.has(uid)) {
      const idx = colorMapRef.current.size % USER_COLORS.length;
      colorMapRef.current.set(uid, USER_COLORS[idx]);
    }
    return colorMapRef.current.get(uid)!;
  }, []);

  // ── Search ───────────────────────────────────────────────────────────────────

  const handleSearchInput = useCallback((query: string) => {
    setSearchQuery(query);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    if (!query.trim()) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    searchDebounceRef.current = setTimeout(() => {
      autocompleteServiceRef.current?.getPlacePredictions(
        { input: query, region: "th" },
        (predictions, status) => {
          if (status === google.maps.places.PlacesServiceStatus.OK && predictions) {
            setSuggestions(predictions);
            setShowSuggestions(true);
          } else {
            setSuggestions([]);
            setShowSuggestions(false);
          }
        }
      );
    }, 300);
  }, []);

  const handleSelectPlace = useCallback((placeId: string, description: string) => {
    setSearchQuery(description);
    setShowSuggestions(false);
    setSuggestions([]);

    placesServiceRef.current?.getDetails(
      { placeId, fields: ["geometry", "name", "formatted_address"] },
      (place, status) => {
        if (status !== google.maps.places.PlacesServiceStatus.OK || !place?.geometry?.location) return;

        const pos: LatLng = {
          lat: place.geometry.location.lat(),
          lng: place.geometry.location.lng(),
        };

        mapRef.current?.setCenter(pos);
        mapRef.current?.setZoom(16);

        searchMarkerRef.current?.setMap(null);
        searchMarkerRef.current = new google.maps.Marker({
          map: mapRef.current!,
          position: pos,
          title: place.name ?? "Selected place",
        });

        infoWindowRef.current?.setContent(
          `<div style="color:#111827;max-width:260px">
            <strong>${place.name ?? "Selected place"}</strong><br/>
            ${place.formatted_address ?? ""}
          </div>`
        );
        infoWindowRef.current?.open({ map: mapRef.current!, anchor: searchMarkerRef.current });
        setStatusText(
          `สถานที่: ${place.name ?? "-"}\nLat: ${pos.lat.toFixed(6)}  Lng: ${pos.lng.toFixed(6)}`
        );
      }
    );
  }, []);

  // ── Google Maps init ─────────────────────────────────────────────────────────

  useEffect(() => {
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      setStatusText("ไม่พบ NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ใน .env.local");
      return;
    }

    let mounted = true;

    loadGoogleMapsApi(apiKey)
      .then(() => {
        if (!mounted || !mapDivRef.current) return;

        const map = new google.maps.Map(mapDivRef.current, {
          center: DEFAULT_CENTER,
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          rotateControl: false,
          zoomControl: true,
          zoomControlOptions: {
            position: google.maps.ControlPosition.RIGHT_BOTTOM,
          },
          gestureHandling: "greedy",
        });
        mapRef.current = map;
        infoWindowRef.current = new google.maps.InfoWindow();
        autocompleteServiceRef.current = new google.maps.places.AutocompleteService();
        placesServiceRef.current = new google.maps.places.PlacesService(map);

        setStatusText("แผนที่พร้อมใช้งาน\nกด 'ตำแหน่งปัจจุบัน' หรือค้นหาสถานที่เพื่อเริ่มต้น");
      })
      .catch((err: unknown) => {
        setStatusText(
          `โหลด Google Maps ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`
        );
      });

    return () => { mounted = false; };
  }, []);

  // ── Self marker ─────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!mapRef.current || !currentPos) return;

    if (!selfMarkerRef.current) {
      selfMarkerRef.current = new google.maps.Marker({
        map: mapRef.current,
        title: "ตำแหน่งของฉัน",
        zIndex: 100,
      });
    }
    selfMarkerRef.current.setPosition(currentPos);
    selfMarkerRef.current.setIcon(getMarkerIcon(getColor(userId), true));
  }, [currentPos, userId, getColor]);

  // ── Group markers ────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    const visible: UserLocation[] = viewGroupMap
      ? groupUsers.filter((u) => u.shareLocation && u.userId !== userId)
      : [];

    const visibleIds = new Set(visible.map((u) => u.userId));

    groupMarkersRef.current.forEach((marker, uid) => {
      if (!visibleIds.has(uid)) {
        marker.setMap(null);
        groupMarkersRef.current.delete(uid);
      }
    });

    visible.forEach((user) => {
      const pos: LatLng = { lat: user.lat, lng: user.lng };
      const color = getColor(user.userId);

      if (groupMarkersRef.current.has(user.userId)) {
        const marker = groupMarkersRef.current.get(user.userId)!;
        marker.setPosition(pos);
        marker.setIcon(getMarkerIcon(color, false));
      } else {
        const marker = new google.maps.Marker({
          map,
          position: pos,
          title: user.userId,
          icon: getMarkerIcon(color, false),
        });

        marker.addListener("click", () => {
          infoWindowRef.current?.setContent(
            `<div style="color:#111827"><strong>${user.userId}</strong><br/>Lat: ${user.lat.toFixed(6)}<br/>Lng: ${user.lng.toFixed(6)}</div>`
          );
          infoWindowRef.current?.open({ map, anchor: marker });
        });

        groupMarkersRef.current.set(user.userId, marker);
      }
    });
  }, [groupUsers, viewGroupMap, userId, getColor]);

  // ── Location sending ─────────────────────────────────────────────────────────

  const stopSendingLocation = useCallback(() => {
    if (sendIntervalRef.current) {
      clearInterval(sendIntervalRef.current);
      sendIntervalRef.current = null;
    }
  }, []);

  const startSendingLocation = useCallback(() => {
    if (sendIntervalRef.current) return;
    sendIntervalRef.current = setInterval(() => {
      if (!currentPos || !wsRef.current) return;
      wsRef.current.sendLocation({
        lat: currentPos.lat,
        lng: currentPos.lng,
        shareLocation,
      });
    }, LOCATION_SEND_INTERVAL_MS);
  }, [currentPos, shareLocation]);

  useEffect(() => {
    if (!isJoined) return;
    stopSendingLocation();
    startSendingLocation();
  }, [shareLocation, isJoined, startSendingLocation, stopSendingLocation]);

  // ── Join / leave trip ────────────────────────────────────────────────────────

  const joinTrip = useCallback(() => {
    const id = tripInput.trim();
    if (!id) return;

    wsRef.current?.disconnect();
    stopSendingLocation();
    setGroupUsers([]);

    const ws = new TripWebSocket({
      userId,
      tripId: id,
      onBroadcast: (data) => setGroupUsers(data.users),
      onStatusChange: setWsStatus,
    });

    wsRef.current = ws;
    ws.connect();
    setIsJoined(true);
    startSendingLocation();
    setStatusText(`เข้าร่วม Trip: ${id}\nUser ID: ${userId}`);
  }, [tripInput, userId, startSendingLocation, stopSendingLocation]);

  const leaveTrip = useCallback(() => {
    wsRef.current?.disconnect();
    wsRef.current = null;
    stopSendingLocation();
    setIsJoined(false);
    setGroupUsers([]);
    setWsStatus("idle");
    setStatusText("ออกจาก Trip แล้ว");
  }, [stopSendingLocation]);

  useEffect(() => {
    return () => {
      wsRef.current?.disconnect();
      stopSendingLocation();
    };
  }, [stopSendingLocation]);

  // ── My location ──────────────────────────────────────────────────────────────

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setStatusText("Browser นี้ไม่รองรับ Geolocation");
      return;
    }
    if (!mapRef.current) return;
    setStatusText("กำลังขอตำแหน่งปัจจุบัน…");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setCurrentPos(loc);
        mapRef.current!.setCenter(loc);
        mapRef.current!.setZoom(16);
        setStatusText(
          `ตำแหน่งปัจจุบัน\nLat: ${loc.lat.toFixed(6)}  Lng: ${loc.lng.toFixed(6)}`
        );
      },
      () =>
        setStatusText(
          "ไม่สามารถดึงตำแหน่งได้\nกรุณาอนุญาต Location ใน Browser"
        ),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleResetMap = () => {
    if (!mapRef.current) return;
    mapRef.current.setCenter(DEFAULT_CENTER);
    mapRef.current.setZoom(12);
    infoWindowRef.current?.close();
    searchMarkerRef.current?.setMap(null);
    searchMarkerRef.current = null;
    setStatusText("รีเซ็ตแผนที่แล้ว");
  };

  // ── Derived display values ───────────────────────────────────────────────────

  const visibleCount = viewGroupMap
    ? groupUsers.filter((u) => u.shareLocation && u.userId !== userId).length
    : 0;

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="gm-root">

      <div ref={mapDivRef} className="gm-map" />

      <div className="gm-searchbar">
        {/* Hamburger / close button */}
        <button
          className="gm-icon-btn"
          onClick={() => setPanelOpen((v) => !v)}
          aria-label="เปิด/ปิดแผง"
        >
          {panelOpen ? (
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path fill="currentColor" d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
            </svg>
          )}
        </button>

        <div className="gm-search-field">
          <input
            className="gm-search-input"
            placeholder="ค้นหาสถานที่"
            value={searchQuery}
            onChange={(e) => handleSearchInput(e.target.value)}
            onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
          />
          {showSuggestions && suggestions.length > 0 && (
            <ul className="gm-suggestions">
              {suggestions.map((s) => (
                <li
                  key={s.place_id}
                  className="gm-suggestion-item"
                  onMouseDown={() => handleSelectPlace(s.place_id, s.description)}
                >
                  <div className="gm-suggestion-main">{s.structured_formatting.main_text}</div>
                  <div className="gm-suggestion-secondary">{s.structured_formatting.secondary_text}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className={`gm-sidebar ${panelOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>

        {sidebarView === "menu" ? (
          <>
            {/* App header */}
            <div className="gm-sb-head">
              <div className="gm-sb-appname">Trip Navigation</div>
              <div className="gm-sb-userstrip">
                <div className="gm-sb-avatar">ME</div>
                <div className="gm-sb-user-info">
                  <div className="gm-sb-username">{userId.slice(0, 20)}…</div>
                  <div className="gm-ws-pill" style={{ background: WS_COLOR[wsStatus] }}>
                    <span className="gm-ws-dot" style={{ background: wsStatus === "connected" ? "#fff" : "rgba(255,255,255,0.7)" }} />
                    {WS_LABEL[wsStatus]}
                  </div>
                </div>
              </div>
            </div>

            <div className="gm-sb-divider" />

            {/* Menu items */}
            <nav>
              <div className="gm-menu-item" role="button" onClick={() => setSidebarView("trip")}>
                <div className="gm-menu-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M21 3L3 10.53v.98l6.84 2.65L12.48 21h.98L21 3z" />
                  </svg>
                </div>
                <span className="gm-menu-label">Trip ของฉัน</span>
                <div className="gm-menu-right">
                  {isJoined && <span className="gm-menu-badge" />}
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                    <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
                  </svg>
                </div>
              </div>

              <div className="gm-menu-item" role="button" onClick={handleUseCurrentLocation}>
                <div className="gm-menu-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0013 3.06V1h-2v2.06A8.994 8.994 0 003.06 11H1v2h2.06A8.994 8.994 0 0011 20.94V23h2v-2.06A8.994 8.994 0 0020.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z" />
                  </svg>
                </div>
                <span className="gm-menu-label">ตำแหน่งปัจจุบัน</span>
              </div>

              <div className="gm-menu-item" role="button" onClick={() => setShareLocation((v) => !v)}>
                <div className="gm-menu-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z" />
                  </svg>
                </div>
                <span className="gm-menu-label">แชร์ตำแหน่ง</span>
                <div className="gm-menu-right">
                  <MiniToggle on={shareLocation} />
                </div>
              </div>

              <div className="gm-menu-item" role="button" onClick={() => setViewGroupMap((v) => !v)}>
                <div className="gm-menu-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                  </svg>
                </div>
                <span className="gm-menu-label">ดูแผนที่กลุ่ม</span>
                <div className="gm-menu-right">
                  <MiniToggle on={viewGroupMap} />
                </div>
              </div>

              <div className="gm-menu-item" role="button" onClick={handleResetMap}>
                <div className="gm-menu-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z" />
                  </svg>
                </div>
                <span className="gm-menu-label">รีเซ็ตแผนที่</span>
              </div>
            </nav>

            <div className="gm-sb-divider" />

            <div className="gm-sb-section">
              <p className="gm-status-text">{statusText}</p>
            </div>
          </>
        ) : (
          <>
            {/* Trip sub-view header */}
            <div className="gm-sb-nav">
              <button className="gm-icon-btn" onClick={() => setSidebarView("menu")} aria-label="กลับ">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
                </svg>
              </button>
              <span className="gm-sb-nav-title">Trip ของฉัน</span>
            </div>

            <div className="gm-sb-divider" />

            <div className="gm-sb-section">
              <div className="gm-sb-section-label">TRIP ID</div>
              <input
                className="gm-input"
                placeholder="Trip ID เช่น trip-001"
                value={tripInput}
                onChange={(e) => setTripInput(e.target.value)}
                disabled={isJoined}
              />
              {isJoined ? (
                <button className="gm-btn gm-btn-danger" onClick={leaveTrip}>
                  ออกจาก Trip
                </button>
              ) : (
                <button
                  className="gm-btn gm-btn-primary"
                  onClick={joinTrip}
                  disabled={!tripInput.trim()}
                >
                  เข้าร่วม Trip
                </button>
              )}
            </div>

            {isJoined && (
              <>
                <div className="gm-sb-divider" />
                <div className="gm-sb-section">
                  <div className="gm-sb-section-label">สถานะ TRIP</div>
                  <div className="gm-trip-card">
                    <div className="gm-sb-kv" style={{ padding: "10px 14px 6px" }}>
                      <span className="gm-sb-key">Trip ID</span>
                      <span className="gm-sb-val mono">{tripInput}</span>
                    </div>
                    <div className="gm-sb-kv" style={{ padding: "6px 14px 10px" }}>
                      <span className="gm-sb-key">สมาชิกที่มองเห็น</span>
                      <span className="gm-sb-val">{visibleCount} คน</span>
                    </div>
                  </div>
                  <div className="gm-ws-pill" style={{ background: WS_COLOR[wsStatus], alignSelf: "flex-start" }}>
                    <span className="gm-ws-dot" style={{ background: wsStatus === "connected" ? "#fff" : "rgba(255,255,255,0.7)" }} />
                    {WS_LABEL[wsStatus]}
                  </div>
                </div>
              </>
            )}

            <div className="gm-sb-divider" />

            <div className="gm-sb-section">
              <div className="gm-sb-section-label">บันทึก</div>
              <p className="gm-status-text">{statusText}</p>
            </div>
          </>
        )}

        {/* Collapse / expand toggle */}
        <button
          className="gm-sb-collapse"
          onClick={() => {
            setSidebarCollapsed((v) => !v);
            if (!sidebarCollapsed) setSidebarView("menu");
          }}
          aria-label={sidebarCollapsed ? "ขยาย sidebar" : "ย่อ sidebar"}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            {sidebarCollapsed ? (
              <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
            ) : (
              <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
            )}
          </svg>
          {!sidebarCollapsed && <span>ย่อ</span>}
        </button>

      </div>

      <button
        className="gm-fab"
        onClick={handleUseCurrentLocation}
        title="ตำแหน่งปัจจุบัน"
      >
        <svg viewBox="0 0 24 24" width="20" height="20">
          <path
            fill="currentColor"
            d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0013 3.06V1h-2v2.06A8.994 8.994 0 003.06 11H1v2h2.06A8.994 8.994 0 0011 20.94V23h2v-2.06A8.994 8.994 0 0020.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"
          />
        </svg>
      </button>

    </div>
  );
}
