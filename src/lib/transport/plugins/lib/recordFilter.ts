/* eslint-disable  @typescript-eslint/no-explicit-any */
import {
  RecordFilter,
  RecordFilterScope,
  TrackingEventType,
} from "../plugin";
import { compareValue } from "./compare";
import { getValue } from "./value";

// RecordFilters indexes a sync's record filters by the records they apply to.
// If two filters apply to the same records, the first one wins.
export class RecordFilters {
  private anyRecordFilter?: RecordFilter;
  private readonly general: Record<string, RecordFilter> = {};
  private readonly narrowed: Record<string, RecordFilter> = {};

  constructor(filters: RecordFilter[] = []) {
    for (const filter of filters) {
      if (filter.scope === RecordFilterScope.ANY) {
        this.anyRecordFilter ??= filter;
        continue;
      }
      if (filter.scope !== RecordFilterScope.EVENT || !filter.event_type) {
        continue;
      }

      const key = recordFilterKey(
        filter.event_type,
        filter.event_name,
        filter.destination_event_key,
      );
      const target = filter.destination_event_key ? this.narrowed : this.general;
      target[key] ??= filter;
    }
  }

  // anyRecord returns the filter every event must match, if any.
  public anyRecord(): RecordFilter | undefined {
    return this.anyRecordFilter;
  }

  // forEvent returns the filter of a source event sent as a destination event: the narrowed filter
  // for that destination event, or else the general filter of the source event.
  public forEvent(
    eventType: TrackingEventType,
    eventName: string | undefined,
    destinationEventKey: string,
  ): RecordFilter | undefined {
    return (
      this.narrowed[recordFilterKey(eventType, eventName, destinationEventKey)] ??
      this.general[recordFilterKey(eventType, eventName, "")]
    );
  }
}

// matchRecordFilter checks an event against a record filter. A missing filter matches every event.
export function matchRecordFilter(event: object, filter?: RecordFilter): boolean {
  if (!filter) {
    return true;
  }

  const matches = (condition: RecordFilter["conditions"][number]): boolean => {
    const value: any = getValue(event, condition.field);
    return compareValue(
      value,
      value !== undefined,
      condition.value,
      condition.operator,
    );
  };

  return filter.match_any
    ? filter.conditions.some(matches)
    : filter.conditions.every(matches);
}

// recordFilterKey builds a lookup key. Event names only identify track events, as in event mappings.
function recordFilterKey(
  eventType: TrackingEventType,
  eventName: string | undefined,
  destinationEventKey: string | undefined,
): string {
  const name = eventType === TrackingEventType.TRACK_EVENT ? eventName ?? "" : "";
  return JSON.stringify([eventType, name, destinationEventKey ?? ""]);
}
