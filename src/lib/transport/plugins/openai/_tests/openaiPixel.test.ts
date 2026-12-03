/* eslint-disable  @typescript-eslint/no-explicit-any */
import { OpenAIPixel } from "../openaiPixel";
import {
  FieldMapping,
  FieldMappingSourceType,
  FilterOperator,
  PluginDependencies,
  TrackingEventType,
} from "../../plugin";
import { UserMock } from "../../../../../test/mocks/user";
import { BrowserMock } from "../../../../../test/mocks/browser";
import {
  FieldsMapperFactoryMock,
  FieldsMapperMock,
} from "../../../../../test/mocks/mapping";
import { JournifyEvent, JournifyEventType } from "../../../../domain/event";
import { createHash, randomUUID } from "node:crypto";
import { ContextFactoryImpl } from "../../../context";
import { FieldsMapperFactoryImpl } from "../../lib/fieldMapping";
import { EventMapperFactoryImpl } from "../../lib/eventMapping";

const OPENAI_SCRIPT_URL = "https://bzrcdn.openai.com/sdk/oaiq.min.js";

describe("OpenAIPixel plugin", () => {
  it("should inject openai pixel script on the page", () => {
    const browser = new BrowserMock();
    browser.setWindow({ ...window });

    const oaiqFunc = jest.fn();
    const injectScriptFunc = jest.fn(() => {
      const w = { ...window };
      w.oaiq = oaiqFunc;
      browser.setWindow(w);
    });
    browser.setInjectScriptFn(injectScriptFunc);

    const user = new UserMock(randomUUID(), randomUUID(), {}, {});
    const generatedPixelId = generatePixelId();
    const fieldMapper = new FieldsMapperMock(() => ({}));
    const dependencies: PluginDependencies = {
      sync: {
        id: "sync_id",
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user,
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryMock(() => fieldMapper),
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    };
    const plugin = new OpenAIPixel(dependencies);

    expect(plugin).toBeDefined();
    expect(injectScriptFunc).toHaveBeenCalledTimes(1);
    expect(injectScriptFunc).toHaveBeenCalledWith(OPENAI_SCRIPT_URL, {
      async: true,
    });
    expect(oaiqFunc).toHaveBeenCalledTimes(2);
    expect(oaiqFunc).toHaveBeenCalledWith("init", { pixelId: generatedPixelId });
  });

  it("should include first-party user data in init when traits are available", () => {
    const browser = new BrowserMock();
    const oaiqFunc = jest.fn();
    const win = { ...window };
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const generatedPixelId = generatePixelId();
    const fieldMapper = new FieldsMapperMock(() => ({}));
    const user = new UserMock(
      randomUUID(),
      randomUUID(),
      {
        hashed_email:
          "b4c9a289323b21a01c3e940f150eb9b8c542587f1abfd8f0e1cc1ffc5e475514",
        external_id_sha256:
          "73d83a078369bb4f0971b317aa7797a91cf5c0df1b62161c2e47d75c33ab5b6e",
        country_code: "US",
        city: "San Francisco",
        postal_code: "94107",
      },
      {}
    );

    new OpenAIPixel({
      sync: {
        id: "sync_id",
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user,
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryMock(() => fieldMapper),
      browser,
      testingWriteKey: false,
      logger: console,
      additionalPIIKeys: [],
    });

    expect(oaiqFunc).toHaveBeenCalledWith("init", {
      pixelId: generatedPixelId,
      user: {
        email_sha256:
          "b4c9a289323b21a01c3e940f150eb9b8c542587f1abfd8f0e1cc1ffc5e475514",
        external_id_sha256:
          "73d83a078369bb4f0971b317aa7797a91cf5c0df1b62161c2e47d75c33ab5b6e",
        country: "US",
        city: "San Francisco",
        postal_code: "94107",
      },
    });
  });

  it("should not re-inject script if oaiq already exists on window", () => {
    const browser = new BrowserMock();
    const oaiqFunc = jest.fn();
    const win = { ...window };
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const injectScriptFunc = jest.fn();
    browser.setInjectScriptFn(injectScriptFunc);

    const generatedPixelId = generatePixelId();
    const fieldMapper = new FieldsMapperMock(() => ({}));
    const dependencies: PluginDependencies = {
      sync: {
        id: "sync_id",
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryMock(() => fieldMapper),
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    };

    new OpenAIPixel(dependencies);
    expect(injectScriptFunc).toHaveBeenCalledTimes(0);
  });

  it("should not inject the openai pixel script and log init params when testing mode is enabled", () => {
    const generatedPixelId = generatePixelId();
    const logger = { log: jest.fn() };

    const plugin = new OpenAIPixel({
      testingWriteKey: true,
      logger,
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryImpl(),
      browser: new BrowserMock(),
      additionalPIIKeys: [],
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
    });
    expect(plugin).toBeDefined();

    expect(logger.log).toHaveBeenCalledTimes(2);
    expect(logger.log).nthCalledWith(
      1,
      `OpenAI Pixel ${generatedPixelId} is detected, but script is not injected because you are using a testing write key.`
    );
    expect(logger.log).nthCalledWith(
      2,
      "Will call window.oaiq with the following params in order:",
      ["init", { pixelId: generatedPixelId, debug: true }]
    );
  });

  it("should send a standard track event to openai pixel when mapped", () => {
    testSendingEvent(
      TrackingEventType.TRACK_EVENT,
      "order_created",
      "contents",
      "purchase"
    );
  });

  it("should send a custom track event to openai pixel when mapped", () => {
    testSendingEvent(
      TrackingEventType.TRACK_EVENT,
      "custom",
      "custom",
      "custom_track"
    );
  });

  it("should prefer a mapped custom_event_name for custom events", () => {
    testSendingEvent(
      TrackingEventType.TRACK_EVENT,
      "custom",
      "custom",
      "wishlist_added"
    );
  });

  it("should send a standard page event to openai pixel when mapped", () => {
    testSendingEvent(TrackingEventType.PAGE_EVENT, "page_viewed", "contents");
  });

  it("should send a custom page event to openai pixel when mapped", () => {
    testSendingEvent(TrackingEventType.PAGE_EVENT, "custom", "custom");
  });

  it("should send a standard group event to openai pixel when mapped", () => {
    testSendingEvent(
      TrackingEventType.GROUP_EVENT,
      "lead_created",
      "customer_action"
    );
  });

  it("should send a custom group event to openai pixel when mapped", () => {
    testSendingEvent(TrackingEventType.GROUP_EVENT, "custom", "custom");
  });

  it("should send a plan enrollment type for subscription events", () => {
    testSendingEvent(
      TrackingEventType.TRACK_EVENT,
      "subscription_created",
      "plan_enrollment",
      "subscribe"
    );
  });

  it("should not send a track event to openai pixel when it is not mapped", () => {
    const eventMappings = [
      {
        enabled: true,
        destination_event_key: "order_created",
        event_type: TrackingEventType.TRACK_EVENT,
        event_name: "purchase",
      },
    ];

    const fieldsMapper = new FieldsMapperMock(() => ({}));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);

    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);
    const pixelId = generatePixelId();

    const dependencies: PluginDependencies = {
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: pixelId }],
        field_mappings: [],
        event_mappings: eventMappings,
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    };

    const plugin = new OpenAIPixel(dependencies);
    expect(plugin).toBeDefined();
    expect(oaiqFunc).toHaveBeenCalledTimes(2); // consent and init

    oaiqFunc.mockClear();
    const ctx = new ContextFactoryImpl().newContext({
      type: JournifyEventType.TRACK,
      event: "add_to_cart",
      properties: { value: 100 },
    });
    plugin.track(ctx);
    expect(oaiqFunc).toHaveBeenCalledTimes(0);
  });

  it("should not re-init on identify when there is no user data", () => {
    const generatedPixelId = generatePixelId();
    const oaiqFunc = jest.fn();

    const user = new UserMock(
      randomUUID(),
      randomUUID(),
      { email: "test@example.com" },
      {}
    );

    const browser = new BrowserMock();
    const win = { ...window };
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const fieldMapper = new FieldsMapperMock(() => ({}));
    const dependencies: PluginDependencies = {
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user,
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryMock(() => fieldMapper),
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    };

    const plugin = new OpenAIPixel(dependencies);
    expect(oaiqFunc).toHaveBeenCalledTimes(2); // consent and init on construction

    oaiqFunc.mockClear();
    plugin.identify(
      new ContextFactoryImpl().newContext(
        { type: JournifyEventType.IDENTIFY },
        randomUUID()
      )
    );
    expect(oaiqFunc).toHaveBeenCalledTimes(0);
  });

  it("should re-init with first-party user data on identify", () => {
    const generatedPixelId = generatePixelId();
    const oaiqFunc = jest.fn();

    const user = new UserMock(
      randomUUID(),
      randomUUID(),
      {
        email_sha256:
          "b4c9a289323b21a01c3e940f150eb9b8c542587f1abfd8f0e1cc1ffc5e475514",
        external_id_sha256:
          "73d83a078369bb4f0971b317aa7797a91cf5c0df1b62161c2e47d75c33ab5b6e",
        country: "US",
        city: "San Francisco",
        postal_code: "94107",
      },
      {}
    );

    const browser = new BrowserMock();
    const win = { ...window };
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const fieldMapper = new FieldsMapperMock(() => ({}));
    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [],
      },
      user,
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory: new FieldsMapperFactoryMock(() => fieldMapper),
      browser,
      testingWriteKey: false,
      logger: console,
      additionalPIIKeys: [],
    });

    oaiqFunc.mockClear();
    plugin.identify(
      new ContextFactoryImpl().newContext(
        { type: JournifyEventType.IDENTIFY },
        randomUUID()
      )
    );

    expect(oaiqFunc).toHaveBeenCalledWith("init", {
      pixelId: generatedPixelId,
      user: {
        email_sha256:
          "b4c9a289323b21a01c3e940f150eb9b8c542587f1abfd8f0e1cc1ffc5e475514",
        external_id_sha256:
          "73d83a078369bb4f0971b317aa7797a91cf5c0df1b62161c2e47d75c33ab5b6e",
        country: "US",
        city: "San Francisco",
        postal_code: "94107",
      },
    });
  });

  it("should send a page view when page matches the filter", () => {
    testPageFiltering(true);
  });

  it("should not send a page view when page does not match the filter", () => {
    testPageFiltering(false);
  });

  it("[Standard event] should log the track event in testing mode", () => {
    testLoggingEvent(
      TrackingEventType.TRACK_EVENT,
      "order_created",
      "contents",
      "purchase"
    );
  });

  it("[Custom event] should log the track event in testing mode", () => {
    testLoggingEvent(
      TrackingEventType.TRACK_EVENT,
      "custom",
      "custom",
      "custom_track"
    );
  });

  it("[Custom event] should include custom_event_name when destination key is 'custom' and source event exists", () => {
    testLoggingEvent(
      TrackingEventType.TRACK_EVENT,
      "custom",
      "custom",
      "custom_track"
    );
  });

  it("[Standard event] should log the page event in testing mode", () => {
    testLoggingEvent(TrackingEventType.PAGE_EVENT, "page_viewed", "contents");
  });

  it("[Custom event] should log the page event in testing mode", () => {
    testLoggingEvent(TrackingEventType.PAGE_EVENT, "custom", "custom");
  });

  it("should no-op when a custom event does not include custom_event_name", () => {
    const generatedPixelId = generatePixelId();
    const logger = { log: jest.fn() };
    const fieldsMapper = new FieldsMapperMock(() => ({ value: 1000 }));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [
          {
            enabled: true,
            destination_event_key: "custom",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "custom_track",
          },
        ],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger,
    });

    oaiqFunc.mockClear();
    plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "custom_track",
        properties: { value: 1000 },
      })
    );

    expect(oaiqFunc).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(
      "OpenAI Pixel custom events require properties.custom_event_name when destination_event_key is custom. Must be 1-64 chars, alphanumeric with dashes/underscores, and not match standard events."
    );
  });

  it("should no-op when custom_event_name is not a valid string", () => {
    const generatedPixelId = generatePixelId();
    const logger = { log: jest.fn() };
    const fieldsMapper = new FieldsMapperMock(() => ({
      value: 1000,
      custom_event_name: 123,
    }));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [
          {
            enabled: true,
            destination_event_key: "custom",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "custom_track",
          },
        ],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger,
    });

    oaiqFunc.mockClear();
    plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "custom_track",
        properties: { value: 1000, custom_event_name: 123 },
      })
    );

    expect(oaiqFunc).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(
      "OpenAI Pixel custom events require properties.custom_event_name when destination_event_key is custom. Must be 1-64 chars, alphanumeric with dashes/underscores, and not match standard events."
    );
  });

  it("should omit null event_id from event options", () => {
    const generatedPixelId = generatePixelId();
    const fieldsMapper = new FieldsMapperMock(() => ({}));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [
          {
            enabled: true,
            destination_event_key: "order_created",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "purchase",
          },
        ],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    });

    fieldsMapper.setMapEventFunc(() => ({ value: 1000, event_id: null }));
    oaiqFunc.mockClear();

    plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "purchase",
        properties: { value: 1000 },
      })
    );

    expect(oaiqFunc).toHaveBeenCalledWith(
      "measure",
      "order_created",
      { type: "contents" },
      {}
    );
  });

  it("should send amount fields as numeric minor units", () => {
    const generatedPixelId = generatePixelId();
    const fieldsMapper = new FieldsMapperMock(() => ({}));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [
          {
            enabled: true,
            destination_event_key: "order_created",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "purchase",
          },
        ],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    });

    fieldsMapper.setMapEventFunc(() => ({
      amount: 19.99,
      currency: "USD",
      contents: [
        {
          id: "sku_1",
          amount: "7.875",
          currency: "KWD",
        },
        {
          id: "sku_2",
          amount: 7.875,
        },
      ],
    }));
    oaiqFunc.mockClear();

    plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "purchase",
        properties: {
          value: 19.99,
          currency: "USD",
        },
      })
    );

    expect(oaiqFunc).toHaveBeenCalledWith(
      "measure",
      "order_created",
      {
        amount: 1999,
        currency: "USD",
        contents: [
          {
            id: "sku_1",
            amount: 7875,
            currency: "KWD",
          },
          {
            id: "sku_2",
            amount: 788,
          },
        ],
        type: "contents",
      },
      {}
    );
  });

  it("should not normalize shared content objects more than once across matched events", () => {
    const generatedPixelId = generatePixelId();
    const fieldsMapper = new FieldsMapperMock(() => ({}));
    const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
    const browser = new BrowserMock();
    const win = { ...window };
    const oaiqFunc = jest.fn();
    win.oaiq = oaiqFunc;
    browser.setWindow(win);

    const plugin = new OpenAIPixel({
      sync: {
        id: randomUUID(),
        destination_app: "openai_pixel",
        settings: [{ key: "pixel_id", value: generatedPixelId }],
        field_mappings: [],
        event_mappings: [
          {
            enabled: true,
            destination_event_key: "order_created",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "purchase",
          },
          {
            enabled: true,
            destination_event_key: "items_added",
            event_type: TrackingEventType.TRACK_EVENT,
            event_name: "purchase",
          },
        ],
      },
      user: new UserMock(randomUUID(), randomUUID(), {}, {}),
      sentry: {
        setTag: jest.fn(),
        setResponse: jest.fn(),
        captureException: jest.fn(),
        captureMessage: jest.fn(),
      },
      eventMapperFactory: new EventMapperFactoryImpl(),
      fieldMapperFactory,
      browser,
      additionalPIIKeys: [],
      testingWriteKey: false,
      logger: console,
    });

    const mappedContent = {
      id: "sku_1",
      amount: 7.875,
    };
    fieldsMapper.setMapEventFunc(() => ({
      currency: "KWD",
      contents: [mappedContent],
    }));
    oaiqFunc.mockClear();

    plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "purchase",
      })
    );

    expect(oaiqFunc).toHaveBeenNthCalledWith(
      1,
      "measure",
      "order_created",
      {
        currency: "KWD",
        contents: [{ id: "sku_1", amount: 7875 }],
        type: "contents",
      },
      {}
    );
    expect(oaiqFunc).toHaveBeenNthCalledWith(
      2,
      "measure",
      "items_added",
      {
        currency: "KWD",
        contents: [{ id: "sku_1", amount: 7875 }],
        type: "contents",
      },
      {}
    );
    expect(mappedContent.amount).toBe(7.875);
  });
});

