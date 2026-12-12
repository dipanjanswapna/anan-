import { CustomerMembership } from "@/components/customer-membership";
export const metadata = { title: "My membership — ANAN", description: "View your ANAN membership tier, reward points and loyalty activity." , robots: { index: false, follow: false } };
export default function MembershipPage() { return <CustomerMembership />; }
