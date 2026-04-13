import Header from "@/components/common/Header";

const mockTrips = [
  {
    id: "trip-001",
    name: "Rayong Weekend Trip",
    status: "Active",
    members: 5,
    destination: "Rayong",
  },
  {
    id: "trip-002",
    name: "Khao Yai Morning Drive",
    status: "Planned",
    members: 3,
    destination: "Khao Yai",
  },
];

export default function TripPage() {
  return (
    <main className="page-container">
      <div className="content-wrapper">
        <Header />

        <section className="trip-section">
          <h1 style={{ marginTop: 0 }}>Trip List</h1>
          <p style={{ color: "#cbd5e1" }}>
            หน้านี้เป็น mock สำหรับดูรายการทริปก่อน เดี๋ยวค่อยต่อ API จริงจาก Go backend
          </p>

          <div className="trip-list">
            {mockTrips.map((trip) => (
              <div key={trip.id} className="trip-item">
                <div className="trip-item-title">{trip.name}</div>
                <div className="trip-item-meta">Status: {trip.status}</div>
                <div className="trip-item-meta">Members: {trip.members}</div>
                <div className="trip-item-meta">
                  Destination: {trip.destination}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}