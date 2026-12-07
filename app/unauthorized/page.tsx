export default function Unauthorized() {
  return (
    <main className="standalone">
      <span className="brand-symbol">C</span>
      <h1>A campus role is needed.</h1>
      <p>
        Your account may need a verified profile or an authorized role assignment. Ask your campus
        administrator to review your access.
      </p>
      <a className="button button-primary" href="/">
        Return to your dashboard
      </a>
      <a href="/login">Sign in with another account</a>
    </main>
  );
}
