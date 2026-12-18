/* eslint-disable  @typescript-eslint/no-explicit-any */
import { BrowserMock } from "../../../../../test/mocks/browser";
import { GoogleTagCommands, googleTagScriptURL } from "../googleTag";

describe("GoogleTagCommands", () => {
  const TAG_ID = "AW-123";
  const JOURNIFY_SCRIPT_URL =
    "https://www.googletagmanager.com/gtag/js?id=AW-123&l=JDataLayer";
  let localWindow: any;
  let browser: BrowserMock;
  let injectScript: jest.Mock;

  beforeEach(() => {
    localWindow = {};
    browser = new BrowserMock();
    browser.setWindow(localWindow);
    injectScript = jest.fn();
    browser.setInjectScriptFn(injectScript);
    browser.setScriptAlreadyInPageFn(() => false);
  });

  // What a gtag.js leaves on the page once it loaded a tag ID on a data layer.
  const gtagLoadedTag = (tagID: string, dataLayerName: string) => {
    localWindow.google_tag_manager = {
      ...localWindow.google_tag_manager,
      [tagID]: { dataLayer: { name: dataLayerName } },
    };
    const dataLayer = (localWindow[dataLayerName] =
      localWindow[dataLayerName] || []);
    if (dataLayer.push === Array.prototype.push) {
      dataLayer.push = (...items: any[]) =>
        Array.prototype.push.apply(dataLayer, items);
    }
  };

  // Journify's gtag.js finished loading.
  const journifyScriptLoaded = () => injectScript.mock.calls[0][1].onload();

  const commands = (dataLayer: any[] | undefined) =>
    Array.from(dataLayer || [], (command: IArguments) => Array.from(command));

  it("should load gtag.js on JDataLayer and push commands there as arguments objects", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.loadScript();
    tag.push("config", TAG_ID);
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(injectScript).toHaveBeenCalledWith(JOURNIFY_SCRIPT_URL, {
      async: true,
      onload: expect.any(Function),
    });
    expect(Object.prototype.toString.call(localWindow.JDataLayer[0])).toBe(
      "[object Arguments]"
    );
    expect(commands(localWindow.JDataLayer)).toEqual([
      ["config", TAG_ID],
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("dataLayer");
  });

  it("should not inject gtag.js again when it's already on the page", () => {
    browser.setScriptAlreadyInPageFn((url) => url === JOURNIFY_SCRIPT_URL);

    new GoogleTagCommands(browser, TAG_ID).loadScript();

    expect(injectScript).not.toHaveBeenCalled();
  });

  it("should send commands to the site's data layer while the site's gtag.js for the tag is still loading", () => {
    browser.setDocument({
      scripts: [
        {
          src: "https://www.googletagmanager.com/gtag/js?id=AW-123&l=siteLayer",
        },
      ],
    } as any);
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.loadScript();
    tag.push("js", "date");
    tag.push("config", TAG_ID);
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(injectScript).not.toHaveBeenCalled();
    expect(commands(localWindow.siteLayer)).toEqual([
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("JDataLayer");
  });

  it.each([
    ["Journify's own gtag.js", JOURNIFY_SCRIPT_URL],
    [
      "a gtag.js for another tag",
      "https://www.googletagmanager.com/gtag/js?id=AW-1234",
    ],
    ["a script that isn't gtag.js", "https://example.com/js?id=AW-123"],
    ["a script without a URL", ""],
  ])("should not take %s in the page for the site's tag", (_, src) => {
    browser.setDocument({ scripts: [{ src }] } as any);
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.loadScript();
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.JDataLayer)).toEqual([
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("dataLayer");
  });

  it("should keep using JDataLayer once its own gtag.js loaded the tag", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);
    tag.loadScript();
    tag.push("js", "date");
    tag.push("config", TAG_ID);

    gtagLoadedTag(TAG_ID, "JDataLayer");
    journifyScriptLoaded();
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.JDataLayer)).toEqual([
      ["js", "date"],
      ["config", TAG_ID],
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("dataLayer");
  });

  it("should send commands to the site's data layer when the site already loaded the tag", () => {
    gtagLoadedTag(TAG_ID, "dataLayer");
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.loadScript();
    tag.push("set", "user_data", { email: "a@b.c" });
    tag.push("js", "date");
    tag.push("config", TAG_ID);
    tag.push("event", "conversion", { send_to: "AW-123/label" });
    tag.push("config", "AW-123/call", { phone_conversion_number: "+1" });

    expect(injectScript).not.toHaveBeenCalled();
    expect(commands(localWindow.dataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
      ["event", "conversion", { send_to: "AW-123/label" }],
      ["config", "AW-123/call", { phone_conversion_number: "+1" }],
    ]);
    expect(localWindow).not.toHaveProperty("JDataLayer");
  });

  it("should use the data layer the site's tag reads, whatever its name", () => {
    gtagLoadedTag(TAG_ID, "siteLayer");
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.siteLayer)).toEqual([
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("JDataLayer");
  });

  it("should move the queued commands to the site's data layer when the site's tag loaded first", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);
    tag.loadScript();
    tag.push("set", "user_data", { email: "a@b.c" });
    tag.push("js", "date");
    tag.push("config", TAG_ID);
    tag.push("event", "conversion", { send_to: "AW-123/first" });

    // The site's gtag.js loaded the tag first, so Journify's doesn't start.
    gtagLoadedTag(TAG_ID, "dataLayer");
    journifyScriptLoaded();
    tag.push("event", "conversion", { send_to: "AW-123/second" });

    expect(commands(localWindow.JDataLayer)).toEqual([]);
    expect(commands(localWindow.dataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
      ["event", "conversion", { send_to: "AW-123/first" }],
      ["event", "conversion", { send_to: "AW-123/second" }],
    ]);
  });

  it("should move the queued commands on the next push when its gtag.js hasn't loaded yet", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);
    tag.loadScript();
    tag.push("set", "user_data", { email: "a@b.c" });

    gtagLoadedTag(TAG_ID, "dataLayer");
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.JDataLayer)).toEqual([]);
    expect(commands(localWindow.dataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
  });

  it("should leave other tags' commands in JDataLayer when moving the queued ones", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);
    const ga4Tag = new GoogleTagCommands(browser, "G-123");
    tag.push("set", "user_data", { email: "a@b.c" });
    ga4Tag.push("config", "G-123");

    gtagLoadedTag(TAG_ID, "dataLayer");
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.JDataLayer)).toEqual([["config", "G-123"]]);
    expect(commands(localWindow.dataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
  });

  it("should keep the queued commands in JDataLayer when another tag's gtag.js already read them", () => {
    const tag = new GoogleTagCommands(browser, TAG_ID);
    tag.push("set", "user_data", { email: "a@b.c" });
    gtagLoadedTag("G-123", "JDataLayer");

    gtagLoadedTag(TAG_ID, "dataLayer");
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(commands(localWindow.JDataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
    ]);
    expect(commands(localWindow.dataLayer)).toEqual([
      ["set", "user_data", { email: "a@b.c" }],
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
  });

  it("should keep using JDataLayer when gtag.js doesn't say which data layer reads the tag", () => {
    localWindow.google_tag_manager = { [TAG_ID]: {} };
    const tag = new GoogleTagCommands(browser, TAG_ID);

    tag.loadScript();
    tag.push("event", "conversion", { send_to: "AW-123/label" });

    expect(injectScript).toHaveBeenCalledTimes(1);
    expect(commands(localWindow.JDataLayer)).toEqual([
      ["event", "conversion", { send_to: "AW-123/label" }],
    ]);
    expect(localWindow).not.toHaveProperty("dataLayer");
  });
});

