/* eslint-disable  @typescript-eslint/no-explicit-any */
import { Plugin, PluginDependencies, Logger, Sync } from "../plugin";
import { Context } from "../../context";
import { FieldsMapper, FieldsMapperFactory } from "../lib/fieldMapping";
import { EventMapper, EventMapperFactory } from "../lib/eventMapping";
import { Browser } from "../../browser";
import { toSettingsObject } from "../lib/settings";
import { User } from "../../../domain/user";
import { getStoredIdentify } from "../lib/identify";
import {
  JournifyEvent,
  JournifyEventType,
  MappedEvent,
} from "../../../domain/event";
import { toMinorUnits } from "./utils";

declare global {
  interface Window {
    oaiq?: (...args: any[]) => void;
  }
}

const EVENT_TYPES = new Map<string, string>([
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
]);

const OPENAI_SCRIPT_URL = "https://bzrcdn.openai.com/sdk/oaiq.min.js";

const EVENT_FIELDS: Record<string, string[]> = {
  contents: ["type", "amount", "currency", "contents"],
  customer_action: ["type", "amount", "currency"],
  plan_enrollment: ["type", "plan_id", "amount", "currency", "contents"],
  custom: ["type", "plan_id", "amount", "currency", "contents"],
};
const CONTENT_FIELDS = [
  "id",
  "name",
  "content_type",
  "quantity",
  "amount",
  "currency",
];
const OPTION_FIELDS = ["event_id", "custom_event_name", "opt_out"];

type UserData = Record<string, string>;

const HASHED_FIELDS = [
  "email_sha256",
  "phone_number_sha256",
  "external_id_sha256",
  "first_name_sha256",
  "last_name_sha256",
];
const USER_FIELDS = [
  ...HASHED_FIELDS,
  "country",
  "city",
  "region",
  "postal_code",
];

export class OpenAIPixel implements Plugin {
  public readonly name = "openai_pixel";
  private readonly browser: Browser;
  private readonly user: User;
  private readonly fieldMapperFactory: FieldsMapperFactory;
  private readonly eventMapperFactory: EventMapperFactory;
  private readonly testingMode: boolean;
  private readonly logger: Logger;
  private settings: Record<string, string>;
  private fieldsMapper!: FieldsMapper;
  private eventMapper!: EventMapper;
  private consentGranted = true;
  private pixelInitialized = false;
  private readonly omittedFields = new Set<string>();

  public constructor(deps: PluginDependencies) {
    this.browser = deps.browser;
    this.user = deps.user;
    this.fieldMapperFactory = deps.fieldMapperFactory;
    this.eventMapperFactory = deps.eventMapperFactory;
    this.testingMode = deps.testingWriteKey;
    this.logger = deps.logger;
    this.init(deps.sync);
  }

  track(ctx: Context): Promise<Context> | Context {
    return this.trackPixelEvent(ctx);
  }

  page(ctx: Context): Promise<Context> | Context {
    return this.trackPixelEvent(ctx);
  }

  group(ctx: Context): Promise<Context> | Context {
    return this.trackPixelEvent(ctx);
  }

  identify(ctx: Context): Promise<Context> | Context {
    if (!this.consentGranted) {
      return ctx;
    }

    const event = ctx.getEvent();
    const properties = this.fieldsMapper.mapEvent(event);
    const userData = this.preparePixelUser(event, properties);
    const conversions = this.eventMapper.applyEventMapping(event);
    return this.measureMappedEvents(ctx, conversions, properties, userData);
  }

  updateSettings(sync: Sync): void {
    this.init(sync);
  }

  private trackPixelEvent(ctx: Context): Promise<Context> | Context {
    if (!this.consentGranted) {
      return ctx;
    }

    const event = ctx.getEvent();
    const mappedEvents = this.eventMapper.applyEventMapping(event);
    if (mappedEvents.length === 0) {
      return ctx;
    }

    const mappedProperties = this.fieldsMapper.mapEvent(event);
    const userData = this.preparePixelUser(event, mappedProperties);
    return this.measureMappedEvents(
      ctx,
      mappedEvents,
      mappedProperties,
      userData
    );
  }

