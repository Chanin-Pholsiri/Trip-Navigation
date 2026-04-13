import Link from "next/link";

export default function Header() {
  return (
    <header className="header">
      <div className="brand">TripNavigation</div>

      <nav className="nav-links">
        <Link href="/" className="nav-link">
          Home
        </Link>
        <Link href="/trip" className="nav-link">
          Trip
        </Link>
      </nav>
    </header>
  );
}