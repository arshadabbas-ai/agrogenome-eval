/** Public endpoint configuration; never contains credentials or secrets. */
export function resolveApiBase(value: string | undefined, production: boolean): string {
  if (!value && !production) return "http://127.0.0.1:8000";
  if (!value || value.trim() !== value) throw new Error("VITE_GENOMELAB_API_URL is required for production.");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Invalid GenomeLab API URL."); }
  const loopback = ["localhost", "127.0.0.1"].includes(url.hostname);
  const dns = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(url.hostname);
  if ((value !== url.origin && value !== `${url.origin}/`) || url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (production ? url.protocol !== "https:" || loopback || url.hostname.endsWith(".localhost") || !dns || !!url.port :
        !(url.protocol === "https:" || (url.protocol === "http:" && loopback))))
    throw new Error("GenomeLab requires an exact HTTPS API origin (loopback HTTP is development-only).");
  return url.origin;
}
