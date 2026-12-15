import { AdminOpenUIAssistant } from "@/components/admin-openui-assistant";
import { cloudBaseUrl } from "@/lib/openui-config";
import { defaultOpenUIModel } from "@/lib/openui-models";

export const metadata = { title: "UI assistant — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminAssistantPage() {
  const defaultModel = defaultOpenUIModel(process.env.OPENUI_MODEL);
  const gatewayOverride = (process.env.OPENUI_GATEWAY_URL ?? "").trim();
  const cloudApiBaseUrl = gatewayOverride ? cloudBaseUrl(gatewayOverride) : undefined;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
        <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">UI assistant</h1>
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-5 text-[#535766]">
          Generate dashboards, checklists and planning cards with OpenUI Gateway. Gateway checks the OpenUI output against the
          component library and runs Autofix while the answer streams. Threads are saved to OpenUI Cloud, and each Admin sees
          only their own threads. This assistant has no live shop data, so treat sample values as examples. Admin only.
        </p>
      </header>
      <AdminOpenUIAssistant defaultModel={defaultModel} cloudApiBaseUrl={cloudApiBaseUrl} />
    </div>
  );
}
