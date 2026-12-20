export const CUSTOMER_PERMISSIONS = [
  "orders.view_own",
  "orders.track_own",
  "orders.cancel_own",
  "orders.return_own",
  "orders.refund_status.view_own",
  "orders.invoice.download_own",
  "payments.view_own",
  "payments.methods.manage_own",
  "refunds.view_own",
  "refunds.request_own",
  "social.profile.view",
  "social.profile.edit_own",
  "social.post.create",
  "social.post.edit_own",
  "social.post.delete_own",
  "social.comment.create",
  "social.comment.delete_own",
  "social.follow.manage_own",
  "social.block.manage_own",
  "social.report.create",
  "social.privacy.manage_own",
] as const;

export type CustomerPermission = (typeof CUSTOMER_PERMISSIONS)[number];

export type CustomerAccountStatus = "ACTIVE" | "RESTRICTED" | "SUSPENDED" | "CLOSED" | "DELETION_PENDING";

export function isCustomerPermission(value: string): value is CustomerPermission {
  return (CUSTOMER_PERMISSIONS as readonly string[]).includes(value);
}