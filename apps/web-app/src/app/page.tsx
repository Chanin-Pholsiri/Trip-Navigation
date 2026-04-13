import MapView from "@/components/map/MapView";

// Full-screen map page — no wrappers needed; MapView uses position:fixed.
export default function HomePage() {
  return <MapView />;
}
