import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class AdminToolsService {
  constructor(private readonly config: ConfigService) {}

  private baseUrl(): string {
    return (this.config.get<string>("ANAN_ADMIN_TOOLS_URL") || "").replace(/\/$/, "");
  }

  private token(): string {
    return this.config.get<string>("ANAN_ADMIN_TOOLS_TOKEN") || "";
  }

  private async call(path: string, body: unknown): Promise<any> {
    const url = this.baseUrl();
    const token = this.token();
    if (!url || !token) throw new ServiceUnavailableException("Admin tools service is not configured.");
    let response: Response;
    try {
      response = await fetch(`${url}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-tools-token": token },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new ServiceUnavailableException("Admin tools service is unavailable.");
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new ServiceUnavailableException(text.slice(0, 300) || "Admin tools request failed.");
    }
    return response.json();
  }

  quality(product: unknown) { return this.call("/analyze/quality", { product }); }
  duplicate(product: unknown, candidates: unknown[]) { return this.call("/analyze/duplicate", { product, candidates }); }
  price(product: unknown) { return this.call("/analyze/price", { product }); }
  seo(product: unknown) { return this.call("/analyze/seo", { product }); }
  bulkValidate(rows: unknown[], categories: unknown[]) { return this.call("/validate/bulk-import", { rows, categories }); }
  inspectImage(imageUrl?: string, imageBase64?: string) { return this.call("/inspect/image", { imageUrl, imageBase64 }); }
}