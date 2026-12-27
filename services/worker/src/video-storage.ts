function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export class SupabaseVideoStorage {
  constructor(private readonly url: string, private readonly key: string, private readonly fetcher: typeof fetch = fetch) {}

  async download(path: string, signal: AbortSignal): Promise<Uint8Array> {
    if (!path || path.startsWith("/") || path.includes("..")) throw new Error("video_source_path_invalid");
    const response = await this.fetcher(`${this.url}/storage/v1/object/${"fvdc-visuals"}/${encodePath(path)}`, {
      headers: { authorization: `Bearer ${this.key}`, apikey: this.key },
      cache: "no-store", redirect: "error", signal,
    });
    if (!response.ok) throw new Error("video_source_image_unavailable");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 24 || bytes.length > 5 * 1024 * 1024
      || Buffer.from(bytes).subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("video_source_image_invalid");
    }
    return bytes;
  }

  async upload(path: string, bytes: Uint8Array, signal: AbortSignal): Promise<void> {
    if (!path || path.startsWith("/") || path.includes("..") || bytes.length < 1024 || bytes.length > 100 * 1024 * 1024
      || Buffer.from(bytes).toString("ascii", 4, 8) !== "ftyp") throw new Error("video_storage_input_invalid");
    const response = await this.fetcher(`${this.url}/storage/v1/object/fvdc-videos/${encodePath(path)}`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.key}`, apikey: this.key, "content-type": "video/mp4", "x-upsert": "true" },
      body: Uint8Array.from(bytes), signal, redirect: "error",
    });
    if (!response.ok) throw new Error("video_storage_upload_failed");
  }

  async remove(path: string): Promise<void> {
    await this.fetcher(`${this.url}/storage/v1/object/fvdc-videos/${encodePath(path)}`, {
      method: "DELETE", headers: { authorization: `Bearer ${this.key}`, apikey: this.key }, redirect: "error",
    }).catch(() => undefined);
  }
}