describe("OpenAI Pixel payload validation", () => {
  it.each([
    { mappings: [], expectedCity: "Person City" },
    { mappings: [mapping("traits.city", "city")], expectedCity: "Group City" },
  ])(
    "uses stored user traits for group conversions unless explicitly mapped: $expectedCity",
    async ({ mappings, expectedCity }) => {
      const { plugin, oaiq, user } = createPlugin(
        "order_created",
        mappings,
        TrackingEventType.GROUP_EVENT
      );
      const personEmail = digest("person@example.com");
      user.setTraits({ hashed_email: personEmail, city: "Person City" });
      const ctx = new ContextFactoryImpl().newContext({
        type: JournifyEventType.GROUP,
        traits: {
          hashed_email: digest("group@example.com"),
          city: "Group City",
        },
      });
      await plugin.group(ctx);
      expect(oaiq.mock.calls).toEqual([
        [
          "init",
          {
            pixelId: "test-pixel",
            user: { email_sha256: personEmail, city: expectedCity },
          },
        ],
        ["measure", "order_created", { type: "contents" }, {}],
      ]);
    }
  );

  it("keeps the correct user active for overlapping conversions", async () => {
    const { plugin, oaiq } = createPlugin();
    const hash = jest
      .spyOn(crypto.subtle, "digest")
      .mockResolvedValueOnce(new Uint8Array(32).fill(1).buffer)
      .mockResolvedValueOnce(new Uint8Array(32).fill(2).buffer);
    try {
      await Promise.all([
        plugin.track(context({ event_id: "A", email_sha256: "a@example.com" })),
        plugin.track(context({ event_id: "B", email_sha256: "b@example.com" })),
      ]);
      let activeEmail: string | undefined;
      const measurements = [];
      for (const [command, payload, , options] of oaiq.mock.calls) {
        if (command === "init") {
          activeEmail = payload.user.email_sha256;
        }
        if (command === "measure") {
          measurements.push([options.event_id, activeEmail]);
        }
      }
      expect(measurements).toHaveLength(2);
      expect(measurements).toEqual(
        expect.arrayContaining([
          ["A", "01".repeat(32)],
          ["B", "02".repeat(32)],
        ])
      );
    } finally {
      hash.mockRestore();
    }
  });

  it("sends only documented fields without changing source properties", async () => {
    const { plugin, oaiq, logger } = createPlugin();
    const properties = {
      amount: 19.99,
      currency: " usd ",
      order_id: "order-123",
      shipping: 5,
      contents: [
        { id: 123, quantity: "2", amount: "7.875", item_category: "scent" },
      ],
    };
    await plugin.track(context(properties));
    expect(oaiq).toHaveBeenCalledWith(
      "measure",
      "order_created",
      {
        type: "contents",
        amount: 1999,
        currency: "USD",
        contents: [{ id: "123", quantity: 2, amount: 788 }],
      },
      {}
    );
    expect(properties.contents[0]).toEqual({
      id: 123,
      quantity: "2",
      amount: "7.875",
      item_category: "scent",
    });
    expect(logger.log).toHaveBeenCalledWith(
      "OpenAI Pixel omitted unsupported or invalid field: event.order_id."
    );
    await plugin.track(context(properties));
    expect(
      logger.log.mock.calls.filter(([message]) =>
        message.includes("event.order_id")
      )
    ).toHaveLength(1);
  });

  it.each([
    ["page_viewed", "contents"],
    ["contents_viewed", "contents"],
    ["items_added", "contents"],
    ["checkout_started", "contents"],
    ["order_created", "contents"],
    ["lead_created", "customer_action"],
    ["registration_completed", "customer_action"],
    ["appointment_scheduled", "customer_action"],
    ["subscription_created", "plan_enrollment"],
    ["trial_started", "plan_enrollment"],
    ["custom", "custom"],
  ])("builds the documented shape for %s", async (eventName, type) => {
    const { plugin, oaiq } = createPlugin(eventName);
    await plugin.track(
      context({
        amount: 12.99,
        currency: "USD",
        plan_id: "pro",
        contents: [{ id: "sku-1", quantity: "2", amount: 1 }],
        custom_event_name: "quote_requested",
        event_id: 123,
        opt_out: true,
      })
    );
    const expected: Record<string, unknown> = {
      type,
      amount: 1299,
      currency: "USD",
    };
    if (type !== "customer_action") {
      expected.contents = [{ id: "sku-1", quantity: 2, amount: 100 }];
    }
    if (type === "plan_enrollment" || type === "custom") {
      expected.plan_id = "pro";
    }
    expect(oaiq).toHaveBeenCalledWith("measure", eventName, expected, {
      event_id: "123",
      opt_out: true,
      ...(eventName === "custom" && { custom_event_name: "quote_requested" }),
    });
  });

  it.each<NonNullable<JournifyEvent["properties"]>>([
    { amount: 19.99 },
    { amount: 19.99, currency: "invalid" },
    { amount: 19.99, currency: "XXX" },
    { amount: "not-a-number", currency: "USD" },
    { amount: true, currency: "USD" },
    { amount: Infinity, currency: "USD" },
    { amount: NaN, currency: "USD" },
    { amount: "90071992547409.92", currency: "USD" },
    { amount: Number.MAX_SAFE_INTEGER, currency: "USD" },
    { amount: Number.MIN_SAFE_INTEGER, currency: "USD" },
  ])("omits an invalid amount/currency pair: %p", async (properties) => {
    const { plugin, oaiq, logger } = createPlugin();
    await plugin.track(context(properties));
    const payload = oaiq.mock.calls.find(
      ([command]) => command === "measure"
    )[2];
    expect(payload).not.toHaveProperty("amount");
    expect(logger.log).toHaveBeenCalledWith(
      "OpenAI Pixel omitted unsupported or invalid field: event.amount."
    );
  });

  it("preserves zero amounts and per-unit item values", async () => {
    const { plugin, oaiq } = createPlugin();
    await plugin.track(
      context({
        amount: 0,
        currency: "USD",
        contents: [{ id: "sku", quantity: 2, amount: 12.99 }],
      })
    );
    expect(oaiq).toHaveBeenCalledWith(
      "measure",
      "order_created",
      {
        type: "contents",
        amount: 0,
        currency: "USD",
        contents: [{ id: "sku", quantity: 2, amount: 1299 }],
      },
      {}
    );
  });

  it("validates item values and currency inheritance", async () => {
    const { plugin, oaiq } = createPlugin();
    await plugin.track(
      context({
        currency: "USD",
        contents: [
          null,
          "bad-item",
          [],
          { id: 0, quantity: 0, amount: 0 },
          { id: "kwd", amount: 1.234, currency: " kwd " },
          {
            id: "invalid",
            name: {},
            quantity: "2.5",
            amount: 1.23,
            currency: "bad-code",
          },
          { id: "unsafe", quantity: 9007199254740992, amount: "abc" },
          {
            id: "extra",
            group_id: "not-supported",
            variant_dict: { size: "L" },
          },
        ],
      })
    );
    expect(oaiq).toHaveBeenCalledWith(
      "measure",
      "order_created",
      {
        type: "contents",
        currency: "USD",
        contents: [
          { id: "0", quantity: 0, amount: 0 },
          { id: "kwd", amount: 1234, currency: "KWD" },
          { id: "invalid" },
          { id: "unsafe" },
          { id: "extra" },
        ],
      },
      {}
    );
  });

  it.each(["not-an-array", 12, {}])(
    "omits invalid contents: %p",
    async (contents) => {
      const { plugin, oaiq } = createPlugin();
      await plugin.track(context({ contents }));
      expect(oaiq).toHaveBeenCalledWith(
        "measure",
        "order_created",
        { type: "contents" },
        {}
      );
    }
  );

  it("omits item amounts when neither item nor event currency is available", async () => {
    const { plugin, oaiq } = createPlugin();
    await plugin.track(context({ contents: [{ id: "sku", amount: 12.99 }] }));
    expect(oaiq).toHaveBeenCalledWith(
      "measure",
      "order_created",
      { type: "contents", contents: [{ id: "sku" }] },
      {}
    );
  });

  it("normalizes and hashes mapped user identifiers before measuring", async () => {
    const { plugin, oaiq } = createPlugin();
    await plugin.track(
      context({
        email_sha256: " Example@Example.com ",
        phone_number_sha256: "+1 (415) 555-2671",
        external_id_sha256: " CaseSensitive-ID ",
        first_name_sha256: "Mary Jane",
        last_name_sha256: "O'Connor",
        country: " us ",
        city: " San Francisco ",
        region: " California ",
        postal_code: "94107",
      })
    );
    expect(oaiq.mock.calls).toEqual([
      [
        "init",
        {
          pixelId: "test-pixel",
          user: {
            email_sha256: digest("example@example.com"),
            phone_number_sha256: digest("14155552671"),
            external_id_sha256: digest("CaseSensitive-ID"),
            first_name_sha256: digest("maryjane"),
            last_name_sha256: digest("oconnor"),
            country: "US",
            city: "San Francisco",
            region: "California",
            postal_code: "94107",
          },
        },
      ],
      ["measure", "order_created", { type: "contents" }, {}],
    ]);
  });

  it("uses real catalog-style mappings to route user fields into init.user", async () => {
    const mappings: FieldMapping[] = [
      mapping("traits.email", "email_sha256"),
      mapping("userId", "external_id_sha256"),
      mapping("properties.value", "amount"),
    ];
    const { plugin, oaiq } = createPlugin("order_created", mappings);
    await plugin.track(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.TRACK,
        event: "source",
        userId: "CaseSensitive-ID",
        traits: { email: "Example@Example.com" },
        properties: { value: 19.99, currency: "USD", order_id: "order-123" },
      })
    );
    expect(oaiq).toHaveBeenCalledWith("init", {
      pixelId: "test-pixel",
      user: {
        email_sha256: digest("example@example.com"),
        external_id_sha256: digest("CaseSensitive-ID"),
      },
    });
    expect(oaiq).toHaveBeenLastCalledWith(
      "measure",
      "order_created",
      {
        type: "contents",
        amount: 1999,
        currency: "USD",
      },
      {}
    );
  });

  it("updates mapped user data on identify without requiring an event mapping", async () => {
    const { plugin, oaiq } = createPlugin("unmapped", [
      mapping("traits.email", "email_sha256"),
    ]);
    await plugin.identify(
      new ContextFactoryImpl().newContext({
        type: JournifyEventType.IDENTIFY,
        traits: { email: "Example@Example.com" },
      })
    );
    expect(oaiq.mock.calls).toEqual([
      [
        "init",
        {
          pixelId: "test-pixel",
          user: {
            email_sha256: digest("example@example.com"),
          },
        },
      ],
    ]);
  });

  it("updates the user before measuring a configured identify conversion", async () => {
    const { plugin, oaiq } = createPlugin(
      "registration_completed",
      [mapping("traits.email", "email_sha256")],
      TrackingEventType.IDENTIFY_EVENT
    );
    const ctx = new ContextFactoryImpl().newContext({
      type: JournifyEventType.IDENTIFY,
      traits: { email: "Example@Example.com" },
    });
    expect(await plugin.identify(ctx)).toBe(ctx);
    expect(oaiq.mock.calls).toEqual([
      [
        "init",
        {
          pixelId: "test-pixel",
          user: { email_sha256: digest("example@example.com") },
        },
      ],
      ["measure", "registration_completed", { type: "customer_action" }, {}],
    ]);
  });

  it("keeps existing hashes and preserves Unicode names during normalization", async () => {
    const existingHash = digest("example@example.com");
    const { plugin, oaiq } = createPlugin();
    await plugin.track(
      context({
        email_sha256: ` ${existingHash.toUpperCase()} `,
        first_name_sha256: " José! ",
        last_name_sha256: "O’Connor",
      })
    );
    expect(oaiq).toHaveBeenCalledWith("init", {
      pixelId: "test-pixel",
      user: {
        email_sha256: existingHash,
        first_name_sha256: digest("josé"),
        last_name_sha256: digest("o’connor"),
      },
    });
  });

  it("uses stored aliases when the primary user field is empty", async () => {
    const emailHash = digest("example@example.com");
    const { user, plugin, oaiq } = createPlugin();
    user.setTraits({
      email_sha256: " ",
      hashed_email: emailHash,
      country_code: "",
      country: "US",
      region: "",
      state: "California",
      postal_code: "",
      zip_code: "94107",
    });
    await plugin.track(context({}));
    expect(oaiq).toHaveBeenCalledWith("init", {
      pixelId: "test-pixel",
      user: {
        email_sha256: emailHash,
        country: "US",
        region: "California",
        postal_code: "94107",
      },
    });
  });

  it("omits invalid user data and never logs its values", async () => {
    const { plugin, oaiq, logger } = createPlugin();
    await plugin.track(
      context({
        email_sha256: "not-an-email",
        phone_number_sha256: "123",
        first_name_sha256: "---",
        country: "USA",
        city: "X".repeat(129),
        region: {},
        postal_code: "bad@postal",
      })
    );
    expect(oaiq.mock.calls).toEqual([
      ["measure", "order_created", { type: "contents" }, {}],
    ]);
    expect(JSON.stringify(logger.log.mock.calls)).not.toContain("not-an-email");
    expect(logger.log).toHaveBeenCalledWith(
      "OpenAI Pixel omitted unsupported or invalid field: user.email_sha256."
    );
  });

  it("still measures without identifiers when browser hashing fails", async () => {
    const hash = jest
      .spyOn(crypto.subtle, "digest")
      .mockRejectedValueOnce(new Error("unavailable"));
    try {
      const { plugin, oaiq } = createPlugin();
      await plugin.track(context({ email_sha256: "example@example.com" }));
      expect(oaiq.mock.calls).toEqual([
        ["measure", "order_created", { type: "contents" }, {}],
      ]);
    } finally {
      hash.mockRestore();
    }
  });

  it.each(["ORDER_CREATED", "custom", "app_installed", "app_opened"])(
    "does not send reserved custom name %s",
    async (custom_event_name) => {
      const { plugin, oaiq } = createPlugin("custom");
      await plugin.track(context({ custom_event_name }));
      expect(oaiq).not.toHaveBeenCalled();
    }
  );
});

