"use client";

import { useEffect, useRef, useState } from "react";

type LatLngLiteral = google.maps.LatLngLiteral;

const DEFAULT_CENTER: LatLngLiteral = {
  lat: 13.7563,
  lng: 100.5018,
};

function loadGoogleMapsApi(apiKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.maps) {
      resolve();
      return;
    }

    const existingScript = document.getElementById(
      "google-maps-script"
    ) as HTMLScriptElement | null;

    if (existingScript) {
      existingScript.addEventListener("load", () => resolve());
      existingScript.addEventListener("error", () =>
        reject(new Error("Failed to load Google Maps script"))
      );
      return;
    }

    const script = document.createElement("script");
    script.id = "google-maps-script";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Failed to load Google Maps script"));

    document.head.appendChild(script);
  });
}

export default function CurrentLocationMap() {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);
  const currentLocationMarkerRef = useRef<google.maps.Marker | null>(null);
  const searchMarkerRef = useRef<google.maps.Marker | null>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  const [statusText, setStatusText] = useState("กำลังโหลดแผนที่...");

  useEffect(() => {
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

    if (!apiKey) {
      setStatusText("ไม่พบ NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ใน .env.local");
      return;
    }

    let isMounted = true;

    const init = async () => {
      try {
        await loadGoogleMapsApi(apiKey);

        if (!isMounted || !mapRef.current) {
          return;
        }

        const map = new google.maps.Map(mapRef.current, {
          center: DEFAULT_CENTER,
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });

        mapInstanceRef.current = map;
        infoWindowRef.current = new google.maps.InfoWindow();

        if (searchInputRef.current) {
          const autocomplete = new google.maps.places.Autocomplete(
            searchInputRef.current,
            {
              componentRestrictions: { country: "th" },
              fields: ["formatted_address", "geometry", "name"],
            }
          );

          autocompleteRef.current = autocomplete;

          autocomplete.addListener("place_changed", () => {
            const place = autocomplete.getPlace();

            if (!place.geometry || !place.geometry.location) {
              setStatusText("ไม่พบข้อมูลตำแหน่งของสถานที่ที่เลือก");
              return;
            }

            const location = {
              lat: place.geometry.location.lat(),
              lng: place.geometry.location.lng(),
            };

            map.setCenter(location);
            map.setZoom(16);

            if (searchMarkerRef.current) {
              searchMarkerRef.current.setMap(null);
            }

            searchMarkerRef.current = new google.maps.Marker({
              map,
              position: location,
              title: place.name || "Selected place",
            });

            infoWindowRef.current?.setContent(`
              <div style="color:#111827;max-width:260px">
                <strong>${place.name || "Selected place"}</strong><br/>
                ${place.formatted_address || ""}
              </div>
            `);

            infoWindowRef.current?.open({
              map,
              anchor: searchMarkerRef.current,
            });

            setStatusText(
              `เลือกสถานที่แล้ว\nชื่อ: ${place.name || "-"}\nที่อยู่: ${
                place.formatted_address || "-"
              }\nLat: ${location.lat.toFixed(6)}\nLng: ${location.lng.toFixed(6)}`
            );
          });
        }

        setStatusText(
          "แผนที่พร้อมใช้งานแล้ว\n- กดปุ่มเพื่อหาตำแหน่งปัจจุบัน\n- ใช้ช่องค้นหาเพื่อค้นหาสถานที่"
        );
      } catch (error) {
        console.error("Google Maps init error:", error);
        setStatusText(
          `โหลด Google Maps ไม่สำเร็จ\n${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    };

    void init();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleFindCurrentLocation = () => {
    if (!navigator.geolocation) {
      setStatusText("Browser นี้ไม่รองรับ geolocation");
      return;
    }

    if (!mapInstanceRef.current) {
      setStatusText("แผนที่ยังไม่พร้อม");
      return;
    }

    setStatusText("กำลังขอตำแหน่งปัจจุบัน...");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const currentPosition = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };

        mapInstanceRef.current?.setCenter(currentPosition);
        mapInstanceRef.current?.setZoom(16);

        if (currentLocationMarkerRef.current) {
          currentLocationMarkerRef.current.setMap(null);
        }

        currentLocationMarkerRef.current = new google.maps.Marker({
          map: mapInstanceRef.current!,
          position: currentPosition,
          title: "ตำแหน่งปัจจุบันของฉัน",
        });

        infoWindowRef.current?.setContent(`
          <div style="color:#111827">
            <strong>ตำแหน่งปัจจุบัน</strong><br/>
            Lat: ${currentPosition.lat.toFixed(6)}<br/>
            Lng: ${currentPosition.lng.toFixed(6)}
          </div>
        `);

        infoWindowRef.current?.open({
          map: mapInstanceRef.current!,
          anchor: currentLocationMarkerRef.current,
        });

        setStatusText(
          `พบตำแหน่งปัจจุบันแล้ว\nLat: ${currentPosition.lat.toFixed(
            6
          )}\nLng: ${currentPosition.lng.toFixed(6)}`
        );
      },
      (error) => {
        console.error("Geolocation error:", error);
        setStatusText(
          "ไม่สามารถดึงตำแหน่งปัจจุบันได้\n- อาจยังไม่ได้อนุญาต location\n- หรือ browser/เครื่องหา location ไม่เจอ"
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  const handleResetMap = () => {
    if (!mapInstanceRef.current) {
      return;
    }

    mapInstanceRef.current.setCenter(DEFAULT_CENTER);
    mapInstanceRef.current.setZoom(12);

    infoWindowRef.current?.close();

    if (searchMarkerRef.current) {
      searchMarkerRef.current.setMap(null);
      searchMarkerRef.current = null;
    }

    if (currentLocationMarkerRef.current) {
      currentLocationMarkerRef.current.setMap(null);
      currentLocationMarkerRef.current = null;
    }

    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }

    setStatusText("รีเซ็ตแผนที่แล้ว");
  };

  return (
    <section className="map-shell">
      <div className="panel">
        <div className="panel-title">ค้นหาสถานที่และตำแหน่งปัจจุบัน</div>

        <div className="form-row">
          <input
            ref={searchInputRef}
            className="input"
            placeholder="ค้นหาสถานที่ เช่น ปั๊ม ร้านอาหาร คาเฟ่"
          />

          <button className="button" onClick={handleFindCurrentLocation}>
            ใช้ตำแหน่งปัจจุบัน
          </button>

          <button className="button button-secondary" onClick={handleResetMap}>
            รีเซ็ตแผนที่
          </button>
        </div>

        <div className="status-text">{statusText}</div>
      </div>

      <div className="map-card">
        <div ref={mapRef} className="map-container" />
      </div>
    </section>
  );
}