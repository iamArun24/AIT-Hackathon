export default function Loading() {
  return (
    <main className="loading-page" aria-busy="true" aria-label="Loading your campus">
      <span className="brand-symbol">C</span>
      <p>Getting your campus in view…</p>
      <div className="loading-bars">
        <span />
        <span />
        <span />
      </div>
    </main>
  );
}