function generatePixelId(): string {
  return Math.floor(Math.random() * 10000000).toString();
}

function testSendingEvent(
  eventType: TrackingEventType,
  openaiEventName: string,
  expectedType: string,
  sourceEventName?: string
) {
  const generatedPixelId = generatePixelId();
  const eventMappings = [
    {
      enabled: true,
      destination_event_key: openaiEventName,
      event_type: eventType,
      event_name: sourceEventName,
    },
  ];
  const fieldsMapper = new FieldsMapperMock(() => ({}));
  const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);

  const browser = new BrowserMock();
  const win = { ...window };
  const oaiqFunc = jest.fn();
  win.oaiq = oaiqFunc;
  browser.setWindow(win);

  const dependencies: PluginDependencies = {
    sync: {
      id: randomUUID(),
      destination_app: "openai_pixel",
      settings: [{ key: "pixel_id", value: generatedPixelId }],
      field_mappings: [],
      event_mappings: eventMappings,
    },
    user: new UserMock(randomUUID(), randomUUID(), {}, {}),
    sentry: {
      setTag: jest.fn(),
      setResponse: jest.fn(),
      captureException: jest.fn(),
      captureMessage: jest.fn(),
    },
    eventMapperFactory: new EventMapperFactoryImpl(),
    fieldMapperFactory,
    browser,
    additionalPIIKeys: [],
    testingWriteKey: false,
    logger: console,
  };

  const plugin = new OpenAIPixel(dependencies);
  expect(plugin).toBeDefined();

  const eventDeduplicationId = randomUUID();
  const customEventName = sourceEventName || "custom_event_name";
  const ctx = new ContextFactoryImpl().newContext({
    type: eventType.toString() as JournifyEventType,
    event: sourceEventName,
    properties: {
      value: 1000,
      ...(expectedType === "custom" && {
        custom_event_name: customEventName,
      }),
    },
  });

  const mapEventFunc = jest.fn((eventParam: JournifyEvent) => {
    expect(eventParam).toBe(ctx.getEvent());
    if (expectedType === "custom") {
      return {
        value: 1000,
        event_id: eventDeduplicationId,
        custom_event_name: customEventName,
      };
    }

    return { value: 1000, event_id: eventDeduplicationId };
  });
  fieldsMapper.setMapEventFunc(mapEventFunc);

  oaiqFunc.mockClear();
  oaiqFunc.mockImplementation(
    (
      method: string,
      arg1: string | object,
      arg2?: object,
      arg3?: object
    ) => {
      expect(method).toBe("measure");
      if (expectedType !== "custom") {
        expect(arg1).toBe(openaiEventName);
        expect(arg2).toEqual({ type: expectedType });
        expect(arg3).toEqual({ event_id: eventDeduplicationId });
      } else {
        expect(arg1).toBe("custom");
        expect(arg2).toEqual({ type: "custom" });
        expect(arg3).toEqual({
          custom_event_name: customEventName,
          event_id: eventDeduplicationId,
        });
      }
    }
  );

  switch (eventType) {
    case TrackingEventType.TRACK_EVENT:
      plugin.track(ctx);
      break;
    case TrackingEventType.PAGE_EVENT:
      plugin.page(ctx);
      break;
    case TrackingEventType.IDENTIFY_EVENT:
      plugin.identify(ctx);
      break;
    case TrackingEventType.GROUP_EVENT:
      plugin.group(ctx);
      break;
    default:
      throw new Error("Invalid event type");
  }

  expect(mapEventFunc).toHaveBeenCalledTimes(1);
  expect(oaiqFunc).toHaveBeenCalledTimes(1);
}