  private preparePixelUser(
    event: JournifyEvent,
    mappedProperties: Record<string, unknown>
  ): UserData | Promise<UserData> {
    const storedTraits = getStoredIdentify(this.user).traits || {};
    const traits =
      event.type === JournifyEventType.GROUP
        ? storedTraits
        : { ...storedTraits, ...event.traits };
    return this.buildUserData(getUserFields(traits, mappedProperties));
  }

  private measureMappedEvents(
    ctx: Context,
    mappedEvents: MappedEvent[],
    mappedProperties: Record<string, unknown>,
    userData: UserData | Promise<UserData>
  ): Context | Promise<Context> {
    const measure = (user: UserData): Context => {
      // The pixel uses the active user for every measurement in this batch.
      this.initPixelWithUser(user);
      const event = ctx.getEvent();
      for (const mappedEvent of mappedEvents) {
        this.measureEvent(
          mappedEvent.pixelEventName || event.event,
          mappedProperties
        );
      }
      return ctx;
    };

    return userData instanceof Promise
      ? userData.then(measure)
      : measure(userData);
  }

  private measureEvent(
    eventName: string,
    mappedProperties: Record<string, unknown>
  ): void {
    const type = EVENT_TYPES.get(eventName);
    if (!type) {
      return;
    }

    const options = this.buildEventOptions(mappedProperties);
    if (eventName === "custom") {
      const customName = getValidCustomEventName(
        mappedProperties.custom_event_name
      );
      if (!customName) {
        this.logger.log(
          "OpenAI Pixel custom events require properties.custom_event_name when destination_event_key is custom. Must be 1-64 chars, alphanumeric with dashes/underscores, and not match standard events."
        );
        return;
      }
      options.custom_event_name = customName;
    }

    const properties = this.buildEventProperties(type, mappedProperties);
    this.callPixelHelper("measure", eventName, properties, options);
  }

  private reportOmission(field: string): void {
    if (!this.omittedFields.has(field)) {
      this.omittedFields.add(field);
      this.logger.log(
        `OpenAI Pixel omitted unsupported or invalid field: ${field}.`
      );
    }
  }

  private init(sync: Sync) {
    this.settings = toSettingsObject(sync.settings);
    this.fieldsMapper = this.fieldMapperFactory.newFieldMapper(
      sync.field_mappings
    );
    this.eventMapper = this.eventMapperFactory.newEventMapper(
      sync.event_mappings,
      sync.record_filters,
    );

    if (this.testingMode) {
      this.logger.log(
        `OpenAI Pixel ${this.settings.pixel_id} is detected, but script is not injected because you are using a testing write key.`
      );
    } else {
      this.loadScript();
      this.setConsent(this.consentGranted);
    }

    const event = getStoredIdentify(this.user);
    this.initPixel(event);
  }

  private loadScript(): void {
    const localWindow = this.browser.window();
    if (localWindow.oaiq) {
      return;
    }

    const queue: any[][] = [];
    const stub = (...args: any[]) => {
      queue.push(args);
    };
    (stub as any).q = queue;
    localWindow.oaiq = stub;

    this.browser.injectScript(OPENAI_SCRIPT_URL, { async: true });
  }

  private initPixel(identifyEvent: JournifyEvent) {
    const user = this.initialUserData(
      getUserFields(identifyEvent?.traits || {})
    );
    this.initPixelWithUser(user);
  }

  private initPixelWithUser(user: Record<string, string>) {
    if (!this.consentGranted) {
      return;
    }
    const hasUserData = Object.keys(user).length > 0;
    if (!this.pixelInitialized || hasUserData) {
      this.callPixelHelper("init", {
        pixelId: this.settings.pixel_id,
        ...(this.testingMode && { debug: true }),
        ...(hasUserData && { user }),
      });
      this.pixelInitialized = true;
    }
  }

  private callPixelHelper(...args: any[]) {
    if (this.testingMode) {
      this.logger.log(
        "Will call window.oaiq with the following params in order:",
        args
      );
      return;
    }

    this.browser.window().oaiq?.(...args);
  }

  private setConsent(consent: boolean) {
    this.consentGranted = consent;
    if (!this.testingMode) {
      this.callPixelHelper("consent", consent);
    }
  }

