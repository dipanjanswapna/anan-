/**
 * Decide what a demo sign-in may do with the phone number it owns.
 *
 * Demo accounts use reserved numbers (017000000[0-2]). A live database could
 * still contain a real account on one of those numbers, and a demo sign-in must
 * never rewrite the role of an existing account: doing so would turn a demo
 * request into privilege escalation (for example a real customer becoming
 * ADMIN because the demo ADMIN number collided with their profile).
 */
export type DemoAccountDecision = "create" | "reuse" | "reject";

export function demoAccountDecision(
  existing: { role: string } | null | undefined,
  demoRole: string,
): DemoAccountDecision {
  if (!existing) return "create";
  return existing.role === demoRole ? "reuse" : "reject";
}