function testPageFiltering(matchFilter: boolean) {
  const generatedPixelId = generatePixelId();
  const fieldsMapper = new FieldsMapperMock(() => ({}));
  const fieldMapperFactory = new FieldsMapperFactoryMock(() => fieldsMapper);
  const browser = new BrowserMock();
  const oaiqFunc = jest.fn();
  const win = { ...window };
  win.oaiq = oaiqFunc;
  browser.setWindow(win);

  const openaiEventName = "page_viewed";
  const eventMappings = [
    {
      enabled: true,
      destination_event_key: openaiEventName,
      event_type: TrackingEventType.PAGE_EVENT,
      filters: [
        {
          field: "context.page.path",
          operator: FilterOperator.EQUALS,
          value: "/checkout",
        },
      ],
    },
  ];

  const dependencies: PluginDependencies = {
    sync: {
      id: randomUUID(),
      destination_app: "openai_pixel",
      settings: [{ key: "pixel_id", value: generatedPixelId }],
      field_mappings: [],
      event_mappings: eventMappings,
    },
    user: new UserMock(randomUUID(), randomUUID(), {}, {}),
    sentry: {
      setTag: jest.fn(),
      setResponse: jest.fn(),
      captureException: jest.fn(),
      captureMessage: jest.fn(),
    },
    eventMapperFactory: new EventMapperFactoryImpl(),
    fieldMapperFactory,
    browser,
    additionalPIIKeys: [],
    testingWriteKey: false,
    logger: console,
  };

  const plugin = new OpenAIPixel(dependencies);
  expect(plugin).toBeDefined();
  expect(oaiqFunc).toHaveBeenCalledTimes(2); // consent and init

  const ctx = new ContextFactoryImpl().newContext({
    type: JournifyEventType.PAGE,
    context: {
      page: { path: matchFilter ? "/checkout" : "/home" },
    },
    properties: { value: 100 },
  });

  oaiqFunc.mockClear();
  plugin.page(ctx);

  if (matchFilter) {
    expect(oaiqFunc).toHaveBeenCalledTimes(1);
    expect(oaiqFunc).toHaveBeenCalledWith(
      "measure",
      openaiEventName,
      expect.any(Object),
      expect.any(Object)
    );
  } else {
    expect(oaiqFunc).toHaveBeenCalledTimes(0);
  }
}

