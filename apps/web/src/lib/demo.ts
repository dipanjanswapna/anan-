/**
 * Whether the development demo sign-in card should be offered. The API and the
 * /api/auth/demo bridge enforce the same rule, so this only controls the UI.
 *
 * The card is visible only when demo login is explicitly enabled, or when the
 * app is running outside production and demo login has not been explicitly
 * disabled. In production the card is never shown unless an operator sets
 * ANAN_DEMO_LOGIN=true deliberately.
 */
export function demoLoginEnabled(): boolean {
  return (
    process.env.ANAN_DEMO_LOGIN === "true" ||
    (process.env.NODE_ENV !== "production" && process.env.ANAN_DEMO_LOGIN !== "false")
  );
}
