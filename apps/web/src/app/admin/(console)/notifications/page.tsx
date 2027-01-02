import {AdminNotifications} from "@/components/admin-notifications";
import { AdminBroadcastPanel } from "@/components/panel/admin-ops";
export const metadata={title:"Admin Notifications — ANAN"};
export default function AdminNotificationsPage(){return (<div className="grid gap-3"><div className="flex justify-end"><AdminBroadcastPanel /></div><AdminNotifications/></div>);}
