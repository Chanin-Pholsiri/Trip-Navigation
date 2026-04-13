type StatusCardProps = {
  title: string;
  description: string;
  isHealthy: boolean;
};

export default function StatusCard({
  title,
  description,
  isHealthy,
}: StatusCardProps) {
  return (
    <section className="card card-half">
      <div className="card-title">{title}</div>
      <div className="card-description">{description}</div>

      <div className={`status-badge ${isHealthy ? "status-ok" : "status-fail"}`}>
        {isHealthy ? "CONNECTED" : "DISCONNECTED"}
      </div>
    </section>
  );
}