/* eslint-disable  @typescript-eslint/no-explicit-any */
import { Context } from "../context";
import { Browser } from "../browser";
import { EventMapperFactory } from "./lib/eventMapping";
import { FieldsMapperFactory } from "./lib/fieldMapping";
import { HttpCookieOptions } from "../../lib/httpCookieService";
import { User } from "../../domain/user";
import { SentryWrapper } from "../../lib/sentry";
import {ConsentCategoryPreferences, ConsentCategory, ConsentMode} from "../../domain/consent";

export interface Plugin {
  name: string;
  identify: (ctx: Context) => Promise<Context> | Context;
  track: (ctx: Context) => Promise<Context> | Context;
  page: (ctx: Context) => Promise<Context> | Context;
  group: (ctx: Context) => Promise<Context> | Context;
  updateSettings(settings: PluginSettings): void;
}

export interface PluginDependencies<T = undefined> {
  sync: Sync;
  user: User;
  fieldMapperFactory: FieldsMapperFactory;
  eventMapperFactory: EventMapperFactory;
  browser: Browser;
  testingWriteKey: boolean;
  logger: Logger;
  additionalPIIKeys: string[];
  sentry: SentryWrapper;
  enableHashing?: boolean | false;
  externalSDK?: T;
}

export interface Logger {
  log: (...args: any[]) => void;
}

export type PluginSettings = SdkSettings | Sync;

export type SdkOptions = {
  enableHashing?: boolean | false;
  enableCookieKeeper?: boolean | false;
  additionalPIIKeys?: string[];
  sessionDurationMin?: number;
  cookie?: {
    domain?: string;
  };
  autoCapturePII?: boolean;
  autoCapturePhoneRegex?: string;
  phoneCountryCode?: string;
  httpCookieServiceOptions?: HttpCookieOptions;
  initialConsent?: ConsentCategoryPreferences;
};

export interface SdkSettings {
  writeKey: string;
  cdnHost?: string;
  apiHost?: string;
  options?: SdkOptions;
}

export interface Booster {
  name: string;
  options?: Record<string, unknown>;
}

export interface WriteKeySettings {
  syncs: Sync[];
  consent_mode?: ConsentMode;
  country_code?: string;
  boosters?: Booster[];
}

export interface Sync {
  id: string;
  destination_app: string;
  destination_consent_category?: ConsentCategory;
  settings: SyncSetting[];
  field_mappings: FieldMapping[];
  event_mappings: EventMapping[];
  record_filters?: RecordFilter[];
}

export interface SyncSetting {
  key: string;
  value: string;
}

export interface EventMapping {
  enabled: boolean;
  destination_event_key: string;
  event_type: TrackingEventType;
  event_name?: string;
  filters?: EventFilter[];
}

export enum TrackingEventType {
  UNDEFINED = "",
  TRACK_EVENT = "track",
  PAGE_EVENT = "page",
  SCREEN_EVENT = "screen",
  IDENTIFY_EVENT = "identify",
  GROUP_EVENT = "group",
}

export interface FieldMapping {
  source: FieldMappingSource;
  target: FieldMappingTarget;
}

export interface FieldMappingSource {
  type: FieldMappingSourceType;
  value: string;
}

export enum FieldMappingSourceType {
  UNSPECIFIED = 0,
  FIELD = 1,
  TEMPLATE = 2,
  CONSTANT = 3,
  VARIABLE = 4,
}

export interface FieldMappingTarget {
  name: string;
}

export interface EventFilter {
  field: string;
  operator: FilterOperator;
  value: any;
}

export enum FilterOperator {
  UNSPECIFIED = "",
  EQUALS = "==",
  NOT_EQUALS = "!=",
  CONTAINS = "contains",
  NOT_CONTAINS = "not contains",
  STARTS_WITH = "starts-with",
  ENDS_WITH = "ends-with",
  GREATER_THAN = ">",
  GREATER_THAN_OR_EQ = ">=",
  LESS_THAN = "<",
  LESS_THAN_OR_EQ = "<=",
  EMPTY = "is empty",
  NOT_EMPTY = "is not empty",
  IN = "in",
  NOT_IN = "not in",
  EXISTS = "exists",
  NOT_EXISTS = "not exists",
}

export enum RecordFilterScope {
  ANY = "any",
  EVENT = "event",
}

// RecordFilter decides which events a sync sends. An "any" filter applies to every event.
// An "event" filter applies to one source event; with a destination_event_key it is narrowed:
// it replaces the general filter of that source event for that destination event.
export interface RecordFilter {
  scope: RecordFilterScope;
  event_type?: TrackingEventType;
  event_name?: string;
  destination_event_key?: string;
  match_any: boolean;
  conditions: EventFilter[];
}

export interface PixelEventMapping {
  pixelEventName: string;
  filters: EventFilter[];
  recordFilter?: RecordFilter;
}
