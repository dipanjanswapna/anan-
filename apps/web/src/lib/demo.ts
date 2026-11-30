/**
 * Whether the development demo sign-in card should be offered. The API and the
 * /api/auth/demo bridge enforce the same rule, so this only controls the UI.
 */
export function demoLoginEnabled(): boolean {
  return (
    process.env.ANAN_DEMO_LOGIN === "true" ||
    (process.env.NODE_ENV !== "production" && process.env.ANAN_DEMO_LOGIN !== "false")
  );
}
