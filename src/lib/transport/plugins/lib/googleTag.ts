/* eslint-disable  @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    JDataLayer?: any[];
  }
}

const GOOGLE_TAG_SCRIPT_URL = "https://www.googletagmanager.com/gtag/js";

// Journify's own data layer, so the Google tags it loads don't share window.dataLayer
// with the site's own Google tags.
// Docs: https://developers.google.com/tag-platform/tag-manager/datalayer#rename_the_data_layer
export const JOURNIFY_DATA_LAYER = "JDataLayer";

// Pushes a gtag command, e.g. ("config", "AW-123"), to Journify's data layer.
export function pushToJournifyDataLayer(
  localWindow: Window,
  ...command: any[]
): void {
  localWindow.JDataLayer = localWindow.JDataLayer || [];
  // eslint-disable-next-line prefer-spread
  localWindow.JDataLayer.push(toArguments.apply(null, command));
}

// gtag.js only processes commands pushed as an `arguments` object, the way
// Google's gtag() function pushes them.
function toArguments(): IArguments {
  // eslint-disable-next-line prefer-rest-params
  return arguments;
}

// Returns the URL to load gtag.js from, with the tag ID in the "id" query param.
// With Google tag gateway for advertisers, the tag is served from a path on the
// site's own domain (e.g. "/metrics/?id=G-XXX") that the customer's CDN proxies to Google.
// Docs: https://developers.google.com/tag-platform/tag-manager/gateway/setup-guide
export function googleTagScriptURL(opts: {
  tagID: string;
  gatewayPath?: string;
  dataLayerName?: string;
}): string {
  const query = new URLSearchParams({ id: opts.tagID });
  if (opts.dataLayerName) {
    query.set("l", opts.dataLayerName);
  }

  const baseURL = toGatewayURL(opts.gatewayPath) || GOOGLE_TAG_SCRIPT_URL;
  return `${baseURL}?${query.toString()}`;
}

// Turns a gateway path like "metrics", "/metrics" or "/metrics/" into "/metrics/".
// Absolute URLs are kept as they are. Returns an empty string when no usable
// path is set, so the tag is loaded from Google's domain.
function toGatewayURL(gatewayPath?: string): string {
  const trimmed = (gatewayPath || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return `${trimmed}/`;
  }

  return `/${trimmed.replace(/^\/+/, "")}/`;
}
