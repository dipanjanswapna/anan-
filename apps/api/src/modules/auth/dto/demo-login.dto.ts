import { IsIn } from "class-validator";

export const DEMO_ROLES = ["CUSTOMER", "ADMIN", "SELLER", "RIDER"] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

export class DemoLoginDto {
  @IsIn(DEMO_ROLES)
  role!: DemoRole;
}