  private buildEventProperties(
    type: string,
    mapped: Record<string, unknown>
  ): Record<string, unknown> {
    const allowed = EVENT_FIELDS[type];
    for (const key of Object.keys(mapped)) {
      if (
        !allowed.includes(key) &&
        !USER_FIELDS.includes(key) &&
        !OPTION_FIELDS.includes(key)
      ) {
        this.reportOmission(`event.${key}`);
      }
    }

    const properties: Record<string, unknown> = { type };
    const currency = this.addCurrency(
      properties,
      mapped.currency,
      "event.currency"
    );
    this.addAmount(properties, mapped.amount, currency, "event.amount");
    if (allowed.includes("plan_id")) {
      this.addString(properties, "plan_id", mapped.plan_id, "event.plan_id");
    }
    if (allowed.includes("contents") && mapped.contents != null) {
      const contents = this.mapContents(mapped.contents, currency);
      if (contents.length) {
        properties.contents = contents;
      }
    }
    return properties;
  }

  private mapContents(
    items: unknown,
    currency: string | undefined
  ): Record<string, unknown>[] {
    if (!Array.isArray(items)) {
      this.reportOmission("event.contents");
      return [];
    }
    const contents: Record<string, unknown>[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        this.reportOmission("contents[]");
        continue;
      }
      const input = item as Record<string, unknown>;
      const content: Record<string, unknown> = {};
      for (const key of Object.keys(input)) {
        if (!CONTENT_FIELDS.includes(key)) {
          this.reportOmission(`contents[].${key}`);
        }
      }
      for (const key of ["id", "name", "content_type"]) {
        this.addString(content, key, input[key], `contents[].${key}`);
      }
      if (input.quantity != null) {
        const quantity = integerValue(input.quantity);
        if (quantity !== undefined) {
          content.quantity = quantity;
        } else {
          this.reportOmission("contents[].quantity");
        }
      }
      const itemCurrency =
        input.currency == null
          ? currency
          : this.addCurrency(content, input.currency, "contents[].currency");
      this.addAmount(content, input.amount, itemCurrency, "contents[].amount");
      if (Object.keys(content).length) {
        contents.push(content);
      }
    }
    return contents;
  }

  private buildEventOptions(
    mapped: Record<string, unknown>
  ): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    this.addString(options, "event_id", mapped.event_id, "options.event_id");
    if (mapped.opt_out != null) {
      if (typeof mapped.opt_out === "boolean") {
        options.opt_out = mapped.opt_out;
      } else {
        this.reportOmission("options.opt_out");
      }
    }
    return options;
  }

  private addString(
    target: Record<string, unknown>,
    key: string,
    value: unknown,
    field: string
  ) {
    if (value == null) {
      return;
    }
    const text =
      typeof value === "string"
        ? value.trim()
        : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : "";
    if (text) {
      target[key] = text;
    } else {
      this.reportOmission(field);
    }
  }

  private addCurrency(
    target: Record<string, unknown>,
    value: unknown,
    field: string
  ): string | undefined {
    if (value == null) {
      return;
    }
    const code = typeof value === "string" ? value.trim().toUpperCase() : "";
    if (/^[A-Z]{3}$/.test(code) && code !== "XXX") {
      target.currency = code;
      return code;
    }
    this.reportOmission(field);
  }

  private addAmount(
    target: Record<string, unknown>,
    value: unknown,
    currency: string | undefined,
    field: string
  ) {
    if (value == null) {
      return;
    }
    if (currency && (typeof value === "number" || typeof value === "string")) {
      // Mapped amounts retain Journify's major-unit input convention. Passing a
      // string also distinguishes a failed conversion (returned unchanged) from
      // a successfully converted integer, including numeric overflow cases.
      const amount = toMinorUnits(String(value), currency);
      if (typeof amount === "number" && Number.isSafeInteger(amount)) {
        target.amount = amount;
        return;
      }
    }
    this.reportOmission(field);
  }

  // Initialization stays synchronous for stored digests. Raw mapped identifiers
  // are hashed before their measurement event is delivered.
  private initialUserData(fields: Record<string, unknown>): UserData {
    const user: UserData = {};
    for (const key of HASHED_FIELDS) {
      const value = fields[key];
      if (typeof value === "string" && /^[a-f0-9]{64}$/i.test(value.trim())) {
        user[key] = value.trim().toLowerCase();
      }
    }
    for (const key of ["country", "city", "region", "postal_code"]) {
      const value = fields[key];
      if (value == null || value === "") {
        continue;
      }
      let text = typeof value === "string" ? value.trim() : "";
      if (key === "country") {
        text = text.toUpperCase();
      }
      const valid =
        key === "country"
          ? /^[A-Z]{2}$/.test(text)
          : key === "postal_code"
          ? /^[A-Za-z0-9 -]{1,32}$/.test(text)
          : text.length > 0 && text.length <= 128;
      if (valid) {
        user[key] = text;
      } else {
        this.reportOmission(`user.${key}`);
      }
    }
    return user;
  }

  private buildUserData(
    fields: Record<string, unknown>
  ): UserData | Promise<UserData> {
    const user = this.initialUserData(fields);
    const pending: Promise<void>[] = [];
    for (const key of HASHED_FIELDS) {
      const value = fields[key];
      if (value == null || value === "" || user[key]) {
        continue;
      }
      const normalized = normalizeIdentifier(key, value);
      if (!normalized) {
        this.reportOmission(`user.${key}`);
        continue;
      }
      pending.push(
        sha256Digest(normalized).then(
          (digest) => {
            user[key] = digest;
          },
          () => this.reportOmission(`user.${key}`)
        )
      );
    }
    return pending.length ? Promise.all(pending).then(() => user) : user;
  }
}

