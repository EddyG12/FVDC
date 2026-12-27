const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function encodeStoragePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export class SupabaseVisualStorage {
  constructor(
    private readonly supabaseUrl: string,
    private readonly serviceRoleKey: string,
    private readonly bucket = "fvdc-visuals",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async upload(path: string, bytes: Uint8Array, signal: AbortSignal): Promise<void> {
    if (!path || path.startsWith("/") || path.includes("..")
      || bytes.length < 24 || bytes.length > MAX_IMAGE_BYTES
      || Buffer.from(bytes).subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("visual_storage_input_invalid");
    }
    const response = await this.fetcher(
      `${this.supabaseUrl}/storage/v1/object/${this.bucket}/${encodeStoragePath(path)}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.serviceRoleKey}`,
          apikey: this.serviceRoleKey,
          "content-type": "image/png",
          "cache-control": "3600",
          "x-upsert": "true",
        },
        body: Uint8Array.from(bytes),
        signal,
        redirect: "error",
      },
    );
    if (!response.ok) throw new Error("visual_storage_upload_failed");
  }

  async remove(path: string): Promise<void> {
    await this.fetcher(
      `${this.supabaseUrl}/storage/v1/object/${this.bucket}/${encodeStoragePath(path)}`,
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${this.serviceRoleKey}`,
          apikey: this.serviceRoleKey,
        },
        redirect: "error",
      },
    ).catch(() => undefined);
  }
}