describe("googleTagScriptURL", () => {
  it.each([undefined, "", "   ", "/", "//"])(
    "should load from Google's domain when the gateway path is %p",
    (gatewayPath) => {
      expect(googleTagScriptURL({ tagID: "AW-123", gatewayPath })).toEqual(
        "https://www.googletagmanager.com/gtag/js?id=AW-123"
      );
    }
  );

  it("should add the data layer name when loading from Google's domain", () => {
    expect(
      googleTagScriptURL({ tagID: "G-123", dataLayerName: "JDataLayer" })
    ).toEqual("https://www.googletagmanager.com/gtag/js?id=G-123&l=JDataLayer");
  });

  it.each(["/metrics", "/metrics/", "metrics", " /metrics// "])(
    "should load from the gateway path %p with the tag ID",
    (gatewayPath) => {
      expect(googleTagScriptURL({ tagID: "AW-123", gatewayPath })).toEqual(
        "/metrics/?id=AW-123"
      );
    }
  );

  it("should keep nested gateway paths", () => {
    expect(
      googleTagScriptURL({ tagID: "AW-123", gatewayPath: "/a/b" })
    ).toEqual("/a/b/?id=AW-123");
  });

  it("should add the data layer name when loading from the gateway path", () => {
    expect(
      googleTagScriptURL({
        tagID: "G-123",
        gatewayPath: "/metrics",
        dataLayerName: "JDataLayer",
      })
    ).toEqual("/metrics/?id=G-123&l=JDataLayer");
  });

  it("should keep an absolute gateway URL", () => {
    expect(
      googleTagScriptURL({
        tagID: "G-123",
        gatewayPath: "https://example.com/metrics/",
      })
    ).toEqual("https://example.com/metrics/?id=G-123");
  });
});