function testLoggingEvent(
  eventType: TrackingEventType,
  openaiEventName: string,
  expectedType: string,
  sourceEventName?: string
) {
  const generatedPixelId = generatePixelId();
  const logger = { log: jest.fn() };

  const eventMappings = [
    {
      enabled: true,
      destination_event_key: openaiEventName,
      event_name: sourceEventName,
      event_type: eventType,
    },
  ];

  const plugin = new OpenAIPixel({
    testingWriteKey: true,
    logger,
    sync: {
      id: randomUUID(),
      destination_app: "openai_pixel",
      settings: [{ key: "pixel_id", value: generatedPixelId }],
      field_mappings: [],
      event_mappings: eventMappings,
    },
    user: new UserMock(randomUUID(), randomUUID(), {}, {}),
    eventMapperFactory: new EventMapperFactoryImpl(),
    fieldMapperFactory: new FieldsMapperFactoryImpl(),
    browser: new BrowserMock(),
    additionalPIIKeys: [],
    sentry: {
      setTag: jest.fn(),
      setResponse: jest.fn(),
      captureException: jest.fn(),
      captureMessage: jest.fn(),
    },
  });
  expect(plugin).toBeDefined();
  logger.log.mockClear();
  const customEventName = sourceEventName || "custom_event_name";
  const customProperties: JournifyEvent["properties"] =
    expectedType === "custom" ? { custom_event_name: customEventName } : {};

  switch (eventType) {
    case TrackingEventType.TRACK_EVENT:
      plugin.track(
        new ContextFactoryImpl().newContext(
          {
            type: JournifyEventType.TRACK,
            event: sourceEventName,
            properties: customProperties,
          },
          randomUUID()
        )
      );
      break;
    case TrackingEventType.PAGE_EVENT:
      plugin.page(
        new ContextFactoryImpl().newContext(
          { type: JournifyEventType.PAGE, properties: customProperties },
          randomUUID()
        )
      );
      break;
    case TrackingEventType.IDENTIFY_EVENT:
      plugin.identify(
        new ContextFactoryImpl().newContext(
          { type: JournifyEventType.IDENTIFY, properties: customProperties },
          randomUUID()
        )
      );
      break;
    case TrackingEventType.GROUP_EVENT:
      plugin.group(
        new ContextFactoryImpl().newContext(
          { type: JournifyEventType.GROUP, properties: customProperties },
          randomUUID()
        )
      );
      break;
  }

  const logPrefix = "Will call window.oaiq with the following params in order:";
  const expectInitCall = eventType === TrackingEventType.IDENTIFY_EVENT;
  expect(logger.log).toHaveBeenCalledTimes(expectInitCall ? 2 : 1);

  if (expectInitCall) {
    expect(logger.log).nthCalledWith(1, logPrefix, [
      "init",
      { pixelId: generatedPixelId, debug: true },
    ]);
  }

  if (expectedType !== "custom") {
    expect(logger.log).nthCalledWith(expectInitCall ? 2 : 1, logPrefix, [
      "measure",
      openaiEventName,
      { type: expectedType },
      {},
    ]);
  } else {
    expect(logger.log).nthCalledWith(expectInitCall ? 2 : 1, logPrefix, [
      "measure",
      "custom",
      { type: "custom" },
      { custom_event_name: customEventName },
    ]);
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function mapping(value: string, name: string): FieldMapping {
  return {
    source: { type: FieldMappingSourceType.FIELD, value },
    target: { name },
  };
}

function context(properties: JournifyEvent["properties"]) {
  return new ContextFactoryImpl().newContext({
    type: JournifyEventType.TRACK,
    event: "source",
    properties,
  });
}

function createPlugin(
  eventName = "order_created",
  fieldMappings: FieldMapping[] = [],
  eventType = TrackingEventType.TRACK_EVENT
) {
  const browser = new BrowserMock();
  const oaiq = jest.fn();
  const win = { ...window };
  win.oaiq = oaiq;
  browser.setWindow(win);
  const logger = { log: jest.fn() };
  const user = new UserMock();
  const plugin = new OpenAIPixel({
    sync: {
      id: "sync",
      destination_app: "openai_pixel",
      settings: [{ key: "pixel_id", value: "test-pixel" }],
      field_mappings: fieldMappings,
      event_mappings: [
        {
          enabled: true,
          destination_event_key: eventName,
          event_type: eventType,
          event_name: "source",
        },
      ],
    },
    browser,
    logger,
    user,
    testingWriteKey: false,
    additionalPIIKeys: [],
    fieldMapperFactory: new FieldsMapperFactoryImpl(),
    eventMapperFactory: new EventMapperFactoryImpl(),
    sentry: {
      setTag: jest.fn(),
      setResponse: jest.fn(),
      captureException: jest.fn(),
      captureMessage: jest.fn(),
    },
  });
  oaiq.mockClear();
  return { plugin, oaiq, logger, user };
}
