/* eslint-disable  @typescript-eslint/no-explicit-any */
import { Browser } from "../../browser";

// gtag.js lists the tag IDs it loaded in window.google_tag_manager, with the
// name of the data layer each one reads, e.g.
// google_tag_manager["AW-123"].dataLayer.name === "dataLayer".
// It isn't a documented API, so it's only read defensively.
type GoogleTagRegistry = Record<
  string,
  { dataLayer?: { name?: unknown } } | undefined
>;

declare global {
  interface Window {
    JDataLayer?: any[];
    google_tag_manager?: GoogleTagRegistry;
  }
}

const GOOGLE_TAG_SCRIPT_URL = "https://www.googletagmanager.com/gtag/js";

// Journify's own data layer, so the Google tags it loads don't share window.dataLayer
// with the site's own Google tags.
// Docs: https://developers.google.com/tag-platform/tag-manager/datalayer#rename_the_data_layer
export const JOURNIFY_DATA_LAYER = "JDataLayer";

const DEFAULT_DATA_LAYER = "dataLayer";

// Sends the gtag commands of one Google tag, e.g. "AW-123" or "G-123".
//
// Journify loads its own gtag.js for the tag on JDataLayer, so the site's own
// Google tags don't pick up Journify's commands. But gtag.js starts only once
// per tag ID on a page: the first gtag.js for the ID reads its data layer, and
// any other gtag.js for the same ID doesn't start, on whichever data layer.
// So when the site loads the same tag ID itself, e.g. from its Google Tag
// Manager container, Journify doesn't load its own gtag.js for it, and sends
// its commands to the data layer the site's tag reads instead.
export class GoogleTagCommands {
  // Commands pushed to JDataLayer while it isn't known yet which data layer
  // the tag is read from.
  private queued: IArguments[] = [];

  public constructor(
    private readonly browser: Browser,
    private readonly tagID: string
  ) {}

  // Loads gtag.js for the tag on JDataLayer, unless the site loads the tag:
  // only one of the two would start.
  public loadScript(gatewayPath?: string): void {
    if (this.siteDataLayerName()) {
      return;
    }

    const scriptURL = googleTagScriptURL({
      tagID: this.tagID,
      gatewayPath,
      dataLayerName: JOURNIFY_DATA_LAYER,
    });
    if (!this.browser.scriptAlreadyInPage(scriptURL)) {
      this.browser.injectScript(scriptURL, {
        async: true,
        onload: () => this.moveQueuedCommands(),
      });
    }
  }

  // Pushes a gtag command, e.g. ("event", "conversion", {...}), to the data
  // layer the tag is read from.
  public push(...command: any[]): void {
    this.moveQueuedCommands();

    // eslint-disable-next-line prefer-spread
    const args = toArguments.apply(null, command);
    const siteDataLayer = this.siteDataLayerName();
    if (siteDataLayer) {
      if (!this.isTagSetupCommand(args)) {
        pushToDataLayer(this.browser.window(), siteDataLayer, args);
      }
      return;
    }

    pushToDataLayer(this.browser.window(), JOURNIFY_DATA_LAYER, args);
    if (!this.tagDataLayerName()) {
      this.queued.push(args);
    }
  }

  // Once it's known which data layer the tag is read from, moves the commands
  // queued in JDataLayer to the site's data layer if that's the one.
  private moveQueuedCommands(): void {
    if (this.queued.length === 0 || !this.tagDataLayerName()) {
      return;
    }

    const queued = this.queued;
    this.queued = [];
    const siteDataLayer = this.siteDataLayerName();
    if (!siteDataLayer) {
      return;
    }

    const localWindow = this.browser.window();
    const journifyDataLayer = localWindow.JDataLayer;
    // Take them out of JDataLayer, unless a gtag.js loaded for another tag
    // already read them there.
    if (journifyDataLayer && !isReadByGtag(journifyDataLayer)) {
      for (let i = journifyDataLayer.length - 1; i >= 0; i--) {
        if (queued.indexOf(journifyDataLayer[i]) !== -1) {
          journifyDataLayer.splice(i, 1);
        }
      }
    }

    for (const args of queued) {
      if (!this.isTagSetupCommand(args)) {
        pushToDataLayer(localWindow, siteDataLayer, args);
      }
    }
  }

  // The site's tag is already set up: sending Journify's ("js", date) there
  // would fire the site's page load triggers again (it's a "gtm.js" event),
  // and its ("config", tagID) would reconfigure the site's tag.
  private isTagSetupCommand(args: IArguments): boolean {
    return args[0] === "js" || (args[0] === "config" && args[1] === this.tagID);
  }

  // Returns the name of the data layer the site's gtag.js reads the tag from,
  // or "" when the site doesn't load the tag, or Journify's gtag.js loaded it.
  private siteDataLayerName(): string {
    const name = this.tagDataLayerName();
    return name === JOURNIFY_DATA_LAYER ? "" : name;
  }

  // Returns the name of the data layer the tag is read from, or "" when it
  // isn't known yet.
  private tagDataLayerName(): string {
    if (!this.tagID) {
      return "";
    }

    const registry = this.browser.window().google_tag_manager;
    const loadedTag = registry ? registry[this.tagID] : undefined;
    if (loadedTag) {
      const name = loadedTag.dataLayer?.name;
      // Without a name, keep Journify's data layer, as before.
      return typeof name === "string" && name ? name : JOURNIFY_DATA_LAYER;
    }

    // The site's gtag.js for the tag may be in the page but not loaded yet.
    return this.siteScriptDataLayerName();
  }

  // Returns the name of the data layer of a site's gtag.js in the page that
  // loads the tag, e.g. ".../gtag/js?id=AW-123&l=dataLayer", or "" if none.
  private siteScriptDataLayerName(): string {
    const scripts = this.browser.document()?.scripts;
    if (!scripts) {
      return "";
    }

    for (const script of Array.from(scripts)) {
      const name = gtagScriptDataLayerName(script.src, this.tagID);
      if (name && name !== JOURNIFY_DATA_LAYER) {
        return name;
      }
    }
    return "";
  }
}

// Returns the data layer a gtag.js script URL loads the tag on, or "" when the
// URL isn't a gtag.js for the tag.
function gtagScriptDataLayerName(src: string, tagID: string): string {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return "";
  }

  if (
    !/\/gtag\/js$/.test(url.pathname) ||
    url.searchParams.get("id") !== tagID
  ) {
    return "";
  }
  return url.searchParams.get("l") || DEFAULT_DATA_LAYER;
}

function pushToDataLayer(
  localWindow: Window,
  dataLayerName: string,
  args: IArguments
): void {
  const anyWindow = localWindow as any;
  anyWindow[dataLayerName] = anyWindow[dataLayerName] || [];
  anyWindow[dataLayerName].push(args);
}

// gtag.js replaces the push function of the data layer it reads.
function isReadByGtag(dataLayer: any[]): boolean {
  return dataLayer.push !== Array.prototype.push;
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