function getValidCustomEventName(customEventName: unknown): string {
  if (typeof customEventName !== "string") {
    return "";
  }

  const trimmedCustomEventName = customEventName.trim();
  if (
    /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/.test(
      trimmedCustomEventName
    ) &&
    !EVENT_TYPES.has(trimmedCustomEventName.toLowerCase()) &&
    !["app_installed", "app_opened"].includes(
      trimmedCustomEventName.toLowerCase()
    )
  ) {
    return trimmedCustomEventName;
  }

  return "";
}

function integerValue(value: unknown): number | undefined {
  const number =
    typeof value === "string" && /^[+-]?\d+$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof number === "number" && Number.isSafeInteger(number)
    ? number
    : undefined;
}

function getUserFields(
  traits: Record<string, unknown>,
  mapped: Record<string, unknown> = {}
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    email_sha256: firstString(traits.email_sha256, traits.hashed_email),
    phone_number_sha256: firstString(
      traits.phone_number_sha256,
      traits.hashed_phone
    ),
    external_id_sha256: traits.external_id_sha256,
    first_name_sha256: firstString(
      traits.first_name_sha256,
      traits.hashed_first_name
    ),
    last_name_sha256: firstString(
      traits.last_name_sha256,
      traits.hashed_last_name
    ),
    country: firstString(traits.country_code, traits.country),
    city: traits.city,
    region: firstString(traits.region, traits.state),
    postal_code: firstString(traits.postal_code, traits.zip_code),
  };
  for (const key of USER_FIELDS) {
    if (mapped[key] !== undefined) {
      fields[key] = mapped[key];
    }
  }
  return fields;
}

function firstString(...values: unknown[]): string | undefined {
  return values.find(
    (value) => typeof value === "string" && value.trim() !== ""
  ) as string | undefined;
}

function normalizeIdentifier(key: string, value: unknown): string | undefined {
  if (typeof value !== "string") {
    return;
  }
  const text = value.trim();
  if (!text) {
    return;
  }
  switch (key) {
    case "email_sha256": {
      const email = text.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
    }
    case "phone_number_sha256": {
      const phone = text.replace(/[\s().-]/g, "").replace(/^\+?0*/, "");
      return /^\d{8,15}$/.test(phone) ? phone : undefined;
    }
    case "first_name_sha256":
    case "last_name_sha256":
      return text.toLowerCase().replace(/[\s!-/:-@[-`{-~]/g, "") || undefined;
    case "external_id_sha256":
      return text;
  }
}

async function sha256Digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
